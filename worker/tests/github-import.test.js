import test from "node:test";
import assert from "node:assert/strict";
import { parseGitHubImportUrl, detectGitHubComponents } from "../src/github-import.js";

test("accepts a repository root URL and normalizes it", () => {
  assert.deepEqual(parseGitHubImportUrl("https://github.com/owner/project"), {
    ok: true,
    source: "repository",
    owner: "owner",
    repository: "project",
    ref: null,
    path: "",
    canonicalRepositoryUrl: "https://github.com/owner/project"
  });
});

test("accepts tree and blob URLs with a pinned ref", () => {
  const branchRoot = parseGitHubImportUrl("https://github.com/owner/project/tree/main");
  assert.equal(branchRoot.ok, true);
  assert.equal(branchRoot.path, "");
  const tree = parseGitHubImportUrl("https://github.com/owner/project/tree/main/skills/weather");
  assert.equal(tree.source, "tree");
  assert.equal(tree.ref, "main");
  assert.equal(tree.path, "skills/weather");
  const blob = parseGitHubImportUrl("https://github.com/owner/project/blob/v1/SKILL.md");
  assert.equal(blob.source, "blob");
  assert.equal(blob.path, "SKILL.md");
});

test("accepts a raw GitHub file URL", () => {
  const parsed = parseGitHubImportUrl("https://raw.githubusercontent.com/owner/project/main/SKILL.md");
  assert.equal(parsed.source, "raw");
  assert.equal(parsed.ref, "main");
  assert.equal(parsed.path, "SKILL.md");
});

test("rejects lookalike hosts, credentials, non-HTTPS, query strings, and traversal", () => {
  for (const url of [
    "http://github.com/owner/project",
    "https://github.com.evil.example/owner/project",
    "https://user@github.com/owner/project",
    "https://github.com/owner/project?download=1",
    "https://github.com/owner/project/tree/main/%2e%2e/secrets",
    "https://raw.githubusercontent.com/owner/project/main/../secret"
  ]) assert.equal(parseGitHubImportUrl(url).ok, false, url);
});

test("supports explicit refs for branch names containing slashes", () => {
  const parsed = parseGitHubImportUrl(
    "https://github.com/owner/project/tree/feature/new-skill/SKILL.md",
    { ref: "feature/new-skill" }
  );
  assert.equal(parsed.ref, "feature/new-skill");
  assert.equal(parsed.path, "SKILL.md");
});

test("detects multiple package formats in a single repository", () => {
  const result = detectGitHubComponents([
    "README.md",
    "skills/weather/SKILL.md",
    "plugins/calendar/katia.plugin.json",
    ".claude-plugin/plugin.json",
    "mcp.json",
    "plugin.json",
    "docs/guide.md"
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.components.map(item => item.type).sort(),
    ["agent-skill", "agent-plugin", "claude-code-plugin", "documentation", "katia-plugin", "mcp-declaration"].sort()
  );
  assert.ok(result.components.some(item => item.status === "pending_connection"));
});

test("does not infer executable support from scripts or package.json", () => {
  const result = detectGitHubComponents(["package.json", "install.sh", "scripts/setup.js"]);
  assert.equal(result.components.length, 1);
  assert.equal(result.components[0].type, "repository");
  assert.equal(result.components[0].status, "read_only_only");
});

test("ignores traversal entries and rejects oversized repository trees", () => {
  const result = detectGitHubComponents(["../SKILL.md", "safe/SKILL.md"]);
  assert.equal(result.components.length, 1);
  assert.equal(result.components[0].packagePath, "safe");
  assert.equal(detectGitHubComponents(Array(20001).fill("a")).ok, false);
});
