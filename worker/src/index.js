import { validatePluginExecution, getBuiltinAdapter } from "./plugin-engine.js";
import { beginGoogleCalendarOAuth, completeGoogleCalendarOAuth } from "./google-calendar.js";

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_INSTRUCTIONS_BYTES = 256 * 1024;
const BUILTIN_ORIGINS = new Set(["https://gio09062009-droid.github.io"]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const pathname = new URL(request.url).pathname;
  const headers = {
    "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
  // Public catalog, submission, and device-proof APIs carry no browser cookies
  // or provider credentials. Wildcard CORS keeps GitHub Pages sub-apps and
  // embedded clients interoperable; device actions still require ECDSA proof.
  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/admin/")) {
    return { ...headers, "access-control-allow-origin": "*" };
  }
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  const isAllowed = allowed.includes(origin) || BUILTIN_ORIGINS.has(origin);
  return isAllowed ? { ...headers, "access-control-allow-origin": origin } : {};
}

function withCors(response, headers) {
  const next = new Headers(response.headers);
  for (const [key, value] of Object.entries(headers)) next.set(key, value);
  return new Response(response.body, { status: response.status, headers: next });
}

function parseRepository(value) {
  if (typeof value !== "string" || value.length > 140) throw new Error("Usá el formato owner/repo.");
  const match = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/.exec(value.trim());
  if (!match || match[2].startsWith(".") || match[2].endsWith(".git")) throw new Error("El repositorio no tiene un formato válido.");
  return { owner: match[1], repo: match[2] };
}

function validateBranch(value) {
  const branch = value || "";
  if (branch === "") return "";
  if (typeof branch !== "string" || branch.length > 200 || branch.startsWith("/") || branch.endsWith("/") ||
      branch.includes("..") || branch.includes("@{") || /[\u0000-\u0020~^:?*\\]/.test(branch) ||
      branch.includes("[") || branch.includes("]") || branch.split("/").some(part => !part || part.startsWith(".") || part.endsWith(".") || part.endsWith(".lock"))) {
    throw new Error("La rama indicada no es válida.");
  }
  return branch;
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) throw new Error("El manifiesto debe ser un objeto JSON.");
  const allowedKeys = new Set(["manifest_version", "id", "name", "version", "description", "publisher", "categories", "capabilities", "permissions", "entrypoint", "license"]);
  for (const key of Object.keys(manifest)) if (!allowedKeys.has(key)) throw new Error("Campo no permitido en el manifiesto de Skill: " + key);
  if (manifest.publisher !== undefined) {
    if (!manifest.publisher || typeof manifest.publisher !== "object" || Array.isArray(manifest.publisher)) throw new Error("El publisher de la Skill no es válido.");
    for (const key of Object.keys(manifest.publisher)) if (!["name", "repository"].includes(key)) throw new Error("Campo no permitido en publisher.");
    if (manifest.publisher.name !== undefined && (typeof manifest.publisher.name !== "string" || !manifest.publisher.name.trim() || manifest.publisher.name.length > 100)) throw new Error("Nombre de publisher inválido.");
    if (manifest.publisher.repository !== undefined) parseRepository(manifest.publisher.repository);
  }
  if (manifest.license !== undefined && (typeof manifest.license !== "string" || manifest.license.length > 50)) throw new Error("Licencia inválida.");
  if (manifest.manifest_version !== "1.0") throw new Error("Versión de manifiesto no compatible; se requiere 1.0.");
  if (typeof manifest.id !== "string" || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(manifest.id)) throw new Error("ID inválido.");
  if (typeof manifest.name !== "string" || !manifest.name.trim() || manifest.name.length > 100) throw new Error("Nombre inválido.");
  if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) throw new Error("Versión inválida; usá semver, por ejemplo 1.0.0.");
  if (manifest.description !== undefined && (typeof manifest.description !== "string" || manifest.description.length > 500)) throw new Error("Descripción inválida o demasiado larga.");
  if (!manifest.entrypoint || typeof manifest.entrypoint !== "object" || Array.isArray(manifest.entrypoint)) {
    throw new Error("Solo se admiten puntos de entrada declarativos.");
  }
  for (const key of Object.keys(manifest.entrypoint)) if (!["type", "path"].includes(key)) throw new Error("Campo no permitido en el punto de entrada de Skill.");
  if (manifest.entrypoint.type !== "declarative" || typeof manifest.entrypoint.path !== "string") {
    throw new Error("Solo se admiten puntos de entrada declarativos.");
  }
  const path = manifest.entrypoint.path;
  if (path.length > 180 || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === ".." || part.includes("\\")) ||
      !/\.(md|txt)$/i.test(path)) throw new Error("El punto de entrada debe ser una ruta interna a un archivo .md o .txt.");
  for (const field of ["permissions", "categories", "capabilities"]) {
    if (manifest[field] !== undefined && (!Array.isArray(manifest[field]) || manifest[field].length > 40 ||
      manifest[field].some(item => typeof item !== "string" || item.length > 80))) {
      throw new Error("El campo " + field + " debe ser una lista válida de texto.");
    }
  }
  if (manifest.permissions === undefined) manifest.permissions = [];
  if (manifest.categories === undefined) manifest.categories = [];
  if (manifest.capabilities === undefined) manifest.capabilities = [];
  return manifest;
}

async function readResponseText(response, maxBytes, label) {
  const length = Number(response.headers.get("content-length") || 0);
  if (length > maxBytes) throw new Error(label + " supera el límite permitido.");
  const reader = response.body && response.body.getReader();
  if (!reader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error(label + " supera el límite permitido.");
    return text;
  }
  const chunks = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error(label + " supera el límite permitido.");
    }
    chunks.push(part.value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(merged);
}

