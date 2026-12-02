const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_INSTRUCTIONS_BYTES = 256 * 1024;
const GITHUB_API = "https://api.github.com";
const BUILTIN_ORIGINS = new Set(["https://gio09062009-droid.github.io"]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  const isAllowed = allowed.includes(origin) || BUILTIN_ORIGINS.has(origin);
  return isAllowed ? {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
    "access-control-allow-headers": "content-type, authorization",
    "access-control-max-age": "86400",
    "vary": "Origin"
  } : {};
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
  if (manifest.manifest_version !== "1.0") throw new Error("Versión de manifiesto no compatible; se requiere 1.0.");
  if (typeof manifest.id !== "string" || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(manifest.id)) throw new Error("ID inválido.");
  if (typeof manifest.name !== "string" || !manifest.name.trim() || manifest.name.length > 100) throw new Error("Nombre inválido.");
  if (typeof manifest.version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) throw new Error("Versión inválida; usá semver, por ejemplo 1.0.0.");
  if (manifest.description !== undefined && (typeof manifest.description !== "string" || manifest.description.length > 500)) throw new Error("Descripción inválida o demasiado larga.");
  if (!manifest.entrypoint || manifest.entrypoint.type !== "declarative" || typeof manifest.entrypoint.path !== "string") {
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

function decodeBase64Utf8(value) {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function githubJson(path) {
  const response = await fetch(GITHUB_API + path, {
    headers: { "accept": "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "Katia-Extensions-Registry" }
  });
  if (response.status === 404) throw new Error("No se encontró el repositorio, la rama o el archivo solicitado.");
  if (response.status === 403 || response.status === 429) throw new Error("GitHub limitó temporalmente las consultas. Intentá más tarde.");
  if (!response.ok) throw new Error("GitHub respondió con HTTP " + response.status + ".");
  return response.json();
}

async function readGitHubFile(owner, repo, commitSha, filePath, maxBytes) {
  const segments = filePath.split("/");
  if (segments.some(part => !part || part === "." || part === ".." || part.includes("\\"))) throw new Error("Ruta de archivo no permitida.");
  const encodedPath = segments.map(encodeURIComponent).join("/");
  const file = await githubJson("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/contents/" + encodedPath + "?ref=" + encodeURIComponent(commitSha));
  if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") throw new Error(filePath + " no es un archivo de texto normal.");
  if (typeof file.size !== "number" || file.size < 1 || file.size > maxBytes) throw new Error(filePath + " está vacío o supera el límite permitido.");
  const text = decodeBase64Utf8(file.content);
  if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error(filePath + " supera el límite permitido.");
  return text;
}

async function loadSkillSnapshot(repository, branchInput) {
  const { owner, repo } = parseRepository(repository);
  const branch = validateBranch(branchInput);
  const metadata = await githubJson("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo));
  if (metadata.private || metadata.archived || metadata.disabled) throw new Error("El repositorio debe ser público, activo y no archivado.");
  const selectedBranch = branch || metadata.default_branch;
  if (!selectedBranch) throw new Error("No se pudo determinar la rama del repositorio.");
  const refPath = selectedBranch.split("/").map(encodeURIComponent).join("/");
  const ref = await githubJson("/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/git/ref/heads/" + refPath);
  const commitSha = ref.object && ref.object.sha;
  if (typeof commitSha !== "string" || !/^[a-f0-9]{40}$/i.test(commitSha)) throw new Error("GitHub no devolvió un commit válido.");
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

export const _test = { parseRepository, validateBranch, validateManifest, safeEqual, readGitHubFile };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    let response;
    if (url.pathname === "/health" && request.method === "GET") {
      response = json({ ok: true, service: "katia-extensions-skills-api", version: "0.1.0" });
    } else if (url.pathname === "/api/skills/submit" && request.method === "POST") {
      response = await submitSkill(request, env);
    } else if (url.pathname === "/api/skills/catalog" && request.method === "GET") {
      response = await publicCatalog(env);
    } else if (url.pathname === "/api/admin/submissions" && request.method === "GET") {
      response = await adminList(request, env);
    } else {
      const match = /^\/api\/admin\/submissions\/([0-9a-f-]{36})$/.exec(url.pathname);
      response = match && request.method === "PATCH"
        ? await adminReview(request, env, match[1])
        : json({ ok: false, error: "Ruta no encontrada." }, 404);
    }
    return withCors(response, cors);
  }
};
