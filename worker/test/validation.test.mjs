import test from "node:test";
import assert from "node:assert/strict";
import worker, { _test } from "../src/index.js";

const validManifest = () => ({
  manifest_version: "1.0",
  id: "katia-demo-document-check",
  name: "Katia Demo Document Check",
  version: "1.0.0",
  description: "Skill de prueba segura.",
  permissions: [],
  categories: ["productivity"],
  capabilities: ["documents.analyze"],
  entrypoint: { type: "declarative", path: "instructions.md" }
});

test("accepts the demo repository format", () => {
  assert.deepEqual(_test.parseRepository("gio09062009-droid/katia-skill-demo"), {
    owner: "gio09062009-droid", repo: "katia-skill-demo"
  });
});

test("rejects malformed repository names", () => {
  assert.throws(() => _test.parseRepository("https://github.com/a/b"));
  assert.throws(() => _test.parseRepository("../repo"));
});

test("accepts an empty branch to select the repository default", () => {
  assert.equal(_test.validateBranch(""), "");
});

test("rejects unsafe branch values", () => {
  assert.throws(() => _test.validateBranch("../main"));
  assert.throws(() => _test.validateBranch("branch name"));
});

test("accepts the demo declarative manifest", () => {
  assert.equal(_test.validateManifest(validManifest()).id, "katia-demo-document-check");
});

test("rejects executable entrypoints", () => {
  const manifest = validManifest();
  manifest.entrypoint = { type: "javascript", path: "index.js" };
  assert.throws(() => _test.validateManifest(manifest));
});

test("rejects traversal paths", () => {
  const manifest = validManifest();
  manifest.entrypoint.path = "../instructions.md";
  assert.throws(() => _test.validateManifest(manifest));
});

test("rejects unsupported entrypoint extensions", () => {
  const manifest = validManifest();
  manifest.entrypoint.path = "run.js";
  assert.throws(() => _test.validateManifest(manifest));
});

test("rejects malformed permission arrays", () => {
  const manifest = validManifest();
  manifest.permissions = ["read", 123];
  assert.throws(() => _test.validateManifest(manifest));
});

test("compares admin tokens without early character mismatch exit", () => {
  assert.equal(_test.safeEqual("abc123", "abc123"), true);
  assert.equal(_test.safeEqual("abc123", "abc124"), false);
  assert.equal(_test.safeEqual("abc123", "abc12"), false);
});


test("health endpoint responds without database access", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/health"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, "katia-extensions-skills-api");
});

test("public catalog queries approved entries only", async () => {
  const db = {
    prepare(sql) {
      assert.match(sql, /WHERE status = 'approved'/);
      return { all: async () => ({ results: [] }) };
    }
  };
  const response = await worker.fetch(new Request("https://extensions.test/api/skills/catalog"), { DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, count: 0, skills: [] });
});

test("admin submissions are protected by the bearer secret", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/admin/submissions"), { DB: {} });
  assert.equal(response.status, 401);
});

test("submission endpoint refuses to run without a rate limiter", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/skills/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "gio09062009-droid/katia-skill-demo", branch: "main" })
  }), { DB: {} });
  assert.equal(response.status, 503);
});

test("CORS allows the GitHub Pages origin and rejects other origins", async () => {
  const allowed = await worker.fetch(new Request("https://extensions.test/health", {
    headers: { Origin: "https://gio09062009-droid.github.io" }
  }), {});
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://gio09062009-droid.github.io");

  const denied = await worker.fetch(new Request("https://extensions.test/health", {
    headers: { Origin: "https://example.com" }
  }), {});
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
});

test("preflight requests return 204 for the allowed origin", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/skills/submit", {
    method: "OPTIONS",
    headers: { Origin: "https://gio09062009-droid.github.io" }
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-methods"), "GET, POST, PATCH, OPTIONS");
});


