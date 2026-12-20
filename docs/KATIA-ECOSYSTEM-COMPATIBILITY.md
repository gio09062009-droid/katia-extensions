# Katia Ecosystem — compatibility and integration plan

**Status:** research-backed architecture proposal in a development branch.  
**Production:** unchanged.  
**Goal:** make Katya extensible across open agent ecosystems without executing untrusted packages by default.

## 1. Product direction

Katya should support a broad ecosystem comparable in spirit to Claude Code and Claude's extensibility:

- Skills: portable task instructions and reference material.
- Plugins: bundles that can contribute Skills, tools, MCP servers, commands, and integrations.
- Tools: typed operations exposed through a permission gateway.
- Browser agent: controlled browser sessions for real web workflows.
- Memory/context: searchable project knowledge and cross-session decisions.
- Code agent: repository inspection, patches, Git workflows, and eventually isolated terminal execution.
- Harness/orchestration: plans, traces, evaluations, checkpoints, and optional specialist agents.
- Visual design Skills: reusable procedures for diagrams, documentation, and other artifacts.

Compatibility is not the same as unrestricted execution. Katya may import and inspect more formats than it can safely execute. The host decides what capabilities are supported.

## 2. Standards-first compatibility

### Agent Skills

Support the open Agent Skills directory convention:
- Required SKILL.md.
- Optional metadata/frontmatter.
- Optional references/ and assets/.
- Preserve original files and source revision.
- Convert supported metadata into Katya's internal manifest.
- Load only matching, enabled Skills and treat their text as untrusted instructions.

Initial import mode:
- Accept declarative Markdown, JSON, and text.
- Preserve references/assets as inert package data where the current analyzer allows.
- Detect scripts/ and other executable content and mark the package as requiring a future isolated Runner.
- Never execute imported scripts in the browser or chat Worker.

### Agent Plugins and Claude Code-style plugins

Design an adapter layer rather than hard-coding one vendor's layout.

Recognize and parse plugin manifests, including:
- Agent Plugins-style plugin.json.
- Claude Code-style .claude-plugin/plugin.json.
- Bundled Skills and declared metadata.
- MCP server declarations as connection requests, not auto-connect instructions.

Compatibility levels:
1. Discover: identify plugin and manifest.
2. Inspect: display source, license, requested capabilities, commands, hooks, scripts, and MCP declarations.
3. Install declarative parts: install supported Skills and static assets.
4. Connect tools: enable approved MCP/tool adapters with scoped permissions.
5. Execute extensions: only after isolated Runner support and explicit per-capability approval.

Do not run lifecycle hooks, shell commands, scripts, or install-time code during import.

### MCP

MCP should be a first-class tool integration path:
- Server registry with publisher, source, version, transport, and declared tools.
- Per-server connection approval.
- Per-tool permission scopes and input validation.
- Timeouts, rate limits, output-size limits, and audit records.
- Secrets remain in server-side secret storage; never in Skill text or model context.
- Tool results are untrusted data and cannot override system or user instructions.

## 3. Reference projects from the user's research

The projects below are architectural references, not dependencies to install wholesale.

| Project | Useful capability | Katya integration decision |
|---|---|---|
| browser-use/browser-use | Real browser automation using a persistent agent loop and Chrome DevTools Protocol; MIT | Browser adapter behind a separate browser service/Runner. Never inside the chat Worker. |
| rohitg00/agentmemory | Local-first persistent coding-agent memory; Apache-2.0 | Study memory capture/retrieval patterns. Do not assume its Node runtime can run in Cloudflare Workers. Preserve Katya's existing memory until migration is proven. |
| K-Dense-AI/scientific-agent-skills | Large Agent Skills + Agent Plugins collection; MIT | Test the standard importer with a small, safe, declarative sample first. Scripts and external database connectors remain disabled until reviewed and supported. |
| mukul975/Anthropic-Cybersecurity-Skills | Defensive security knowledge library; Apache-2.0 | Allow only reviewed defensive, educational, and hardening-oriented material. Do not enable offensive or dual-use procedures as executable tools. |
| volcengine/OpenViking | Unified context database for knowledge, memory, and Skills; AGPL-3.0 | Study the inspectable context filesystem and retrieval design. Do not embed or fork it until licensing and deployment implications are reviewed. |
| walkinglabs/awesome-harness-engineering | Curated patterns for memory, evaluations, permissions, observability, and orchestration | Use as a design/research index, not as a runtime dependency. |
| cathrynlavery/diagram-design | Reusable diagram-design Skill; MIT | Import as a declarative design Skill after checking its actual package files and supported format. |

## 4. Proposed Katya architecture

    Katya UI
      |
      v
    Brain / Planner ---- Memory & Context Service
      |
      +---- Skill Router ---- Skills Registry / Package Store
      |
      +---- Plugin Manager -- MCP / Tool Adapters
      |
      +---- Browser Gateway - Isolated Browser Service
      |
      +---- Code Orchestrator
                 |
                 v
            Permission Gateway
                 |
                 v
            Isolated Runner
            workspace + terminal + tests
                 |
                 v
            trace + artifacts + diff + verification

