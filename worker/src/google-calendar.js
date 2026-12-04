const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const GOOGLE_MAX_TOKEN_BYTES = 16 * 1024;
const GOOGLE_MAX_EVENTS_BYTES = 64 * 1024;

async function fetchJsonLimited(url, init, maxBytes = GOOGLE_MAX_EVENTS_BYTES, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new Error("GOOGLE_PROVIDER_UNAVAILABLE");
  }
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) throw new Error("GOOGLE_PROVIDER_RESPONSE_TOO_LARGE");
  const reader = response.body && response.body.getReader();
  let body = "";
  if (!reader) {
    body = await response.text();
    if (new TextEncoder().encode(body).byteLength > maxBytes) throw new Error("GOOGLE_PROVIDER_RESPONSE_TOO_LARGE");
  } else {
    const chunks = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("GOOGLE_PROVIDER_RESPONSE_TOO_LARGE");
      }
      chunks.push(part.value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
    try { body = new TextDecoder("utf-8", { fatal: true }).decode(merged); }
    catch { throw new Error("GOOGLE_PROVIDER_INVALID_RESPONSE"); }
  }
  let data;
  try { data = JSON.parse(body); }
  catch { throw new Error("GOOGLE_PROVIDER_INVALID_RESPONSE"); }
  return { response, data };
}


function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}
function fromB64url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Formato cifrado inválido.");
  const raw = atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}
