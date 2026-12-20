# GitHub Import Detector Prototype

**State:** isolated prototype, not connected to live routes or frontend.

Module: `worker/src/github-import.js`  
Tests: `worker/tests/github-import.test.js`

## API

`parseGitHubImportUrl(input, options?)` is a pure URL normalizer. It accepts HTTPS repository, tree, blob, and raw-file URLs from the canonical GitHub hosts only. It rejects credentials, ports, query/fragment data, lookalike hosts, malformed segments, and traversal paths. When a branch name contains slashes, the caller must supply that exact branch in `options.ref` so the remaining URL path can be separated unambiguously.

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

Unknown repositories are classified as read-only inspection only. The bounded GitHub tree fetcher is now implemented in `worker/src/github-tree-fetcher.js`. It resolves the default or selected ref to a commit SHA, reads the recursive Git tree, rejects truncated/oversized trees, ignores symlinks/submodules, and filters a requested package subdirectory. It accepts an optional server-side GitHub token; without one, GitHub's unauthenticated REST API rate limit applies. No token is configured by this prototype.

Automated Worker CI currently passes 76 tests, including the new URL parser, component detector, and tree fetcher. The next backend step is to connect these pure modules into a single inspect endpoint, fetch and validate each detected manifest, and compute package digests. Only after those steps should the installer orchestrate existing Skills/Plugin registration.
