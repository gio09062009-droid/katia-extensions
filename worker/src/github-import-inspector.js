import { parseGitHubImportUrl, detectGitHubComponents } from "./github-import.js";
import { fetchGitHubRepositoryTree } from "./github-tree-fetcher.js";

/**
 * Inspect a public GitHub URL and return every recognized component.
 * This is discovery only: no package is installed, activated, connected, or executed.
 */
export async function inspectGitHubImport(input, options = {}) {
  const parsed = parseGitHubImportUrl(input, options.ref ? { ref: options.ref } : {});
  if (!parsed.ok) {
    return { ok: false, stage: "url", error: { code: "INVALID_GITHUB_URL", message: parsed.error } };
  }

  const fetched = await fetchGitHubRepositoryTree(parsed, {
    fetchImpl: options.fetchImpl,
    token: options.token,
    maximumEntries: options.maximumEntries,
    maximumBytes: options.maximumBytes,
    timeoutMs: options.timeoutMs
  });
  if (!fetched.ok) {
    return { ok: false, stage: "repository", error: fetched.error };
  }

  const detection = detectGitHubComponents(fetched.entries);
  if (!detection.ok) {
    return { ok: false, stage: "detection", error: { code: "DETECTION_FAILED", message: detection.error } };
  }

  return {
    ok: true,
    status: "inspection_only",
    source: {
      repository: `${fetched.source.owner}/${fetched.source.repository}`,
      ref: fetched.source.ref,
      commitSha: fetched.source.commitSha,
      treeSha: fetched.source.treeSha,
      packagePath: fetched.source.packagePath,
      canonicalUrl: parsed.canonicalRepositoryUrl
    },
    components: detection.components,
    scannedFiles: detection.scannedFiles,
    installableCount: 0,
    installedCount: 0,
    warnings: [
      "La inspección no instala ni activa componentes.",
      "Los manifiestos y permisos todavía deben validarse antes de instalar.",
      "Los scripts, comandos, hooks y servidores MCP no se ejecutan."
    ]
  };
}
