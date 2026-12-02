import test from "node:test";
import assert from "node:assert/strict";
import { _test } from "../src/index.js";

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
