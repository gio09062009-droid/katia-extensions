import test from "node:test";
import assert from "node:assert/strict";
import { fetchGitHubRepositoryTree } from "../src/github-tree-fetcher.js";

const commitSha = "a".repeat(40);
const treeSha = "b".repeat(40);
const source = { ok: true, source: "repository", owner: "owner", repository: "repo", ref: null, path: "" };

function mockFetch(responses, calls = []) {
  return async (url, options) => {
    calls.push({ url, options });
    const payload = responses.shift();
    return new Response(JSON.stringify(payload.body), { status: payload.status || 200 });
  };
}

test("resolves the default branch to an immutable commit and scans its tree", async () => {
  const calls = [];
  const fetchImpl = mockFetch([
    { body: { private: false, archived: false, default_branch: "main" } },
    { body: { sha: commitSha, commit: { tree: { sha: treeSha } } } },
    { body: { truncated: false, tree: [
      { path: "SKILL.md", type: "blob", mode: "100644", sha: "c".repeat(40), size: 40 },
      { path: "link", type: "blob", mode: "120000", sha: "d".repeat(40), size: 5 },
      { path: "submodule", type: "commit", mode: "160000", sha: "e".repeat(40) }
    ] } }
  ], calls);
  const result = await fetchGitHubRepositoryTree(source, { fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.source.commitSha, commitSha);
  assert.equal(result.source.treeSha, treeSha);
  assert.deepEqual(result.entries.map(item => item.path), ["SKILL.md"]);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.headers["User-Agent"], "Katia-GitHub-Importer");
});

test("uses the exact selected ref and scopes tree results to the requested folder", async () => {
  const calls = [];
  const parsed = { ...source, source: "tree", ref: "v1", path: "skills/weather" };
  const result = await fetchGitHubRepositoryTree(parsed, {
    fetchImpl: mockFetch([
      { body: { private: false, default_branch: "main" } },
      { body: { sha: commitSha, commit: { tree: { sha: treeSha } } } },
      { body: { truncated: false, tree: [
        { path: "skills/weather/SKILL.md", type: "blob", mode: "100644", sha: "c".repeat(40), size: 10 },
        { path: "skills/other/SKILL.md", type: "blob", mode: "100644", sha: "d".repeat(40), size: 10 }
      ] } }
    ], calls)
  });
  assert.equal(result.ok, true);
  assert.equal(result.source.ref, "v1");
  assert.deepEqual(result.entries.map(item => item.path), ["skills/weather/SKILL.md"]);
  assert.ok(calls[1].url.endsWith("/commits/v1"));
});

test("rejects private, archived, truncated, and oversized repositories", async () => {
  const privateResult = await fetchGitHubRepositoryTree(source, {
    fetchImpl: mockFetch([{ body: { private: true, default_branch: "main" } }])
  });
  assert.equal(privateResult.error.code, "PRIVATE_REPOSITORY_UNSUPPORTED");

  const archivedResult = await fetchGitHubRepositoryTree(source, {
    fetchImpl: mockFetch([{ body: { private: false, archived: true, default_branch: "main" } }])
  });
  assert.equal(archivedResult.error.code, "REPOSITORY_UNAVAILABLE");

  const truncatedResult = await fetchGitHubRepositoryTree(source, {
    fetchImpl: mockFetch([
      { body: { private: false, default_branch: "main" } },
      { body: { sha: commitSha, commit: { tree: { sha: treeSha } } } },
      { body: { truncated: true, tree: [] } }
    ])
  });
  assert.equal(truncatedResult.error.code, "GITHUB_TREE_TRUNCATED");

  const oversizedResult = await fetchGitHubRepositoryTree(source, {
    maximumEntries: 1,
    fetchImpl: mockFetch([
      { body: { private: false, default_branch: "main" } },
      { body: { sha: commitSha, commit: { tree: { sha: treeSha } } } },
      { body: { truncated: false, tree: [
        { path: "a", type: "blob", mode: "100644" },
        { path: "b", type: "blob", mode: "100644" }
      ] } }
    ])
  });
  assert.equal(oversizedResult.error.code, "GITHUB_TREE_INVALID");
});

test("rejects invalid sources and missing blob paths", async () => {
  assert.equal((await fetchGitHubRepositoryTree({ ok: false })).error.code, "INVALID_GITHUB_SOURCE");
  const missing = await fetchGitHubRepositoryTree(
    { ...source, source: "blob", ref: "main", path: "missing.txt" },
    { fetchImpl: mockFetch([
      { body: { private: false, default_branch: "main" } },
      { body: { sha: commitSha, commit: { tree: { sha: treeSha } } } },
      { body: { truncated: false, tree: [] } }
    ]) }
  );
  assert.equal(missing.error.code, "GITHUB_FILE_NOT_FOUND");
});

test("does not follow redirects or accept unsafe refs", async () => {
  const result = await fetchGitHubRepositoryTree(
    { ...source, ref: "../main" },
    { fetchImpl: mockFetch([{ body: { private: false, default_branch: "main" } }]) }
  );
  assert.equal(result.error.code, "INVALID_GITHUB_REF");
});
