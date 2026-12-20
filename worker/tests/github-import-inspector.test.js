import test from "node:test";
import assert from "node:assert/strict";
import { inspectGitHubImport } from "../src/github-import-inspector.js";

const commitSha = "a".repeat(40);
const treeSha = "b".repeat(40);

function mockFetch(responses) {
  return async () => {
    const payload = responses.shift();
    return new Response(JSON.stringify(payload), { status: 200 });
  };
}

test("inspects a GitHub URL and returns all detected components without installing", async () => {
  const result = await inspectGitHubImport("https://github.com/owner/repo", {
    fetchImpl: mockFetch([
      { private: false, archived: false, default_branch: "main" },
      { sha: commitSha, commit: { tree: { sha: treeSha } } },
      { truncated: false, tree: [
        { path: "README.md", type: "blob", mode: "100644", sha: "c".repeat(40), size: 20 },
        { path: "skills/research/SKILL.md", type: "blob", mode: "100644", sha: "d".repeat(40), size: 20 },
        { path: "mcp.json", type: "blob", mode: "100644", sha: "e".repeat(40), size: 20 }
      ] }
    ])
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, "inspection_only");
  assert.equal(result.source.commitSha, commitSha);
  assert.deepEqual(result.components.map(item => item.type).sort(), ["agent-skill", "documentation", "mcp-declaration"].sort());
  assert.equal(result.installableCount, 0);
  assert.equal(result.installedCount, 0);
  assert.ok(result.warnings.some(item => item.includes("no instala")));
});

test("returns URL validation errors without making network requests", async () => {
  let calls = 0;
  const result = await inspectGitHubImport("https://github.com.evil.example/owner/repo", {
    fetchImpl: async () => { calls++; throw new Error("must_not_fetch"); }
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "url");
  assert.equal(calls, 0);
});

test("reports repository and tree errors without claiming success", async () => {
  const result = await inspectGitHubImport("https://github.com/owner/repo", {
    fetchImpl: mockFetch([{ private: true, default_branch: "main" }])
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "repository");
  assert.equal(result.error.code, "PRIVATE_REPOSITORY_UNSUPPORTED");
});
