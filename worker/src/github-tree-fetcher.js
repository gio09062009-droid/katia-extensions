const API_ORIGIN = "https://api.github.com";
const MAX_TREE_ENTRIES = 20000;
const MAX_JSON_BYTES = 5 * 1024 * 1024;

function resultError(code, message, status = 400) {
  return { ok: false, error: { code, message, status } };
}

async function readJsonBounded(response, maximumBytes = MAX_JSON_BYTES) {
  if (!response.body) throw new Error("github_response_body_missing");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        throw new Error("github_response_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function isSafeRef(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 200 &&
    !value.startsWith("/") && !value.endsWith("/") && !value.includes("..") &&
    !/[\u0000-\u0020~^:?*\\\[\]]/.test(value);
}

function isSafeTreePath(value) {
  if (typeof value !== "string" || !value || value.length > 1024 || value.startsWith("/") ||
      value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return false;
  return value.split("/").every(part => part && part !== "." && part !== ".." && !part.includes(":"));
}

export async function fetchGitHubRepositoryTree(parsed, options = {}) {
  if (!parsed || parsed.ok !== true ||
      !["repository", "tree", "blob"].includes(parsed.source) ||
      typeof parsed.owner !== "string" || typeof parsed.repository !== "string") {
    return resultError("INVALID_GITHUB_SOURCE", "La fuente de GitHub no es válida.");
  }
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") return resultError("FETCH_UNAVAILABLE", "La lectura de GitHub no está disponible.", 503);

  const maximumEntries = options.maximumEntries ?? MAX_TREE_ENTRIES;
  const maximumBytes = options.maximumBytes ?? MAX_JSON_BYTES;
  if (!Number.isInteger(maximumEntries) || maximumEntries < 1 || maximumEntries > MAX_TREE_ENTRIES ||
      !Number.isInteger(maximumBytes) || maximumBytes < 1024 || maximumBytes > MAX_JSON_BYTES) {
    return resultError("INVALID_LIMITS", "Los límites de inspección no son válidos.");
  }

  const headers = {
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Katia-GitHub-Importer"
  };
  if (typeof options.token === "string" && options.token.length > 0) {
    // Token is supplied only by server configuration; never by repository content.
    headers.Authorization = `Bearer ${options.token}`;
  }
  const signal = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(options.timeoutMs ?? 10000)
    : undefined;

  async function getJson(path) {
    const response = await fetchImpl(`${API_ORIGIN}${path}`, {
      method: "GET",
      headers,
      redirect: "error",
      ...(signal ? { signal } : {})
    });
    if (!response || response.status < 200 || response.status >= 300) {
      const status = Number(response?.status) || 502;
      const code = status === 404 ? "GITHUB_NOT_FOUND" : status === 403 || status === 429 ? "GITHUB_RATE_LIMIT" : "GITHUB_REQUEST_FAILED";
      throw Object.assign(new Error(code), { status, code });
    }
    return readJsonBounded(response, maximumBytes);
  }

  try {
    const base = `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repository)}`;
    const metadata = await getJson(base);
    if (metadata.private !== false) return resultError("PRIVATE_REPOSITORY_UNSUPPORTED", "Por ahora el importador solo inspecciona repositorios públicos.", 403);
    if (metadata.archived === true || metadata.disabled === true) return resultError("REPOSITORY_UNAVAILABLE", "El repositorio está archivado o deshabilitado.", 409);

    const ref = parsed.ref || metadata.default_branch;
    if (!isSafeRef(ref)) return resultError("INVALID_GITHUB_REF", "La rama o referencia no es válida.");
    const commit = await getJson(`${base}/commits/${encodeURIComponent(ref)}`);
    if (typeof commit.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commit.sha) ||
        typeof commit.commit?.tree?.sha !== "string" || !/^[a-f0-9]{40}$/i.test(commit.commit.tree.sha)) {
      return resultError("GITHUB_COMMIT_INVALID", "GitHub no devolvió un commit y árbol válidos.", 502);
    }

    const tree = await getJson(`${base}/git/trees/${commit.commit.tree.sha}?recursive=1`);
    if (tree.truncated === true) return resultError("GITHUB_TREE_TRUNCATED", "El repositorio es demasiado grande para inspeccionarlo de forma completa.", 413);
    if (!Array.isArray(tree.tree) || tree.tree.length > maximumEntries) {
      return resultError("GITHUB_TREE_INVALID", "La estructura del repositorio no es válida o supera el límite.", 413);
    }

    const entries = [];
    for (const item of tree.tree) {
      if (!item || item.type !== "blob" || item.mode === "120000" || !isSafeTreePath(item.path)) continue;
      entries.push({
        path: item.path,
        sha: typeof item.sha === "string" ? item.sha : null,
        size: Number.isSafeInteger(item.size) && item.size >= 0 ? item.size : null
      });
    }
    const selected = parsed.path
      ? entries.filter(item => item.path === parsed.path || item.path.startsWith(parsed.path.replace(/\/$/, "") + "/"))
      : entries;
    if (parsed.source === "blob" && !selected.some(item => item.path === parsed.path)) {
      return resultError("GITHUB_FILE_NOT_FOUND", "El archivo solicitado no existe en esa referencia.", 404);
    }
    return {
      ok: true,
      source: {
        owner: parsed.owner,
        repository: parsed.repository,
        ref,
        commitSha: commit.sha,
        treeSha: commit.commit.tree.sha,
        packagePath: parsed.path || "."
      },
      entries: selected,
      scannedEntries: entries.length
    };
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      return resultError("GITHUB_TIMEOUT", "GitHub tardó demasiado en responder.", 504);
    }
    if (error?.message === "github_response_too_large") {
      return resultError("GITHUB_RESPONSE_TOO_LARGE", "La respuesta de GitHub supera el límite de seguridad.", 413);
    }
    if (error?.message === "github_response_body_missing" || error instanceof SyntaxError) {
      return resultError("GITHUB_RESPONSE_INVALID", "GitHub devolvió una respuesta incompleta o inválida.", 502);
    }
    const status = Number(error?.status) || 502;
    const code = error?.code || "GITHUB_REQUEST_FAILED";
    const message = code === "GITHUB_NOT_FOUND"
      ? "No se encontró el repositorio o la referencia solicitada."
      : code === "GITHUB_RATE_LIMIT"
        ? "GitHub limitó temporalmente las solicitudes. Intentá más tarde."
        : "No se pudo inspeccionar el repositorio de GitHub.";
    return resultError(code, message, status);
  }
}