Cloudflare Workers remain suitable for authentication, routing, API validation, rate limits, and orchestration. They are not treated as general-purpose Linux machines.

## 5. Security and trust model

Every imported extension is untrusted until reviewed.

Required controls:
- Pin source to immutable commit/release and calculate SHA-256.
- Record publisher, repository, version, license, source path, and review status.
- Validate manifests against a versioned schema.
- Reject path traversal, oversized packages, duplicate IDs, malformed metadata, and unsupported file types.
- Separate requested permissions from granted permissions.
- Default to no permissions.
- Do not auto-run install hooks, scripts, shell commands, or MCP servers.
- Require explicit approval before writes, external messages, purchases, publication, deletion, or production changes.
- Use isolated, short-lived workspaces for execution.
- Keep secrets out of model context, Skill packages, logs, and generated diffs.
- Provide uninstall/revoke, package version pinning, and audit history.
- Fail closed if identity, permission, or integrity checks fail.

Cybersecurity content is limited to authorized defensive education, secure configuration, auditing, and remediation. Importing a security Skill never grants access to systems or authorizes intrusive testing.

## 6. Memory and context strategy

Do not replace the current Katya memory system abruptly.

Build a context interface with separate namespaces:
- user: durable user preferences and explicitly saved facts.
- project: architecture, files, decisions, constraints, and known issues.
- session: current task plan, tool results, and checkpoints.
- skill: versioned Skill instructions and references.
- tool: tool schemas and integration metadata.

Retrieval should be selective, explainable, bounded by token/byte budgets, and scoped to the current user/project. The user must be able to inspect and correct project memory. Sensitive values and credentials must never be stored as ordinary memory.

## 7. Agent harness and multi-agent workflow

Start with one orchestrator and specialist roles as bounded task profiles, not independent autonomous agents with unrestricted access.

Initial roles:
- Researcher: gathers sources and returns cited findings.
- Planner: creates an ordered plan and identifies risks.
- Implementer: prepares a narrow patch in a workspace.
- Reviewer: independently checks the diff and tests.
- Reporter: summarizes verified results and remaining work.

All roles share the same permission gateway. A role cannot grant itself permissions. Parallel work is allowed only on isolated branches/workspaces or non-overlapping files. The orchestrator resolves conflicts before applying changes.

Every task should produce:
- goal and scope;
- plan and approval checkpoints;
- tool/action trace;
- files read and changed;
- test results with provenance;
- final diff/artifacts;
- cleanup status.

## 8. Phased implementation

### Phase A — Compatibility foundation
- [ ] Define internal Skill and Plugin schemas.
- [ ] Add Agent Skills SKILL.md importer.
- [ ] Add Agent Plugins and Claude Code manifest inspection adapters.
- [ ] Add package provenance, license, digest, and review status.
- [ ] Add fixtures for valid, invalid, oversized, and unsupported packages.

### Phase B — Skills catalog and builder
- [ ] Unified search/catalog experience over the existing Skills service.
- [ ] Install, update, disable, uninstall, and rollback.
- [ ] Skill builder that creates declarative packages from a user brief.
- [ ] Validate generated packages before publishing or installing.
- [ ] Keep the existing Skills catalog as the source of truth until migration is proven.

### Phase C — Plugin and MCP gateway
- [ ] Plugin manifest discovery and inspection.
- [ ] Tool adapter registry and MCP connection approval.
- [ ] Per-tool permission grants, revocation, rate limits, and audit trail.
- [ ] No install-time code execution.

### Phase D — Code and browser services
- [ ] Expand Brain's task/capability selector for code workflows.
- [ ] GitHub read-only Repository Mode.
- [ ] Branch-based patch preview and approval.
- [ ] Isolated Runner with quotas, filesystem, terminal, and tests.
- [ ] Browser service with explicit navigation/action policies.

### Phase E — Memory and harness
- [ ] Project-scoped memory interface and retrieval tests.
- [ ] Task checkpoints, traces, evaluation fixtures, and cancellation.
- [ ] Specialist roles with isolated workspaces and review gates.
- [ ] Recovery after tool failure and resumable long-running tasks.

### Phase F — User experience and release
- [ ] Skills/Plugins discovery storefront and update notices.
- [ ] Activity log, permission center, and extension details.
- [ ] Reorganize buttons/navigation after functions are stable.
- [ ] Staging regression suite before any production deployment.

## 9. Compatibility promise

Katya aims to support the broadest practical subset of open agent standards, not claim perfect compatibility with every vendor extension.

A package is shown as:
- Compatible: supported and validated declarative parts can be installed.
- Partially compatible: some parts are supported; unsupported scripts/tools are clearly listed.
- Requires Runner: package needs execution capabilities not yet available.
- Blocked: invalid, unsafe, unlicensed for the intended use, or unsupported.

No package is described as installed or working until its supported components pass validation and a real integration test.

## 10. Production boundary

All work in this plan remains in development branches and test environments. Do not update the production Brain, Skills Worker, Extensions API, frontend, or live catalog until implementation tests pass and the user explicitly approves deployment.
