# Katia Universal GitHub Installer

**Status:** implementation contract / development proposal.  
**Production:** unchanged.  
**User experience goal:** one GitHub URL field that lets Katya identify, inspect, and install every supported component it can safely use.

## 1. User flow

The Skills and Plugins importers should converge into one entry point:

1. User pastes a GitHub URL.
2. Katya normalizes the URL and resolves owner, repository, requested ref, and optional subpath.
3. Katya fetches repository metadata and pins the selected ref to an immutable commit SHA.
4. The package scanner inspects the repository tree and classifies all recognizable components.
5. Katya shows a concise report: what was found, what can be installed now, what needs a connection or Runner, requested permissions, license, source commit, and warnings.
6. Katya automatically installs supported declarative components that need no extra permissions.
7. Components requiring external access, account linking, MCP server connection, file writes, terminal access, or other sensitive capabilities remain pending until the user grants the specific permission.
8. Katya verifies installation by reading the installed record and package digest, then shows the installed components and any skipped components.

The normal path should require only the pasted URL and one click. Advanced ref/subdirectory options stay optional.

## 2. URL forms

The resolver should accept and normalize:
- https://github.com/owner/repo
- https://github.com/owner/repo/tree/branch
- https://github.com/owner/repo/tree/branch/path/to/package
- https://github.com/owner/repo/blob/branch/path/to/file
- GitHub release/tag URLs when a supported package can be resolved.
- https://raw.githubusercontent.com/owner/repo/ref/path/to/file for individual supported files.

Reject non-HTTPS URLs, lookalike domains, credentials in URLs, unexpected hosts, malformed owner/repo names, encoded traversal, and refs/paths that escape the repository. Do not fetch arbitrary external URLs through the GitHub resolver.

## 3. Component detection

The scanner should classify independently so one unsupported component does not block supported components in the same repository.

| Component | Detection | Installation behavior |
|---|---|---|
| Agent Skill | SKILL.md with valid Agent Skills frontmatter | Install declarative instructions and inert references/assets; enable only when safe and compatible. |
| Agent Plugin | plugin.json plus standard component locations | Install supported Skills; parse MCP declarations separately. |
| Claude Code plugin | .claude-plugin/plugin.json, bundled Skills, commands, agents, hooks | Import supported declarative parts; list unsupported client-specific parts. |
| Katya Plugin | katia.plugin.json plus supported declarative entrypoint | Validate against Katya schema and install through the plugin manager. |
| MCP server | mcp.json or supported MCP declaration | Save a pending connection definition; do not auto-connect or launch a server. |
| Documentation/reference pack | README, docs, references, examples | Store as project/skill reference data, not executable code. |
| Project/template/repository | recognizable source tree and project metadata | Offer as a workspace/project template; do not execute install scripts. |
| Single file | supported text/manifest file from a GitHub blob/raw URL | Import only if the file type has a known handler. |
| Unknown repository | no supported component detected | Explain what was found and offer safe read-only inspection; do not claim it was installed. |

A repository may contain several component types. Return a component list rather than selecting only the first match.

## 4. Compatibility levels

Every detected component receives one explicit state:

- ready: supported, validated, no additional permissions required.
- installed_disabled: installed, but requires explicit activation or a permission.
- pending_connection: MCP/tool connection needs user approval or account setup.
- requires_runner: includes scripts, commands, hooks, executable agents, or build steps that need an isolated execution service.
- partial: supported components installed; unsupported pieces are listed.
- rejected: invalid manifest, unsafe path, unsupported package, integrity failure, or prohibited content.

The UI must never display a package as fully installed when only part of it was imported.

## 5. Automatic installation policy

Automatic means the installer handles the routine work after the user submits the URL. It does not mean granting every permission requested by the repository.

Allowed automatic path:
- Fetch public GitHub metadata and package files.
- Pin source to immutable commit and calculate SHA-256.
- Validate manifest and package structure.
- Import declarative Skill instructions and inert references/assets.
- Register the validated package in the relevant Katya catalog.
- Install no-permission components in a disabled-by-default or safe-ready state according to the component type.
- Verify the installed record and report the result.

Must remain explicit:
- Enabling a Plugin that requests permissions.
- Connecting an MCP server or OAuth account.
- Granting filesystem, browser, network, calendar, messaging, or other tool permissions.
- Running scripts, shell commands, hooks, dependency installation, build steps, or tests.
- Applying project changes, deleting files, publishing packages, or changing production systems.

Never execute imported code during discovery, validation, or installation.

## 6. Package and repository security

- Treat all GitHub content as untrusted, including README and Skill instructions.
- Pin source repository, ref, commit SHA, package path, and SHA-256.
- Enforce maximum file count, total bytes, per-file bytes, depth, and request time.
- Reject symlinks escaping the package root, path traversal, duplicate normalized paths, archives with zip-slip paths, and malformed Unicode/path encodings.
- Ignore hidden or client-specific folders unless a known adapter explicitly handles them.
- Do not fetch submodules or Git LFS objects automatically in the first version.
- Do not execute lifecycle scripts, hooks, commands, or MCP server declarations.
- Scan for secrets and report likely exposed credentials without echoing their values.
- Keep requested permissions separate from granted permissions.
- Store credentials only in server-side secret storage, never in imported files or model context.
- Support uninstall, revoke, version pinning, integrity re-check, and audit history.

