# GitHub Import Detector Prototype

**State:** isolated prototype, not connected to live routes or frontend.

Modules: `worker/src/github-import.js`, `worker/src/github-tree-fetcher.js`, and `worker/src/github-import-inspector.js`  
Tests: `worker/tests/github-import.test.js`, `worker/tests/github-tree-fetcher.test.js`, and `worker/tests/github-import-inspector.test.js`

## API

`parseGitHubImportUrl(input, options?)` is a pure URL normalizer. It accepts HTTPS repository, tree, blob, and raw-file URLs from the canonical GitHub hosts only. It rejects credentials, ports, query/fragment data, lookalike hosts, malformed segments, and traversal paths. When a branch name contains slashes, the caller must supply that exact branch in `options.ref` so the remaining URL path can be separated unambiguously.

`fetchGitHubRepositoryTree(parsed, options?)` resolves the default or selected ref to a commit SHA, fetches the recursive tree through GitHub's API, enforces response/file-count limits, rejects truncated trees, ignores symlinks/submodules, and optionally scopes the result to a selected package folder. A server-side GitHub token can be passed by configuration; unauthenticated GitHub API rate limits still apply.

`detectGitHubComponents(paths)` classifies paths from an already fetched repository tree. It recognizes:
- Agent Skills through `SKILL.md`.
- Katya Skills through `katia.skill.json`.
- Katya Plugins through `katia.plugin.json`.
- Agent Plugin manifests through root `plugin.json`.
- Claude Code Plugins through `.claude-plugin/plugin.json`.
- MCP declarations through `mcp.json` or `.mcp.json`.
- Root documentation through `README.md`.

The detector returns all recognized component roots rather than stopping at the first marker. It deduplicates Skill paths and limits tree processing to 20,000 entries.

## Deliberate limitations

This prototype does not:
- Fetch a GitHub repository or resolve a branch to a commit.
- Fetch or validate manifest contents/frontmatter.
- Verify package hashes or licenses.
- Install or register a package.
- Connect MCP servers or external accounts.
- Execute scripts, hooks, commands, dependency managers, or project builds.

Unknown repositories are classified as read-only inspection only. The bounded GitHub tree fetcher is implemented in `worker/src/github-tree-fetcher.js`, and `worker/src/github-import-inspector.js` connects URL parsing, tree retrieval, and component detection into one read-only inspection function. It resolves the default or selected ref to a commit SHA, reads the recursive Git tree, rejects truncated/oversized trees, ignores symlinks/submodules, and filters a requested package subdirectory. It accepts an optional server-side GitHub token; without one, GitHub's unauthenticated REST API rate limit applies. No token is configured by this prototype.

Automated Worker CI currently passes 79 tests, including the URL parser, component detector, tree fetcher, and end-to-end inspection report. The next backend step is to connect these pure modules into a single inspect endpoint, fetch and validate each detected manifest, and compute package digests. Only after those steps should the installer orchestrate existing Skills/Plugin registration.
