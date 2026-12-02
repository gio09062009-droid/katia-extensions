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