## 7. Backend architecture

Add a dedicated import pipeline rather than expanding the current narrow analyzers in-place:

- github-url-resolver: validates and normalizes GitHub URLs.
- repository-inspector: reads the pinned tree and discovers component roots.
- component-adapters: one validator per supported package format.
- package-policy: compatibility classification, limits, licenses, and permissions.
- package-store: immutable package storage with digest.
- install-orchestrator: installs supported parts using the existing Skills and Plugins services.
- install-verifier: reads back the installed state and verifies source digest.
- audit-log: records import, partial success, permission grants, failure, and uninstall.

The pipeline should return a structured import report, for example:

    {
      "source": {
        "repository": "owner/repo",
        "commit": "immutable-sha",
        "packagePath": "/"
      },
      "components": [
        {
          "type": "agent-skill",
          "id": "example-skill",
          "status": "installed",
          "permissions": []
        },
        {
          "type": "mcp-server",
          "id": "example-tools",
          "status": "pending_connection",
          "permissions": ["network.read"]
        }
      ],
      "warnings": [],
      "installed": ["example-skill"],
      "pending": ["example-tools"]
    }

This is a target contract, not an existing API response.

## 8. Current Katya integration findings

### Frontend
- katia-ai/index.html already has a Skill GitHub import flow, but it asks for owner/repo and a ref through prompts, registers a Skill in the catalog, and does not install it in the same flow.
- The same page has a Plugin URL field. It accepts a repository URL and calls /api/plugins/submit; the UI reports that the submission is pending review and explicitly says it is not installed or executable.
- These two entry points should eventually become one shared GitHub import UI with a structured component report.

### Existing Skills backend
- The existing Skills service analyzes and registers the current Katya declarative Skill package format.
- Its current analyzer accepts only limited text/declarative package files and does not execute scripts.
- Keep the existing Skills route operational while a compatibility adapter is introduced.

### Existing Plugin Worker
- katia-plugins-worker contains package inspection, submission, review, and installation repository modules.
- Its public API documentation states that the D1 catalog is read-only and the required database binding is not configured.
- Its review workflow documentation states that migrations, reviewer records, and production deployment are not complete.
- Its installation repository requires explicit consent and only installs an exact approved version.
- Therefore the Plugin Worker is not yet a live universal auto-installer. Do not assume its repository code is connected to the current UI or deployed service.

## 9. Delivery phases

### Phase 1 — URL intake and detection
- [ ] Replace the Skill prompt with a URL field and optional advanced ref/path.
- [ ] Reuse the Plugin URL field in a shared GitHub import panel.
- [ ] Implement strict URL resolver and immutable commit pinning.
- [ ] Scan tree and return a multi-component report without installing anything.
- [ ] Add tests for URL forms, invalid hosts, paths, refs, mixed repositories, and empty repositories.

### Phase 2 — Declarative auto-install
- [ ] Add Agent Skills adapter.
- [ ] Add Agent Plugins adapter for plugin.json, skills/, and mcp.json.
- [ ] Add Claude Code plugin manifest inspection adapter.
- [ ] Auto-install validated no-permission declarative Skills.
- [ ] Verify installed records and digest.
- [ ] Preserve partial success and clearly report skipped components.

### Phase 3 — Plugin and MCP permissions
- [ ] Connect the importer to the real Plugin installation API.
- [ ] Complete D1/R2/identity/review deployment in staging.
- [ ] Add consent UI and per-permission grants.
- [ ] Keep MCP connection pending until user approval and server validation.

### Phase 4 — Runner-backed extensions
- [ ] Add isolated Runner and workspace policy.
- [ ] Add script/command/hook analysis and dependency review.
- [ ] Enable optional execution only in the Runner with quotas, allowlists, logs, and cleanup.
- [ ] Add rollback and revocation tests.

### Phase 5 — Production release
- [ ] Run regression tests for chat, voice, memory, Skills, Plugins, and existing integrations.
- [ ] Test imports with public fixtures from multiple ecosystems.
- [ ] Deploy to staging and verify end-to-end installation.
- [ ] Ask for explicit approval before production deployment.

## 10. Acceptance criteria

The feature is not complete until:
- One GitHub URL can discover multiple supported components in one repository.
- The source is pinned to a commit and every package has a verified digest.
- A valid declarative Skill installs from the URL without a second manual catalog-install step.
- A mixed Plugin installs supported Skills while keeping MCP connections pending.
- Unsupported scripts and hooks are clearly identified and never executed.
- The installed component appears in Katya's installed list and can be disabled/uninstalled.
- Partial failure does not corrupt or block already validated components.
- Existing chat, voice, memory, Skills, and Plugin flows pass regression tests.
- The UI never claims success until the backend confirms and verification succeeds.

## 11. Production boundary

This document does not change the live frontend, Workers, catalog, D1 database, R2 storage, or production configuration. Implement the pipeline in isolated branches and staging first.
