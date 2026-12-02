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
    requested.push(url.hostname + url.pathname);
    if (url.hostname === "github.com" && url.pathname === "/gio09062009-droid/katia-skill-demo") {
      return new Response('<meta name="octolytics-dimension-repository_default_branch" content="main" />', { status: 200 });
    }
    if (url.hostname === "github.com" && url.pathname.endsWith("/commits/main.atom")) {
      return new Response('<feed><entry><id>tag:github.com,2008:Grit::Commit/' + sha + '</id></entry></feed>', { status: 200 });
    }
    if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/" + sha + "/katia.skill.json")) return new Response(manifestText, { status: 200 });
    if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/" + sha + "/instructions.md")) return new Response(instructions, { status: 200 });
    return new Response("not found", { status: 404 });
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
      "github.com/gio09062009-droid/katia-skill-demo",
      "github.com/gio09062009-droid/katia-skill-demo/commits/main.atom",
      "raw.githubusercontent.com/gio09062009-droid/katia-skill-demo/" + sha + "/katia.skill.json",
      "raw.githubusercontent.com/gio09062009-droid/katia-skill-demo/" + sha + "/instructions.md"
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
    if (url.hostname === "github.com" && url.pathname === "/gio09062009-droid/katia-plugin-demo") return new Response('<meta name="octolytics-dimension-repository_default_branch" content="main" />', { status:200 });
    if (url.hostname === "github.com" && url.pathname.endsWith("/commits/main.atom")) return new Response('<feed><entry><id>tag:github.com,2008:Grit::Commit/' + sha + '</id></entry></feed>', { status:200 });
    if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/" + sha + "/katia.plugin.json")) return new Response(manifestText, { status:200 });
    if (url.hostname === "raw.githubusercontent.com" && url.pathname.endsWith("/" + sha + "/instructions.md")) return new Response(instructions, { status:200 });
    return new Response("not found", { status:404 });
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


test("reads the public repository default branch from GitHub HTML", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('<meta name="octolytics-dimension-repository_default_branch" content="trunk" />', { status: 200 });
  try {
    const metadata = await _test.githubRepositoryMetadata("example", "public-repo");
    assert.equal(metadata.default_branch, "trunk");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("resolves an immutable commit from the public Atom feed", async () => {
  const originalFetch = globalThis.fetch;
  const sha = "c".repeat(40);
  globalThis.fetch = async () => new Response('<feed><entry><id>tag:github.com,2008:Grit::Commit/' + sha + '</id></entry></feed>', { status: 200 });
  try {
    assert.equal(await _test.resolveGitHubCommit("example", "public-repo", "main"), sha);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reads raw files only from the pinned commit and enforces size limits", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /raw\.githubusercontent\.com\/example\/public-repo\//);
    return new Response("declarative instructions", { status: 200 });
  };
  try {
    assert.equal(await _test.readGitHubFile("example", "public-repo", "d".repeat(40), "instructions.md", 100), "declarative instructions");
    await assert.rejects(() => _test.readGitHubFile("example", "public-repo", "d".repeat(40), "instructions.md", 5));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects archived public repositories", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("This repository was archived by the owner", { status: 200 });
  try {
    await assert.rejects(() => _test.githubRepositoryMetadata("example", "archived-repo"), /archivado/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("rejects unknown Skill fields and hidden data in nested objects", () => {
  const unknown = validManifest();
  unknown.private_token = "must-not-be-stored";
  assert.throws(() => _test.validateManifest(unknown));
  const hidden = validManifest();
  hidden.entrypoint.api_key = "must-not-be-stored";
  assert.throws(() => _test.validateManifest(hidden));
});

test("accepts the real demo Skill publisher and license fields", () => {
  const manifest = validManifest();
  manifest.publisher = { name: "Gio Digital", repository: "gio09062009-droid/katia-skill-demo" };
  manifest.license = "MIT";
  assert.equal(_test.validateManifest(manifest).publisher.name, "Gio Digital");
});

test("rejects hidden data inside Plugin entrypoints", () => {
  const manifest = validPluginManifest();
  manifest.entrypoint.secret = "must-not-be-stored";
  assert.throws(() => _test.validatePluginManifest(manifest));
});


test("canonicalizes Plugin action payloads deterministically", () => {
  const left = { pluginId: "katia-demo-calendar", version: "1.0.0", grantedPermissions: ["calendar.read"] };
  const right = { grantedPermissions: ["calendar.read"], version: "1.0.0", pluginId: "katia-demo-calendar" };
  assert.deepEqual(_test.pluginCanonicalize(left), _test.pluginCanonicalize(right));
});

test("binds device authorization hashes to the exact action and payload", async () => {
  const payload = { pluginId: "katia-demo-calendar", approved: true, grantedPermissions: ["calendar.read"] };
  const first = await _test.pluginContextHash("/api/plugins/install", payload);
  const same = await _test.pluginContextHash("/api/plugins/install", { grantedPermissions: ["calendar.read"], approved: true, pluginId: "katia-demo-calendar" });
  const changed = await _test.pluginContextHash("/api/plugins/status", payload);
  assert.equal(first, same);
  assert.notEqual(first, changed);
  assert.match(first, /^[a-f0-9]{64}$/);
});


test("public Plugin API preflights allow cross-origin clients without credentials", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/plugins/catalog", {
    method: "OPTIONS",
    headers: { Origin: "https://example-client.test" }
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("admin API preflights remain restricted to the official GitHub Pages origin", async () => {
  const response = await worker.fetch(new Request("https://extensions.test/api/admin/plugin-submissions", {
    method: "OPTIONS",
    headers: { Origin: "https://example-client.test" }
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});


test("verifies one-use ECDSA Plugin device proofs against the exact action", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const publicKeySpki = _test.pluginB64UrlEncode(new Uint8Array(spki));
  const path = "/api/plugins/install";
  const payload = { pluginId: "katia-demo-calendar", version: "1.0.0", approved: true, grantedPermissions: ["calendar.read"] };
  const contextHash = await _test.pluginContextHash(path, payload);
  const challengeId = "test-device-challenge";
  const expiresAt = Math.floor(Date.now() / 1000) + 120;
  const message = JSON.stringify({ iss: "katia-extensions", aud: "katia-plugins", challengeId, contextHash, expiresAt });
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(message));
  const row = { challenge_id: challengeId, public_key_spki: publicKeySpki, context_hash: contextHash, message, expires_at: expiresAt, used_at: null };
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            first: async () => row,
            run: async () => {
              if (row.used_at !== null) return { meta: { changes: 0 } };
              row.used_at = Math.floor(Date.now() / 1000);
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const body = { ...payload, deviceProof: { challengeId, publicKeySpki, signature: _test.pluginB64UrlEncode(new Uint8Array(signature)) } };
  const verified = await _test.verifyPluginDevice({ DB: db }, path, body);
  assert.match(verified.deviceId, /^device:/);
  const replay = await _test.verifyPluginDevice({ DB: db }, path, body);
  assert.equal(replay.status, 401);
});

test("rejects missing Plugin device proofs", async () => {
  const result = await _test.verifyPluginDevice({ DB: {} }, "/api/plugins/installed", {});
  assert.equal(result.status, 401);
});