async function githubText(url, maxBytes, label) {
  const response = await fetch(url, {
    headers: { "accept": "application/atom+xml,text/html,text/plain", "user-agent": "Katia-Extensions-Registry" }
  });
  if (response.status === 404) throw new Error(label + " no encontrado en GitHub.");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub limitó temporalmente la consulta pública. Intentá más tarde.");
  if (!response.ok) throw new Error("GitHub respondió con HTTP " + response.status + " al consultar " + label + ".");
  return readResponseText(response, maxBytes, label);
}

async function githubRepositoryMetadata(owner, repo) {
  const html = await githubText("https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo), 2 * 1024 * 1024, "Repositorio");
  const lower = html.toLowerCase();
  if (lower.includes("this repository was archived by the owner") || lower.includes("data-archived=\"true\"")) {
    throw new Error("El repositorio está archivado y no se puede enviar.");
  }
  const patterns = [
    /name=["']octolytics-dimension-repository_default_branch["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*name=["']octolytics-dimension-repository_default_branch["']/i,
    /"defaultBranch"\s*:\s*"([^"]+)"/i
  ];
  let defaultBranch = "";
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match) { defaultBranch = match[1]; break; }
  }
  return { default_branch: defaultBranch };
}

async function resolveGitHubCommit(owner, repo, branch) {
  const encodedBranch = branch.split("/").map(encodeURIComponent).join("/");
  const feedUrl = "https://github.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/commits/" + encodedBranch + ".atom";
  const feed = await githubText(feedUrl, 512 * 1024, "Rama");
  const match = /Grit::Commit\/([a-f0-9]{40})/i.exec(feed);
  if (!match) throw new Error("No se pudo resolver la rama a un commit SHA válido.");
  return match[1];
}

async function readGitHubFile(owner, repo, commitSha, filePath, maxBytes) {
  const segments = filePath.split("/");
  if (segments.some(part => !part || part === "." || part === ".." || part.includes("\\"))) throw new Error("Ruta de archivo no permitida.");
  const encodedPath = segments.map(encodeURIComponent).join("/");
  const url = "https://raw.githubusercontent.com/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/" + commitSha + "/" + encodedPath;
  const response = await fetch(url, { headers: { "accept": "text/plain", "user-agent": "Katia-Extensions-Registry" } });
  if (response.status === 404) throw new Error(filePath + " no existe en el commit indicado o el repositorio no es público.");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub limitó temporalmente la descarga de archivos. Intentá más tarde.");
  if (!response.ok) throw new Error("No se pudo leer " + filePath + " desde GitHub (HTTP " + response.status + ").");
  const text = await readResponseText(response, maxBytes, filePath);
  if (!text.trim()) throw new Error(filePath + " está vacío.");
  return text;
}

async function loadSkillSnapshot(repository, branchInput) {
  const { owner, repo } = parseRepository(repository);
  const branch = validateBranch(branchInput);
  const metadata = await githubRepositoryMetadata(owner, repo);
  const selectedBranch = branch || validateBranch(metadata.default_branch);
  if (!selectedBranch) throw new Error("No se pudo determinar la rama predeterminada. Especificá una rama.");
  const commitSha = await resolveGitHubCommit(owner, repo, selectedBranch);
  const manifestText = await readGitHubFile(owner, repo, commitSha, "katia.skill.json", MAX_MANIFEST_BYTES);
  let manifest;
  try { manifest = JSON.parse(manifestText); } catch { throw new Error("katia.skill.json no contiene JSON válido."); }
  manifest = validateManifest(manifest);
  const instructions = await readGitHubFile(owner, repo, commitSha, manifest.entrypoint.path, MAX_INSTRUCTIONS_BYTES);
  if (!instructions.trim()) throw new Error("El archivo de instrucciones está vacío.");
  return {
    owner, repo, repository: owner + "/" + repo, branch: selectedBranch, commitSha,
    manifest, manifestText, instructions
  };
}

async function readJsonLimited(request, maxBytes) {
  const reader = request.body && request.body.getReader();
  if (!reader) throw new Error("La solicitud no contiene un cuerpo válido.");
  const chunks = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("La solicitud es demasiado grande.");
    }
    chunks.push(part.value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(merged));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function isAdmin(request, env) {
  const secret = env.ADMIN_TOKEN;
  if (typeof secret !== "string" || secret.length < 32) return false;
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return false;
  return safeEqual(authorization.slice(7), secret);
}

async function submitSkill(request, env) {
  if (!env.DB || !env.SUBMISSION_LIMITER) return json({ ok: false, error: "Falta configurar D1 o el limitador de envíos." }, 503);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const limit = await env.SUBMISSION_LIMITER.limit({ key: ip });
  if (!limit.success) return json({ ok: false, error: "Demasiados envíos. Intentá más tarde." }, 429);
  let body;
  try { body = await readJsonLimited(request, 4096); }
  catch (error) { return json({ ok: false, error: error.message === "La solicitud es demasiado grande." ? error.message : "JSON inválido." }, error.message === "La solicitud es demasiado grande." ? 413 : 400); }
  if (!body || typeof body.repository !== "string") return json({ ok: false, error: "Falta repository." }, 400);
  try {
    const snapshot = await loadSkillSnapshot(body.repository, body.branch || "");
    const id = crypto.randomUUID();
    const result = await env.DB.prepare(
      "INSERT INTO skill_submissions (id, skill_id, skill_name, skill_version, repository, branch, commit_sha, manifest_json, instructions_text, status, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', datetime('now'))"
    ).bind(
      id, snapshot.manifest.id, snapshot.manifest.name, snapshot.manifest.version,
      snapshot.repository, snapshot.branch, snapshot.commitSha,
      JSON.stringify(snapshot.manifest), snapshot.instructions
    ).run();
    if (!result.success) throw new Error("No se pudo registrar el envío.");
    return json({ ok: true, submission: { id, skill_id: snapshot.manifest.id, name: snapshot.manifest.name, version: snapshot.manifest.version, repository: snapshot.repository, commit_sha: snapshot.commitSha, status: "pending_review" } }, 201);
  } catch (error) {
    const message = String(error && error.message || "Error desconocido");
    if (message.includes("UNIQUE constraint failed")) return json({ ok: false, error: "Esta versión de esta Skill ya fue enviada desde ese commit." }, 409);
    return json({ ok: false, error: message }, 422);
  }
}