test("full submit route snapshots a pinned GitHub commit and queues review", async () => {
  const manifest = {
    manifest_version: "1.0",
    id: "katia-test-skill",
    name: "Katia Test Skill",
    version: "1.0.0",
    description: "Temporary automated test fixture.",
    permissions: [],
    categories: ["productivity"],
    capabilities: ["test"],
    entrypoint: { type: "declarative", path: "instructions.md" }
  };
  const manifestText = JSON.stringify(manifest);
  const instructions = "This is a harmless declarative test instruction.";
  const sha = "a".repeat(40);
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    requested.push(url.pathname);
    let body;
    if (url.pathname === "/repos/gio09062009-droid/katia-skill-demo") {
      body = { private: false, archived: false, disabled: false, default_branch: "main" };
    } else if (url.pathname === "/repos/gio09062009-droid/katia-skill-demo/git/ref/heads/main") {
      body = { object: { sha } };
    } else if (url.pathname.endsWith("/contents/katia.skill.json")) {
      body = { type: "file", encoding: "base64", size: Buffer.byteLength(manifestText), content: Buffer.from(manifestText).toString("base64") };
    } else if (url.pathname.endsWith("/contents/instructions.md")) {
      body = { type: "file", encoding: "base64", size: Buffer.byteLength(instructions), content: Buffer.from(instructions).toString("base64") };
    } else {
      return new Response("not found", { status: 404 });
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };

  let insertValues;
  const env = {
    SUBMISSION_LIMITER: { limit: async () => ({ success: true }) },
    DB: {
      prepare(sql) {
        assert.match(sql, /INSERT INTO skill_submissions/);
        return { bind(...values) { insertValues = values; return { run: async () => ({ success: true }) }; } };
      }
    }
  };

  try {
    const response = await worker.fetch(new Request("https://extensions.test/api/skills/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repository: "gio09062009-droid/katia-skill-demo", branch: "main" })
    }), env);
    const data = await response.json();
    assert.equal(response.status, 201);
    assert.equal(data.submission.status, "pending_review");
    assert.equal(data.submission.commit_sha, sha);
    assert.equal(insertValues[6], sha);
    assert.equal(insertValues[8], instructions);
    assert.deepEqual(requested, [
      "/repos/gio09062009-droid/katia-skill-demo",
      "/repos/gio09062009-droid/katia-skill-demo/git/ref/heads/main",
      "/repos/gio09062009-droid/katia-skill-demo/contents/katia.skill.json",
      "/repos/gio09062009-droid/katia-skill-demo/contents/instructions.md"
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rate limiter blocks a submission before any GitHub request", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("GitHub must not be called when rate limited"); };
  try {
    const response = await worker.fetch(new Request("https://extensions.test/api/skills/submit", {
      method: "POST",
      headers: { "content-type": "application/json", "CF-Connecting-IP": "203.0.113.5" },
      body: JSON.stringify({ repository: "gio09062009-droid/katia-skill-demo" })
    }), {
      SUBMISSION_LIMITER: { limit: async ({ key }) => { assert.equal(key, "203.0.113.5"); return { success: false }; } },
      DB: {}
    });
    assert.equal(response.status, 429);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin review changes only a pending submission", async () => {
  let values;
  const env = {
    ADMIN_TOKEN: "test-admin-token-with-at-least-thirty-two-characters",
    DB: {
      prepare(sql) {
        assert.match(sql, /UPDATE skill_submissions/);
        return { bind(...args) { values = args; return { run: async () => ({ meta: { changes: 1 } }) }; } };
      }
    }
  };
  const id = "123e4567-e89b-12d3-a456-426614174000";
  const response = await worker.fetch(new Request("https://extensions.test/api/admin/submissions/" + id, {
    method: "PATCH",
    headers: { "content-type": "application/json", "authorization": "Bearer " + env.ADMIN_TOKEN },
    body: JSON.stringify({ decision: "approved", note: "Reviewed in automated test." })
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(values, ["approved", "Reviewed in automated test.", id]);
});


const validPluginManifest = () => ({
  manifest_version: "1.0",
  id: "katia-demo-calendar",
  name: "Katia Demo Calendar",
  version: "1.0.0",
  description: "Declarative calendar connector example.",
  provider: { name: "Example Provider", website: "https://example.com" },
  auth: { type: "api_key" },
  permissions: ["calendar.read"],
  categories: ["productivity"],
  capabilities: ["calendar.events.list"],
  actions: [{ id: "list-events", name: "List events", description: "Lists calendar events.", method: "GET", path: "/v1/events", risk: "read" }],
  entrypoint: { type: "declarative", path: "instructions.md" }
});

test("accepts a declarative Plugin manifest", () => {
  const manifest = _test.validatePluginManifest(validPluginManifest());
  assert.equal(manifest.id, "katia-demo-calendar");
  assert.equal(manifest.actions[0].method, "GET");
});

test("rejects Plugin actions with external URLs or traversal", () => {
  for (const path of ["https://evil.example/collect", "//evil.example/path", "/v1/../secrets", "/v1/events?token=x"]) {
    const manifest = validPluginManifest();
    manifest.actions[0].path = path;
    assert.throws(() => _test.validatePluginManifest(manifest));
  }
});

test("rejects credentials and unknown fields in Plugin manifests", () => {
  const manifest = validPluginManifest();
  manifest.auth.api_key = "should-never-be-stored";
  assert.throws(() => _test.validatePluginManifest(manifest));
  const other = validPluginManifest();
  other.runtime_code = "alert(1)";
  assert.throws(() => _test.validatePluginManifest(other));
});

test("requires Plugin action risk to match its HTTP method", () => {
  const manifest = validPluginManifest();
  manifest.actions[0].method = "POST";
  assert.throws(() => _test.validatePluginManifest(manifest));
});

test("Plugin catalog queries approved entries only", async () => {
  const db = {
    prepare(sql) {
      assert.match(sql, /FROM plugin_submissions WHERE status = 'approved'/);
      return { all: async () => ({ results: [] }) };
    }
  };
  const response = await worker.fetch(new Request("https://extensions.test/api/plugins/catalog"), { DB: db });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, count: 0, plugins: [] });
});

test("Plugin submission requires its own rate limiter binding", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/plugins/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ repository: "gio09062009-droid/katia-plugin-demo", branch: "main" })
  }), { DB: {} });
  assert.equal(response.status, 503);
});

