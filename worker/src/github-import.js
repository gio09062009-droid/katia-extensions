const GITHUB_WEB_HOST = "github.com";
const GITHUB_RAW_HOST = "raw.githubusercontent.com";
const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const REF_PATTERN = /^[A-Za-z0-9._/-]{1,200}$/;
const MAX_TREE_ENTRIES = 20000;

function invalid(message) {
  return { ok: false, error: message };
}

function safeRepositoryPath(value) {
  if (typeof value !== "string" || value.length > 1024) return false;
  if (value.startsWith("/") || value.endsWith("/") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return false;
  const parts = value.split("/");
  return parts.every(part => part && part !== "." && part !== ".." && !part.includes(":"));
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Accept only canonical GitHub repository, tree, blob, and raw-file URLs.
 * This resolver performs no network requests and never follows arbitrary hosts.
 * For refs containing slashes, callers should pass an explicit ref in options.
 */
export function parseGitHubImportUrl(input, options = {}) {
  if (typeof input !== "string" || input.length > 2048) return invalid("Pegá una URL válida de GitHub.");
  const trimmed = input.trim();
  const rawPathMatch = trimmed.match(/^https:\/\/[^/?#]+(\/[^?#]*)?/i);
  if (!rawPathMatch) return invalid("La URL no tiene un formato válido.");
  const rawPath = rawPathMatch[1] || "/";
  const rawSegments = rawPath.split("/").filter(Boolean).map(decodeSegment);
  if (rawSegments.some(segment => segment === null || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\\\"))) {
    return invalid("La ruta de GitHub contiene segmentos no válidos.");
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return invalid("La URL no tiene un formato válido.");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) {
    return invalid("La URL debe ser HTTPS y no puede incluir credenciales, puerto, parámetros ni fragmentos.");
  }

  const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  if (segments.some(segment => segment === null || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\"))) {
    return invalid("La ruta de GitHub contiene segmentos no válidos.");
  }

  if (url.hostname === GITHUB_RAW_HOST) {
    if (segments.length < 4) return invalid("La URL raw debe incluir propietario, repositorio, referencia y archivo.");
    const [owner, repository, ref, ...fileParts] = segments;
    const filePath = fileParts.join("/");
    if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repository) || repository.endsWith(".git") ||
        !REF_PATTERN.test(ref) || !safeRepositoryPath(filePath)) {
      return invalid("La URL raw no identifica un archivo de GitHub válido.");
    }
    return { ok: true, source: "raw", owner, repository, ref, path: filePath, canonicalRepositoryUrl: `https://github.com/${owner}/${repository}` };
  }

  if (url.hostname !== GITHUB_WEB_HOST) return invalid("Por seguridad, solo se aceptan enlaces de github.com o raw.githubusercontent.com.");
  if (segments.length < 2) return invalid("La URL debe apuntar a un repositorio de GitHub.");
  const [owner, repository, kind, ...rest] = segments;
  if (!OWNER_PATTERN.test(owner) || !REPO_PATTERN.test(repository) || repository.startsWith(".") || repository.endsWith(".git")) {
    return invalid("El propietario o repositorio no tiene un formato válido.");
  }

  if (!kind) {
    if (rest.length) return invalid("La ruta del repositorio no es válida.");
    return { ok: true, source: "repository", owner, repository, ref: options.ref || null, path: "", canonicalRepositoryUrl: `https://github.com/${owner}/${repository}` };
  }

  if (kind !== "tree" && kind !== "blob") return invalid("Solo se admiten enlaces a repositorios, carpetas (tree) o archivos (blob).");
  if (rest.length < 1) return invalid("El enlace debe incluir una referencia.");
  const ref = options.ref || rest[0];
  const refSegments = options.ref ? String(options.ref).split("/") : [rest[0]];
  if (options.ref && rest.length <= refSegments.length) {
    return { ok: true, source: kind, owner, repository, ref, path: "", canonicalRepositoryUrl: `https://github.com/${owner}/${repository}` };
  }
  const pathParts = options.ref ? rest.slice(refSegments.length) : rest.slice(1);
  const path = pathParts.join("/");
  if (!REF_PATTERN.test(ref) || !safeRepositoryPath(path)) return invalid("La referencia o ruta indicada no es válida.");
  if (kind === "blob" && (!path || path.endsWith("/"))) return invalid("La ruta del archivo no es válida.");
  return { ok: true, source: kind, owner, repository, ref, path, canonicalRepositoryUrl: `https://github.com/${owner}/${repository}` };
}

const normalizeTreePath = value => String(value || "").replace(/^\.\//, "").replace(/\\/g, "/");

function addComponent(found, key, type, path, status, note) {
  if (!found.has(key)) found.set(key, { type, packagePath: path, status, note });
}

/**
 * Classifies recognizable package markers from a repository tree.
 * It does not fetch manifests, validate trust, install packages, or execute code.
 */
export function detectGitHubComponents(paths) {
  if (!Array.isArray(paths) || paths.length > MAX_TREE_ENTRIES) {
    return { ok: false, error: "El árbol del repositorio supera el límite permitido." };
  }
  const normalized = [];
  for (const item of paths) {
    const raw = typeof item === "string" ? item : item?.path;
    if (typeof raw !== "string" || !raw || raw.length > 1024 || raw.startsWith("/") || raw.includes("\\") ||
        /[\u0000-\u001f\u007f]/.test(raw)) continue;
    const path = normalizeTreePath(raw);
    const parts = path.split("/");
    if (parts.some(part => !part || part === "." || part === "..")) continue;
    normalized.push(path);
  }
  const files = new Set(normalized);
  const found = new Map();

  for (const file of normalized) {
    const parts = file.split("/");
    const name = parts.at(-1);
    const parent = parts.length > 1 ? parts.slice(0, -1).join("/") : "";
    const packagePath = parent || ".";

    if (name === "SKILL.md") {
      addComponent(found, `skill:${packagePath}`, "agent-skill", packagePath, "needs_validation", "Se detectó SKILL.md; falta validar frontmatter, contenido y recursos.");
    }
    if (name === "katia.skill.json") {
      addComponent(found, `katia-skill:${packagePath}`, "katia-skill", packagePath, "needs_validation", "Se detectó el manifiesto de Skill de Katya.");
    }
    if (name === "katia.plugin.json") {
      addComponent(found, `katia-plugin:${packagePath}`, "katia-plugin", packagePath, "needs_validation", "Se detectó el manifiesto de Plugin de Katya.");
    }
    if (name === "plugin.json" && parent === ".claude-plugin") {
      addComponent(found, "claude-plugin:.", "claude-code-plugin", ".", "partial", "Se detectó un Plugin de Claude Code; cada componente requiere un adaptador compatible.");
    }
    if (name === "plugin.json" && parent === "") {
      addComponent(found, "agent-plugin:.", "agent-plugin", ".", "needs_validation", "Se detectó un manifiesto de Agent Plugin; falta validar sus componentes y permisos.");
    }
    if ((name === "mcp.json" || name === ".mcp.json") && !found.has(`mcp:${packagePath}`)) {
      addComponent(found, `mcp:${packagePath}`, "mcp-declaration", packagePath, "pending_connection", "La declaración MCP puede importarse, pero conectar o ejecutar el servidor requiere aprobación.");
    }
    if (name === "README.md" && packagePath === "." && !found.has("readme:.")) {
      addComponent(found, "readme:.", "documentation", ".", "ready_for_import", "Se detectó documentación raíz.");
    }
  }

  const hasSkillDirectory = normalized.some(path => path.startsWith("skills/") && path.endsWith("/SKILL.md"));
  if (hasSkillDirectory) {
    for (const path of normalized.filter(item => item.startsWith("skills/") && item.endsWith("/SKILL.md"))) {
      const packagePath = path.slice(0, -"/SKILL.md".length);
      addComponent(found, `agent-skill:${packagePath}`, "agent-skill", packagePath, "needs_validation", "Skill incluida dentro del directorio skills/.");
    }
  }
  if (files.has(".claude-plugin/plugin.json")) {
    const plugin = found.get("claude-plugin:.");
    if (plugin) {
      plugin.note = "Se detectó el manifiesto Claude Code; Skills/commands/agents se inspeccionarán por separado y hooks no se ejecutarán.";
    }
  }

  const components = [...found.values()].sort((a, b) => a.packagePath.localeCompare(b.packagePath) || a.type.localeCompare(b.type));
  const knownMarkers = components.length > 0;
  if (!knownMarkers && files.size > 0) {
    components.push({ type: "repository", packagePath: ".", status: "read_only_only", note: "No se reconocieron marcadores compatibles; solo se permite inspección de lectura." });
  }
  return { ok: true, components, scannedFiles: files.size };
}