async function publicCatalog(env) {
  if (!env.DB) return json({ ok: false, error: "La base de datos no está configurada." }, 503);
  const result = await env.DB.prepare(
    "SELECT skill_id, skill_name, skill_version, repository, commit_sha, manifest_json, reviewed_at AS approved_at FROM skill_submissions WHERE status = 'approved' ORDER BY reviewed_at DESC LIMIT 100"
  ).all();
  return json({ ok: true, count: result.results.length, skills: result.results.map(row => ({
    id: row.skill_id, name: row.skill_name, version: row.skill_version,
    repository: row.repository, commit_sha: row.commit_sha,
    manifest: JSON.parse(row.manifest_json), approved_at: row.approved_at
  })) }, 200, { "cache-control": "public, max-age=60" });
}

async function adminList(request, env) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "No autorizado." }, 401);
  if (!env.DB) return json({ ok: false, error: "La base de datos no está configurada." }, 503);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "pending_review";
  if (!["pending_review", "approved", "rejected"].includes(status)) return json({ ok: false, error: "Estado no válido." }, 400);
  const rows = await env.DB.prepare(
    "SELECT id, skill_id, skill_name, skill_version, repository, branch, commit_sha, manifest_json, instructions_text, status, submitted_at, reviewed_at, reviewer_note FROM skill_submissions WHERE status = ? ORDER BY submitted_at ASC LIMIT 50"
  ).bind(status).all();
  return json({ ok: true, submissions: rows.results });
}

async function adminReview(request, env, id) {
  if (!isAdmin(request, env)) return json({ ok: false, error: "No autorizado." }, 401);
  if (!env.DB) return json({ ok: false, error: "La base de datos no está configurada." }, 503);
  let body;
  try { body = await readJsonLimited(request, 2048); } catch { return json({ ok: false, error: "JSON inválido." }, 400); }
  if (!body || !["approved", "rejected"].includes(body.decision)) return json({ ok: false, error: "La decisión debe ser approved o rejected." }, 400);
  const note = typeof body.note === "string" ? body.note.slice(0, 1000) : "";
  const result = await env.DB.prepare(
    "UPDATE skill_submissions SET status = ?, reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ? AND status = 'pending_review'"
  ).bind(body.decision, note, id).run();
  if (!result.meta || result.meta.changes !== 1) return json({ ok: false, error: "Envío inexistente o ya revisado." }, 404);
  return json({ ok: true, id, status: body.decision });
}