function randomToken(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return b64url(bytes);
}
async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function encryptionKey(env) {
  const raw = fromB64url(env.GOOGLE_TOKEN_ENCRYPTION_KEY);
  if (raw.length !== 32) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY debe contener 32 bytes en base64url.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(value, env, aad) {
  const key = await encryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }, key, new TextEncoder().encode(value));
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv);
  combined.set(new Uint8Array(ciphertext), iv.length);
  return b64url(combined);
}
async function unseal(value, env, aad) {
  const key = await encryptionKey(env);
  const combined = fromB64url(value);
  if (combined.length < 29) throw new Error("Dato cifrado incompleto.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0, 12), additionalData: new TextEncoder().encode(aad) }, key, combined.slice(12));
  return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
}
function configReady(env) {
  return Boolean(env.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&
    env.GOOGLE_REDIRECT_URI && env.GOOGLE_TOKEN_ENCRYPTION_KEY);
}
function htmlPage(title, message, success = false) {
  const color = success ? "#9ce7c2" : "#ffb2bd";
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="margin:0;background:#100b20;color:#f8f4ff;font:16px system-ui;display:grid;min-height:100vh;place-items:center"><main style="max-width:440px;padding:28px;border:1px solid #39265b;border-radius:18px;background:#1b1230"><h2 style="color:${color}">${title}</h2><p style="line-height:1.6">${message}</p><p style="color:#b9accd;font-size:13px">Podés cerrar esta pestaña y volver a Katia Extensions.</p></main></body></html>`, {
    status: success ? 200 : 400,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" }
  });
}

export async function beginGoogleCalendarOAuth(env, deviceId) {
  if (!configReady(env)) throw new Error("Falta configurar las credenciales privadas de Google Calendar en el Worker.");
  const state = randomToken(32);
  const verifier = randomToken(48);
  const challenge = b64url(await sha256(verifier));
  const stateHash = b64url(await sha256(state));
  const verifierCiphertext = await seal(verifier, env, "google-oauth-verifier:" + stateHash);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM google_oauth_states WHERE expires_at < ?").bind(now).run();
  await env.DB.prepare("INSERT INTO google_oauth_states (state_hash,device_id,verifier_ciphertext,expires_at) VALUES (?,?,?,?)")
    .bind(stateHash, deviceId, verifierCiphertext, now + 600).run();
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256"
  }).toString();
  return url.toString();
}

export async function completeGoogleCalendarOAuth(env, url) {
  if (!configReady(env)) return htmlPage("Configuración incompleta", "El conector todavía no está configurado en el servidor.");
  if (url.searchParams.has("error")) return htmlPage("Conexión cancelada", "No se concedió acceso a Google Calendar.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || code.length > 4096 || !state || state.length > 256) return htmlPage("No se pudo conectar", "La respuesta de autorización está incompleta.");
  try {
    const stateHash = b64url(await sha256(state));
    const row = await env.DB.prepare("SELECT device_id,verifier_ciphertext,expires_at FROM google_oauth_states WHERE state_hash=?").bind(stateHash).first();
    await env.DB.prepare("DELETE FROM google_oauth_states WHERE state_hash=?").bind(stateHash).run();
    const now = Math.floor(Date.now() / 1000);
    if (!row || row.expires_at < now) return htmlPage("Enlace vencido", "La solicitud de conexión venció. Volvé a Katia y empezá de nuevo.");
    const verifier = await unseal(row.verifier_ciphertext, env, "google-oauth-verifier:" + stateHash);
    const form = new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code",
      code_verifier: verifier
    });
    const { response, data: token } = await fetchJsonLimited(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "accept": "application/json" },
      body: form
    }, GOOGLE_MAX_TOKEN_BYTES);
    if (!response.ok || typeof token.refresh_token !== "string" || !token.refresh_token) {
      return htmlPage("No se pudo guardar el acceso", "Google no devolvió un permiso de conexión renovable. Revisá el consentimiento y volvé a intentarlo.");
    }
    const encrypted = await seal(token.refresh_token, env, "google-calendar-refresh:" + row.device_id);
    await env.DB.prepare(
      "INSERT INTO google_calendar_connections (device_id,refresh_token_ciphertext,scope,connected_at,updated_at) VALUES (?,?,?,datetime('now'),datetime('now')) ON CONFLICT(device_id) DO UPDATE SET refresh_token_ciphertext=excluded.refresh_token_ciphertext,scope=excluded.scope,updated_at=datetime('now')"
    ).bind(row.device_id, encrypted, GOOGLE_SCOPE).run();
    return htmlPage("Google Calendar conectado", "La conexión se guardó de forma cifrada. Katia solo tendrá permiso de lectura de tus calendarios.", true);
  } catch {
    return htmlPage("No se pudo completar la conexión", "Ocurrió un error seguro durante la autorización. No se guardó ningún token en el navegador.");
  }
}

async function getAccessToken(env, deviceId) {
  const row = await env.DB.prepare("SELECT refresh_token_ciphertext FROM google_calendar_connections WHERE device_id=?").bind(deviceId).first();
  if (!row) throw new Error("GOOGLE_CALENDAR_NOT_CONNECTED");
  const refreshToken = await unseal(row.refresh_token_ciphertext, env, "google-calendar-refresh:" + deviceId);
  const { response, data: token } = await fetchJsonLimited(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "accept": "application/json" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  }, GOOGLE_MAX_TOKEN_BYTES);
  if (!response.ok || typeof token.access_token !== "string") {
    if (response.status === 400 || response.status === 401) {
      await env.DB.prepare("DELETE FROM google_calendar_connections WHERE device_id=?").bind(deviceId).run();
      throw new Error("GOOGLE_CALENDAR_RECONNECT_REQUIRED");
    }
    throw new Error("GOOGLE_TOKEN_REFRESH_FAILED");
  }
  return token.access_token;
}

export async function executeGoogleCalendarAction({ action, input, env, deviceId }) {
  if (action.id !== "list-events" || action.method !== "GET" || action.risk !== "read" || action.permission !== "calendar.read") {
    throw new Error("GOOGLE_CALENDAR_ACTION_NOT_ALLOWED");
  }
  const maxResults = input.maxResults === undefined ? 10 : input.maxResults;
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) throw new Error("INVALID_MAX_RESULTS");
  const accessToken = await getAccessToken(env, deviceId);
  const url = new URL(GOOGLE_EVENTS_URL);
  url.search = new URLSearchParams({
    maxResults: String(maxResults),
    singleEvents: "true",
    orderBy: "startTime",
    timeMin: new Date().toISOString()
  }).toString();
  const { response, data } = await fetchJsonLimited(url, {
    headers: { authorization: "Bearer " + accessToken, accept: "application/json" }
  }, GOOGLE_MAX_EVENTS_BYTES);
  if (!response.ok) throw new Error("GOOGLE_CALENDAR_READ_FAILED");
  return {
    timeZone: data.timeZone || null,
    items: (Array.isArray(data.items) ? data.items : []).slice(0, maxResults).map(event => ({
      id: event.id || null,
      summary: typeof event.summary === "string" ? event.summary.slice(0, 200) : "(Sin título)",
      start: event.start?.dateTime || event.start?.date || null,
      end: event.end?.dateTime || event.end?.date || null,
      location: typeof event.location === "string" ? event.location.slice(0, 300) : null,
      status: event.status || null
    }))
  };
}

export const _googleCalendarTest = { b64url, fromB64url, htmlPage, fetchJsonLimited, GOOGLE_SCOPE, GOOGLE_MAX_TOKEN_BYTES, GOOGLE_MAX_EVENTS_BYTES };