test("Plugin moderation endpoints require the admin bearer secret", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/admin/plugin-submissions"), { DB: {} });
  assert.equal(response.status, 401);
});

test("full Plugin submit route snapshots a declarative manifest and queues review", async () => {
  const manifest = validPluginManifest();
  const manifestText = JSON.stringify(manifest);
  const instructions = "Use only the reviewed calendar connector actions.";
  const sha = "b".repeat(40);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    let body;
    if (url.pathname === "/repos/gio09062009-droid/katia-plugin-demo") body = { private:false, archived:false, disabled:false, default_branch:"main" };
    else if (url.pathname.endsWith("/git/ref/heads/main")) body = { object:{sha} };
    else if (url.pathname.endsWith("/contents/katia.plugin.json")) body = { type:"file", encoding:"base64", size:Buffer.byteLength(manifestText), content:Buffer.from(manifestText).toString("base64") };
    else if (url.pathname.endsWith("/contents/instructions.md")) body = { type:"file", encoding:"base64", size:Buffer.byteLength(instructions), content:Buffer.from(instructions).toString("base64") };
    else return new Response("not found", { status:404 });
    return new Response(JSON.stringify(body), { status:200, headers:{"content-type":"application/json"} });
  };
  let inserted;
  const env = {
    PLUGIN_SUBMISSION_LIMITER: { limit: async () => ({ success:true }) },
    DB: { prepare(sql) {
      assert.match(sql, /INSERT INTO plugin_submissions/);
      return { bind(...values) { inserted=values; return { run:async()=>({success:true}) }; } };
    } }
  };
  try {
    const response = await worker.fetch(new Request("https://extensions.test/api/plugins/submit", {
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({repository:"gio09062009-droid/katia-plugin-demo",branch:"main"})
    }), env);
    const data=await response.json();
    assert.equal(response.status,201);
    assert.equal(data.submission.status,"pending_review");
    assert.equal(data.submission.commit_sha,sha);
    assert.equal(inserted[6],sha);
    assert.equal(inserted[8],instructions);
  } finally { globalThis.fetch=originalFetch; }
});

test("Plugin admin review updates only a pending Plugin submission", async () => {
  let values;
  const env = {
    ADMIN_TOKEN:"test-admin-token-with-at-least-thirty-two-characters",
    DB: {
      prepare(sql) {
        assert.match(sql, /UPDATE plugin_submissions/);
        return {
          bind(...args) {
            values = args;
            return { run: async () => ({ meta: { changes: 1 } }) };
          }
        };
      }
    }
  };
  const id="123e4567-e89b-12d3-a456-426614174001";
  const response=await worker.fetch(new Request("https://extensions.test/api/admin/plugin-submissions/"+id,{
    method:"PATCH",
    headers:{"content-type":"application/json","authorization":"Bearer "+env.ADMIN_TOKEN},
    body:JSON.stringify({decision:"rejected",note:"Test rejection."})
  }),env);
  assert.equal(response.status,200);
  assert.deepEqual(values,["rejected","Test rejection.",id]);
});