const PLUGIN_KEYS = new Set(["manifest_version","id","name","version","description","provider","auth","permissions","categories","capabilities","actions","entrypoint"]);
const CANONICAL_PLUGIN_KEYS = ["apiVersion","id","version","name","description","permissions","actions"];
function validateCanonicalPluginManifest(m) {
  for (const key of Object.keys(m)) if (!CANONICAL_PLUGIN_KEYS.includes(key)) throw new Error("Campo no permitido en el manifiesto katia.plugin/v1: " + key);
  if (m.apiVersion !== "katia.plugin/v1") throw new Error("Versión de API de Plugin no compatible.");
  if (typeof m.id !== "string" || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(m.id)) throw new Error("ID de Plugin inválido.");
  if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 100) throw new Error("Nombre de Plugin inválido.");
  if (typeof m.version !== "string" || !/^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-[0-9A-Za-z.-]+)?$/.test(m.version)) throw new Error("Versión de Plugin inválida.");
  if (typeof m.description !== "string" || !m.description.trim() || m.description.length > 500) throw new Error("Descripción de Plugin inválida.");
  if (!Array.isArray(m.permissions) || m.permissions.length > 100 || new Set(m.permissions).size !== m.permissions.length ||
      m.permissions.some(permission => typeof permission !== "string" || permission.length > 128 || !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(permission))) {
    throw new Error("Lista de permisos del Plugin inválida.");
  }
  if (!Array.isArray(m.actions) || m.actions.length < 1 || m.actions.length > 50) throw new Error("El Plugin debe declarar entre 1 y 50 acciones.");
  const ids = new Set();
  for (const action of m.actions) {
    if (!action || typeof action !== "object" || Array.isArray(action)) throw new Error("Cada acción debe ser un objeto.");
    for (const key of Object.keys(action)) if (!["id","name","description","requiredPermissions"].includes(key)) throw new Error("Campo de acción no permitido: " + key);
    if (typeof action.id !== "string" || !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(action.id) || ids.has(action.id)) throw new Error("ID de acción inválido o repetido.");
    ids.add(action.id);
    if (typeof action.name !== "string" || !action.name.trim() || action.name.length > 100) throw new Error("Nombre de acción inválido.");
    if (typeof action.description !== "string" || !action.description.trim() || action.description.length > 500) throw new Error("Descripción de acción inválida.");
    if (!Array.isArray(action.requiredPermissions) || action.requiredPermissions.length > 100 ||
        new Set(action.requiredPermissions).size !== action.requiredPermissions.length ||
        action.requiredPermissions.some(permission => typeof permission !== "string" || permission.length > 128 ||
          !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(permission) || !m.permissions.includes(permission))) {
      throw new Error("Permisos requeridos por la acción inválidos o no declarados.");
    }
    // The legacy GitHub importer is declarative and read-only by default.
    // Provider-specific adapters are selected server-side, never from the manifest.
    action.method = "GET";
    action.path = "/v1/actions/" + action.id.replace(/\\./g, "-");
    action.risk = "read";
  }
  m.provider = { name: "Publicador de GitHub" };
  m.auth = { type: "none" };
  m.categories = [];
  m.capabilities = [];
  m.entrypoint = { type: "declarative", path: "instructions.md" };
  return m;
}
function validatePluginManifest(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) throw new Error("El manifiesto del Plugin debe ser un objeto JSON.");
  if (m.apiVersion === "katia.plugin/v1") return validateCanonicalPluginManifest(m);
  for (const k of Object.keys(m)) if (!PLUGIN_KEYS.has(k)) throw new Error("Campo no permitido en el manifiesto del Plugin: " + k);
  if (m.manifest_version !== "1.0") throw new Error("Versión de manifiesto de Plugin no compatible.");
  if (typeof m.id !== "string" || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(m.id)) throw new Error("ID de Plugin inválido.");
  if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 100) throw new Error("Nombre de Plugin inválido.");
  if (typeof m.version !== "string" || !/^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?$/.test(m.version)) throw new Error("Versión de Plugin inválida.");
  if (typeof m.description !== "string" || !m.description.trim() || m.description.length > 500) throw new Error("Descripción de Plugin inválida.");
  if (!m.provider || typeof m.provider !== "object" || Array.isArray(m.provider)) throw new Error("Falta el proveedor del Plugin.");
  for (const k of Object.keys(m.provider)) if (!["name","website"].includes(k)) throw new Error("Campo de proveedor no permitido.");
  if (typeof m.provider.name !== "string" || !m.provider.name.trim() || m.provider.name.length > 100) throw new Error("Nombre de proveedor inválido.");
  if (m.provider.website !== undefined) {
    if (typeof m.provider.website !== "string" || m.provider.website.length > 200) throw new Error("El sitio del proveedor debe ser una URL HTTPS válida.");
    let u;
    try { u = new URL(m.provider.website); } catch { throw new Error("El sitio del proveedor debe ser una URL HTTPS válida."); }
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password || u.hostname === "localhost" || u.hostname.endsWith(".local")) throw new Error("El sitio del proveedor debe usar HTTPS y un dominio público, sin credenciales.");
  }
  if (!m.auth || typeof m.auth !== "object" || Array.isArray(m.auth)) throw new Error("Falta declarar la autenticación.");
  for (const k of Object.keys(m.auth)) if (k !== "type") throw new Error("No se permiten credenciales dentro del manifiesto.");
  if (!["none","oauth2","api_key"].includes(m.auth.type)) throw new Error("Tipo de autenticación no permitido.");
  for (const field of ["permissions","categories","capabilities"]) {
    if (m[field] !== undefined && (!Array.isArray(m[field]) || m[field].length > 40 || m[field].some(x => typeof x !== "string" || x.length > 80))) throw new Error("El campo " + field + " debe ser una lista válida.");
    if (m[field] === undefined) m[field] = [];
  }
  if (!Array.isArray(m.actions) || m.actions.length < 1 || m.actions.length > 30) throw new Error("El Plugin debe declarar entre 1 y 30 acciones.");
  const ids = new Set();
  for (const a of m.actions) {
    if (!a || typeof a !== "object" || Array.isArray(a)) throw new Error("Cada acción debe ser un objeto.");
    for (const k of Object.keys(a)) if (!["id","name","description","method","path","risk","permission","requiredPermissions"].includes(k)) throw new Error("Campo de acción no permitido.");
    if (typeof a.id !== "string" || !/^[a-z0-9][a-z0-9-]{1,49}$/.test(a.id) || ids.has(a.id)) throw new Error("ID de acción inválido o repetido.");
    ids.add(a.id);
    if (a.permission !== undefined && a.requiredPermissions !== undefined) throw new Error("Usá permission o requiredPermissions, no ambos.");
    if (a.permission !== undefined && (typeof a.permission !== "string" || !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(a.permission) || !m.permissions.includes(a.permission))) throw new Error("Cada permiso de acción debe estar declarado en permissions.");
    if (a.requiredPermissions !== undefined && (!Array.isArray(a.requiredPermissions) || a.requiredPermissions.length > 100 || new Set(a.requiredPermissions).size !== a.requiredPermissions.length || a.requiredPermissions.some(permission => typeof permission !== "string" || !/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(permission) || !m.permissions.includes(permission))) throw new Error("Todos los permisos requeridos por la acción deben ser únicos y estar declarados en permissions.");
    if (typeof a.name !== "string" || !a.name.trim() || a.name.length > 80) throw new Error("Nombre de acción inválido.");
    if (typeof a.description !== "string" || !a.description.trim() || a.description.length > 300) throw new Error("Descripción de acción inválida.");
    if (!["GET","POST","PUT","PATCH","DELETE"].includes(a.method)) throw new Error("Método HTTP de acción no permitido.");
    if (typeof a.path !== "string" || a.path.length > 160 || !a.path.startsWith("/") || a.path.startsWith("//") || !/^\\/[A-Za-z0-9._~/-]*$/.test(a.path) || a.path.split("/").some(p => p === "." || p === "..")) throw new Error("La ruta de acción debe ser relativa y segura.");
    if (!["read","write"].includes(a.risk) || (a.method === "GET" && a.risk !== "read") || (a.method !== "GET" && a.risk !== "write")) throw new Error("El nivel de riesgo no coincide con el método HTTP.");
  }
  if (!m.entrypoint || typeof m.entrypoint !== "object" || Array.isArray(m.entrypoint)) throw new Error("El Plugin debe tener instrucciones declarativas.");
  for (const k of Object.keys(m.entrypoint)) if (!["type", "path"].includes(k)) throw new Error("Campo no permitido en el punto de entrada del Plugin.");
  if (m.entrypoint.type !== "declarative" || typeof m.entrypoint.path !== "string") throw new Error("El Plugin debe tener instrucciones declarativas.");
  const p = m.entrypoint.path;
  if (p.length > 180 || p.startsWith("/") || p.split("/").some(x => !x || x === "." || x === ".." || x.includes("\\\\")) || !/\\.(md|txt)$/i.test(p)) throw new Error("Las instrucciones deben ser un archivo interno .md o .txt.");
  return m;
}
async function loadPluginSnapshot(repository, branchInput) {
  const { owner, repo } = parseRepository(repository);
  const branch = validateBranch(branchInput);
  const meta = await githubRepositoryMetadata(owner, repo);
  const selected = branch || validateBranch(meta.default_branch);
  if (!selected) throw new Error("No se pudo determinar la rama predeterminada. Especificá una rama.");
  const sha = await resolveGitHubCommit(owner, repo, selected);
  const raw = await readGitHubFile(owner, repo, sha, "katia.plugin.json", MAX_MANIFEST_BYTES);
  let manifest;
  try { manifest = JSON.parse(raw); } catch { throw new Error("katia.plugin.json no contiene JSON válido."); }
  manifest = validatePluginManifest(manifest);
  const instructions = await readGitHubFile(owner, repo, sha, manifest.entrypoint.path, MAX_INSTRUCTIONS_BYTES);
  if (!instructions.trim()) throw new Error("Las instrucciones del Plugin están vacías.");
  return { owner, repo, repository: owner + "/" + repo, branch: selected, commitSha: sha, manifest, instructions };
}
async function submitPlugin(request, env) {
  if (!env.DB || !env.PLUGIN_SUBMISSION_LIMITER) return json({ ok: false, error: "Falta configurar D1 o el limitador de Plugins." }, 503);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const limit = await env.PLUGIN_SUBMISSION_LIMITER.limit({ key: ip });
  if (!limit.success) return json({ ok: false, error: "Demasiados envíos de Plugins. Intentá más tarde." }, 429);
  let body;
  try { body = await readJsonLimited(request, 4096); }
  catch (e) { return json({ ok: false, error: e.message === "La solicitud es demasiado grande." ? e.message : "JSON inválido." }, e.message === "La solicitud es demasiado grande." ? 413 : 400); }
  if (!body || typeof body.repository !== "string") return json({ ok: false, error: "Falta repository." }, 400);
  try {
    const s = await loadPluginSnapshot(body.repository, body.branch || "");
    const id = crypto.randomUUID();
    const result = await env.DB.prepare("INSERT INTO plugin_submissions (id, plugin_id, plugin_name, plugin_version, repository, branch, commit_sha, manifest_json, instructions_text, status, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', datetime('now'))")
      .bind(id, s.manifest.id, s.manifest.name, s.manifest.version, s.repository, s.branch, s.commitSha, JSON.stringify(s.manifest), s.instructions).run();
    if (!result.success) throw new Error("No se pudo registrar el Plugin.");
    return json({ ok: true, submission: { id, plugin_id: s.manifest.id, name: s.manifest.name, version: s.manifest.version, repository: s.repository, commit_sha: s.commitSha, status: "pending_review" } }, 201);
  } catch (e) {
    const msg = String(e && e.message || "Error desconocido");
    if (msg.includes("UNIQUE constraint failed")) return json({ ok: false, error: "Esta versión del Plugin ya fue enviada desde ese commit." }, 409);
    return json({ ok: false, error: msg }, 422);
  }
}
async function publicPluginCatalog(env) {
  if (!env.DB) return json({ ok: false, error: "La base de datos no está configurada." }, 503);
  const result = await env.DB.prepare("SELECT plugin_id, plugin_name, plugin_version, repository, commit_sha, manifest_json, reviewed_at AS approved_at FROM plugin_submissions WHERE status = 'approved' ORDER BY reviewed_at DESC LIMIT 100").all();
  return json({ ok: true, count: result.results.length, plugins: result.results.map(r => ({ id:r.plugin_id, name:r.plugin_name, version:r.plugin_version, repository:r.repository, commit_sha:r.commit_sha, manifest:JSON.parse(r.manifest_json), approved_at:r.approved_at })) }, 200, { "cache-control": "public, max-age=60" });
}
async function adminPluginList(request, env) {
  if (!isAdmin(request, env)) return json({ ok:false, error:"No autorizado." }, 401);
  if (!env.DB) return json({ ok:false, error:"La base de datos no está configurada." }, 503);
  const status = new URL(request.url).searchParams.get("status") || "pending_review";
  if (!["pending_review","approved","rejected"].includes(status)) return json({ ok:false, error:"Estado no válido." }, 400);
  const rows = await env.DB.prepare("SELECT id, plugin_id, plugin_name, plugin_version, repository, branch, commit_sha, manifest_json, instructions_text, status, submitted_at, reviewed_at, reviewer_note FROM plugin_submissions WHERE status = ? ORDER BY submitted_at ASC LIMIT 50").bind(status).all();
  return json({ ok:true, submissions:rows.results });
}
async function adminPluginReview(request, env, id) {
  if (!isAdmin(request, env)) return json({ ok:false, error:"No autorizado." }, 401);
  if (!env.DB) return json({ ok:false, error:"La base de datos no está configurada." }, 503);
  let body;
  try { body = await readJsonLimited(request, 2048); } catch { return json({ ok:false, error:"JSON inválido." }, 400); }
  if (!body || !["approved","rejected"].includes(body.decision)) return json({ ok:false, error:"La decisión debe ser approved o rejected." }, 400);
  const note = typeof body.note === "string" ? body.note.slice(0,1000) : "";
  const result = await env.DB.prepare("UPDATE plugin_submissions SET status = ?, reviewer_note = ?, reviewed_at = datetime('now') WHERE id = ? AND status = 'pending_review'").bind(body.decision,note,id).run();
  if (!result.meta || result.meta.changes !== 1) return json({ ok:false, error:"Envío inexistente o ya revisado." }, 404);
  return json({ ok:true, id, status:body.decision });
}


function pluginB64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
function pluginB64UrlDecode(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{40,2048}$/.test(value)) throw new Error("Prueba de dispositivo inválida.");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}
function pluginCanonicalize(value) {
  if (Array.isArray(value)) return value.map(pluginCanonicalize);
  if (value && typeof value === "object") {
    const result = {};
    for (const key of Object.keys(value).sort()) result[key] = pluginCanonicalize(value[key]);
    return result;
  }
  return value;
}
async function pluginContextHash(path, payload) {
  const canonical = JSON.stringify({ method: "POST", path, payload: pluginCanonicalize(payload) });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
async function pluginIdentityChallenge(request, env) {
  if (!env.DB || !env.PLUGIN_SUBMISSION_LIMITER) return json({ ok:false, error:"El registro de Plugins no está disponible." },503);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const limit=await env.PLUGIN_SUBMISSION_LIMITER.limit({key:"plugin-identity:"+ip});
  if(!limit.success)return json({ok:false,error:"Demasiadas solicitudes. Intentá más tarde."},429);
  let body;
  try{body=await readJsonLimited(request,4096);}catch{return json({ok:false,error:"JSON inválido."},400);}
  const allowed=["/api/plugins/installed","/api/plugins/install","/api/plugins/status","/api/plugins/uninstall","/api/plugins/execute","/api/plugins/google-calendar/connect"];
  if(!body||typeof body.publicKeySpki!=="string"||body.publicKeySpki.length>1024||
     !allowed.includes(body.targetPath)||!body.payload||typeof body.payload!=="object"||Array.isArray(body.payload)) {
    return json({ok:false,error:"La identidad o acción solicitada no es válida."},400);
  }
  try {
    const spki=pluginB64UrlDecode(body.publicKeySpki);
    await crypto.subtle.importKey("spki",spki,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const contextHash=await pluginContextHash(body.targetPath,body.payload);
    const challengeId=crypto.randomUUID();
    const expiresAt=Math.floor(Date.now()/1000)+120;
    const message=JSON.stringify({iss:"katia-extensions",aud:"katia-plugins",challengeId,contextHash,expiresAt});
    await env.DB.prepare("DELETE FROM plugin_device_challenges WHERE expires_at < ? OR used_at IS NOT NULL").bind(Math.floor(Date.now()/1000)-300).run();
    await env.DB.prepare("INSERT INTO plugin_device_challenges (challenge_id,public_key_spki,context_hash,message,expires_at) VALUES (?,?,?,?,?)")
      .bind(challengeId,body.publicKeySpki,contextHash,message,expiresAt).run();
    return json({ok:true,challengeId,message,expiresAt});
  } catch {
    return json({ok:false,error:"No se pudo crear la prueba segura del dispositivo."},400);
  }
}
async function verifyPluginDevice(env, path, payload) {
  const proof=payload?.deviceProof;
  if(!proof||typeof proof!=="object"||typeof proof.challengeId!=="string"||
     typeof proof.publicKeySpki!=="string"||typeof proof.signature!=="string") {
    return {error:"Falta una prueba válida del dispositivo.",status:401};
  }
  try {
    const actionPayload={...payload};
    delete actionPayload.deviceProof;
    const contextHash=await pluginContextHash(path,actionPayload);
    const row=await env.DB.prepare("SELECT challenge_id,public_key_spki,context_hash,message,expires_at,used_at FROM plugin_device_challenges WHERE challenge_id=?")
      .bind(proof.challengeId).first();
    const now=Math.floor(Date.now()/1000);
    if(!row||row.used_at!==null||row.expires_at<now||row.public_key_spki!==proof.publicKeySpki||row.context_hash!==contextHash) {
      return {error:"La autorización del dispositivo venció o no coincide con esta acción.",status:401};
    }
    const key=await crypto.subtle.importKey("spki",pluginB64UrlDecode(proof.publicKeySpki),{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    const valid=await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,pluginB64UrlDecode(proof.signature),new TextEncoder().encode(row.message));
    if(!valid)return {error:"La firma del dispositivo no es válida.",status:401};
    const consumed=await env.DB.prepare("UPDATE plugin_device_challenges SET used_at=? WHERE challenge_id=? AND used_at IS NULL AND expires_at>=?")
      .bind(now,proof.challengeId,now).run();
    if(!consumed.meta||consumed.meta.changes!==1)return {error:"La autorización ya fue utilizada.",status:401};
    const digest=await crypto.subtle.digest("SHA-256",pluginB64UrlDecode(proof.publicKeySpki));
    return {deviceId:"device:"+pluginB64UrlEncode(new Uint8Array(digest))};
  } catch {
    return {error:"No se pudo verificar la identidad del dispositivo.",status:401};
  }
}
async function beginGoogleCalendarConnect(request, env) {
  if (!env.DB || !env.PLUGIN_SUBMISSION_LIMITER) return json({ ok:false, error:"El servicio de conexión no está disponible." },503);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const limit=await env.PLUGIN_SUBMISSION_LIMITER.limit({key:"google-calendar-connect:"+ip});
  if(!limit.success)return json({ok:false,error:"Demasiadas solicitudes. Intentá más tarde."},429);
  let body;
  try{body=await readJsonLimited(request,8192);}catch{return json({ok:false,error:"JSON inválido."},400);}
  const auth=await verifyPluginDevice(env,"/api/plugins/google-calendar/connect",body);
  if(auth.error)return json({ok:false,error:auth.error},auth.status);
  const installed=await env.DB.prepare(
    "SELECT i.granted_permissions_json,i.status FROM plugin_installs i JOIN plugin_submissions s ON s.plugin_id=i.plugin_id AND s.plugin_version=i.plugin_version AND s.commit_sha=i.commit_sha AND s.status='approved' WHERE i.device_id=? AND i.plugin_id='google-calendar-reader' LIMIT 1"
  ).bind(auth.deviceId).first();
  if(!installed || installed.status!=="enabled")return json({ok:false,error:"Instalá y activá primero el Plugin Google Calendar Reader."},403);
  let granted;
  try{granted=JSON.parse(installed.granted_permissions_json);}catch{return json({ok:false,error:"No se pudieron validar los permisos."},500);}
  if(!Array.isArray(granted)||!granted.includes("calendar.read"))return json({ok:false,error:"No se concedió el permiso calendar.read."},403);
  try {
    const authorizationUrl=await beginGoogleCalendarOAuth(env,auth.deviceId);
    return json({ok:true,authorizationUrl,expiresIn:600});
  } catch(error) {
    return json({ok:false,error:error.message||"No se pudo iniciar la conexión."},503);
  }
}

async function handlePluginInstallRoute(request,env,path) {
  if(!env.DB||!env.PLUGIN_SUBMISSION_LIMITER)return json({ok:false,error:"El servicio de instalación no está configurado."},503);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const limit=await env.PLUGIN_SUBMISSION_LIMITER.limit({key:"plugin-install:"+ip});
  if(!limit.success)return json({ok:false,error:"Demasiadas solicitudes. Intentá más tarde."},429);
  let body;
  try{body=await readJsonLimited(request,8192);}catch(e){return json({ok:false,error:e.message==="La solicitud es demasiado grande."?e.message:"JSON inválido."},e.message==="La solicitud es demasiado grande."?413:400);}
  if(!body||typeof body!=="object"||Array.isArray(body))return json({ok:false,error:"Solicitud inválida."},400);
  const auth=await verifyPluginDevice(env,path,body);
  if(auth.error)return json({ok:false,error:auth.error},auth.status);
  if(path==="/api/plugins/installed"){
    const rows=await env.DB.prepare(
      "SELECT i.plugin_id,i.plugin_version,i.repository,i.commit_sha,i.granted_permissions_json,i.status,i.installed_at,i.updated_at,s.manifest_json FROM plugin_installs i JOIN plugin_submissions s ON s.plugin_id=i.plugin_id AND s.plugin_version=i.plugin_version AND s.commit_sha=i.commit_sha AND s.status='approved' WHERE i.device_id=? ORDER BY i.installed_at DESC"
    ).bind(auth.deviceId).all();
    return json({ok:true,plugins:rows.results.map(r=>({pluginId:r.plugin_id,version:r.plugin_version,repository:r.repository,commitSha:r.commit_sha,grantedPermissions:JSON.parse(r.granted_permissions_json),status:r.status,installedAt:r.installed_at,updatedAt:r.updated_at,manifest:JSON.parse(r.manifest_json)}))});
  }
  if(path==="/api/plugins/install"){
    if(body.approved!==true||typeof body.pluginId!=="string"||typeof body.version!=="string"||!Array.isArray(body.grantedPermissions))return json({ok:false,error:"La instalación requiere aprobación y permisos explícitos."},400);
    const row=await env.DB.prepare("SELECT repository,commit_sha,manifest_json FROM plugin_submissions WHERE plugin_id=? AND plugin_version=? AND status='approved' ORDER BY reviewed_at DESC LIMIT 1")
      .bind(body.pluginId,body.version).first();
    if(!row)return json({ok:false,error:"El Plugin no está publicado o ya no está aprobado."},404);
    const manifest=JSON.parse(row.manifest_json);
    const requested=Array.isArray(manifest.permissions)?manifest.permissions:[];
    if(body.grantedPermissions.some(p=>typeof p!=="string"||!requested.includes(p)))return json({ok:false,error:"Se intentó conceder un permiso no solicitado por el Plugin."},400);
    const result=await env.DB.prepare(
      "INSERT INTO plugin_installs (device_id,plugin_id,plugin_version,repository,commit_sha,granted_permissions_json,status) VALUES (?,?,?,?,?,?,'disabled') ON CONFLICT(device_id,plugin_id) DO UPDATE SET plugin_version=excluded.plugin_version,repository=excluded.repository,commit_sha=excluded.commit_sha,granted_permissions_json=excluded.granted_permissions_json,status='disabled',updated_at=datetime('now')"
    ).bind(auth.deviceId,body.pluginId,body.version,row.repository,row.commit_sha,JSON.stringify(body.grantedPermissions)).run();
    if(!result.success)return json({ok:false,error:"No se pudo guardar la instalación."},500);
    return json({ok:true,pluginId:body.pluginId,version:body.version,status:"disabled",message:"Plugin instalado y desactivado hasta que el usuario lo active."},201);
  }
  if(path==="/api/plugins/status"){
    if(typeof body.pluginId!=="string"||!["enabled","disabled"].includes(body.status))return json({ok:false,error:"Estado de Plugin inválido."},400);
    const result=await env.DB.prepare("UPDATE plugin_installs SET status=?,updated_at=datetime('now') WHERE device_id=? AND plugin_id=?")
      .bind(body.status,auth.deviceId,body.pluginId).run();
    if(!result.meta||result.meta.changes!==1)return json({ok:false,error:"El Plugin no está instalado en este dispositivo."},404);
    return json({ok:true,pluginId:body.pluginId,status:body.status});
  }
  if(path==="/api/plugins/uninstall"){
    if(typeof body.pluginId!=="string")return json({ok:false,error:"ID de Plugin inválido."},400);
    const result=await env.DB.prepare("DELETE FROM plugin_installs WHERE device_id=? AND plugin_id=?").bind(auth.deviceId,body.pluginId).run();
    if(!result.meta||result.meta.changes!==1)return json({ok:false,error:"El Plugin no está instalado en este dispositivo."},404);
    return json({ok:true,pluginId:body.pluginId,uninstalled:true});
  }
  return json({ok:false,error:"Ruta de instalación no encontrada."},404);
}


async function executePluginAction(request, env) {
  if (!env.DB || !env.PLUGIN_SUBMISSION_LIMITER) return json({ ok:false, error:"El motor de Plugins no está configurado." },503);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const limit=await env.PLUGIN_SUBMISSION_LIMITER.limit({key:"plugin-execute:"+ip});
  if(!limit.success)return json({ok:false,error:"Demasiadas ejecuciones. Intentá más tarde."},429);
  let body;
  try{body=await readJsonLimited(request,12288);}catch(e){return json({ok:false,error:e.message==="La solicitud es demasiado grande."?e.message:"JSON inválido."},e.message==="La solicitud es demasiado grande."?413:400);}
  const input=validatePluginExecution(body);
  if(input.error)return json({ok:false,error:input.error},400);
  const auth=await verifyPluginDevice(env,"/api/plugins/execute",body);
  if(auth.error)return json({ok:false,error:auth.error},auth.status);
  const row=await env.DB.prepare(
    "SELECT i.granted_permissions_json,i.status,s.manifest_json FROM plugin_installs i JOIN plugin_submissions s ON s.plugin_id=i.plugin_id AND s.plugin_version=i.plugin_version AND s.commit_sha=i.commit_sha AND s.status='approved' WHERE i.device_id=? AND i.plugin_id=? LIMIT 1"
  ).bind(auth.deviceId,input.pluginId).first();
  if(!row)return json({ok:false,error:"El Plugin no está instalado o ya no está aprobado."},404);
  if(row.status!=="enabled")return json({ok:false,error:"El Plugin está desactivado."},403);
  let manifest,granted;
  try{manifest=JSON.parse(row.manifest_json);granted=JSON.parse(row.granted_permissions_json);}catch{return json({ok:false,error:"No se pudo validar la configuración del Plugin."},500);}
  const decision=validatePluginExecution(body,{manifest,grantedPermissions:granted});
  if(decision.error)return json({ok:false,error:decision.error},decision.status||403);
  const adapter=getBuiltinAdapter(input.pluginId);
  if(!adapter)return json({ok:false,error:"Este Plugin todavía no tiene un conector oficial habilitado.",code:"ADAPTER_NOT_CONFIGURED",pluginId:input.pluginId,actionId:input.actionId},501);
  // Provider calls are intentionally delegated only to a reviewed built-in adapter.
  try {
    const result=await adapter.execute({action:decision.action,input:input.input,env,deviceId:auth.deviceId});
    return json({ok:true,pluginId:input.pluginId,actionId:input.actionId,result});
  } catch(error) {
    const code=String(error?.message||"");
    if(code==="GOOGLE_CALENDAR_NOT_CONNECTED")return json({ok:false,error:"Conectá tu cuenta de Google Calendar primero.",code:"AUTH_REQUIRED"},409);
    if(code==="GOOGLE_CALENDAR_RECONNECT_REQUIRED")return json({ok:false,error:"La conexión con Google venció. Volvé a conectar tu cuenta.",code:"RECONNECT_REQUIRED"},409);
    if(code==="GOOGLE_TOKEN_REFRESH_FAILED")return json({ok:false,error:"Google no pudo renovar el acceso temporal.",code:"PROVIDER_TEMPORARY_ERROR"},502);
    if(code==="INVALID_MAX_RESULTS")return json({ok:false,error:"maxResults debe ser un número entre 1 y 20."},400);
    if(code==="OPEN_METEO_INVALID_INPUT")return json({ok:false,error:"Las coordenadas o los días de pronóstico no son válidos."},400);
    if(code==="OPEN_METEO_ACTION_NOT_ALLOWED")return json({ok:false,error:"La acción meteorológica solicitada no está permitida."},403);
    if(code==="OPEN_METEO_RESPONSE_TOO_LARGE")return json({ok:false,error:"El proveedor devolvió una respuesta demasiado grande."},502);
    if(code.startsWith("OPEN_METEO_"))return json({ok:false,error:"Open-Meteo no pudo completar la consulta."},502);
    return json({ok:false,error:"El conector no pudo completar la acción."},502);
  }
}

export const _test = { parseRepository, validateBranch, validateManifest, validatePluginManifest, safeEqual, readGitHubFile, githubRepositoryMetadata, resolveGitHubCommit, loadPluginSnapshot, pluginContextHash, pluginCanonicalize, verifyPluginDevice, pluginB64UrlEncode, validatePluginExecution };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    let response;
    if (url.pathname === "/oauth/google/callback" && request.method === "GET") {
      response = await completeGoogleCalendarOAuth(env, url);
    } else if (url.pathname === "/api/plugins/google-calendar/connect" && request.method === "POST") {
      response = await beginGoogleCalendarConnect(request, env);
    } else if (url.pathname === "/health" && request.method === "GET") {
      response = json({ ok: true, service: "katia-extensions-skills-api", version: "0.4.0" });
    } else if (url.pathname === "/api/skills/submit" && request.method === "POST") {
      response = await submitSkill(request, env);
    } else if (url.pathname === "/api/skills/catalog" && request.method === "GET") {
      response = await publicCatalog(env);
    } else if (url.pathname === "/api/plugins/submit" && request.method === "POST") {
      response = await submitPlugin(request, env);
    } else if (url.pathname === "/api/plugins/catalog" && request.method === "GET") {
      response = await publicPluginCatalog(env);
    } else if (url.pathname === "/api/plugins/identity/challenge" && request.method === "POST") {
      response = await pluginIdentityChallenge(request, env);
    } else if (url.pathname === "/api/plugins/execute" && request.method === "POST") {
      response = await executePluginAction(request, env);
    } else if (["/api/plugins/installed","/api/plugins/install","/api/plugins/status","/api/plugins/uninstall"].includes(url.pathname) && request.method === "POST") {
      response = await handlePluginInstallRoute(request, env, url.pathname);
    } else if (url.pathname === "/api/admin/submissions" && request.method === "GET") {
      response = await adminList(request, env);
    } else if (url.pathname === "/api/admin/plugin-submissions" && request.method === "GET") {
      response = await adminPluginList(request, env);
    } else {
      const pluginMatch = /^\/api\/admin\/plugin-submissions\/([0-9a-f-]{36})$/.exec(url.pathname);
      const skillMatch = /^\/api\/admin\/submissions\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (pluginMatch && request.method === "PATCH") response = await adminPluginReview(request, env, pluginMatch[1]);
      else if (skillMatch && request.method === "PATCH") response = await adminReview(request, env, skillMatch[1]);
      else response = json({ ok: false, error: "Ruta no encontrada." }, 404);
    }
    return withCors(response, cors);
  }
};
