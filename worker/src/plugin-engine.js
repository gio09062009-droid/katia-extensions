import { executeGoogleCalendarAction } from "./google-calendar.js";
import { executeOpenMeteoAction } from "./open-meteo.js";

const ID_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const ACTION_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const BUILTIN_ADAPTERS = Object.freeze({
  "google-calendar-reader": Object.freeze({ execute: executeGoogleCalendarAction }),
  "katia-weather": Object.freeze({ execute: executeOpenMeteoAction })
});

/**
 * Parse the public request shape. This function does not authorize execution.
 * Device proof, install state, approval and permission checks happen in Worker.
 */
export function validatePluginExecution(body, context = null) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Solicitud de ejecución inválida.", status: 400 };
  }
  if (typeof body.pluginId !== "string" || !ID_PATTERN.test(body.pluginId) ||
      typeof body.actionId !== "string" || !ACTION_PATTERN.test(body.actionId)) {
    return { error: "Identificador de Plugin o acción inválido.", status: 400 };
  }
  if (body.input !== undefined &&
      (!body.input || typeof body.input !== "object" || Array.isArray(body.input))) {
    return { error: "input debe ser un objeto JSON.", status: 400 };
  }
  if (body.confirmWrite !== undefined && typeof body.confirmWrite !== "boolean") {
    return { error: "confirmWrite debe ser booleano.", status: 400 };
  }
  if (!context) {
    return { pluginId: body.pluginId, actionId: body.actionId, input: body.input || {} };
  }
  const { manifest, grantedPermissions } = context;
  if (!manifest || manifest.id !== body.pluginId || !Array.isArray(manifest.actions) ||
      !Array.isArray(manifest.permissions) || !Array.isArray(grantedPermissions)) {
    return { error: "No se pudo validar el manifiesto y los permisos del Plugin.", status: 500 };
  }
  const action = manifest.actions.find(item => item.id === body.actionId);
  if (!action) return { error: "La acción no está declarada por este Plugin.", status: 403 };
  if (!["read", "write"].includes(action.risk) ||
      (action.method === "GET" && action.risk !== "read") ||
      (action.method !== "GET" && action.risk !== "write")) {
    return { error: "La política de riesgo de la acción no es válida.", status: 403 };
  }
  const requiredPermissions = Array.isArray(action.requiredPermissions)
    ? action.requiredPermissions
    : action.permission
      ? [action.permission]
      : manifest.permissions.length === 1
        ? [manifest.permissions[0]]
        : [];
  if (!Array.isArray(requiredPermissions) ||
      requiredPermissions.some(permission =>
        typeof permission !== "string" ||
        !manifest.permissions.includes(permission) ||
        !grantedPermissions.includes(permission)
      )) {
    return { error: "No se concedieron todos los permisos necesarios para esta acción.", status: 403 };
  }
  if (action.risk === "write" && body.confirmWrite !== true) {
    return { error: "Esta acción modifica datos y requiere confirmación explícita.", status: 409 };
  }
  return { action, pluginId: body.pluginId, actionId: body.actionId, input: body.input || {} };
}

export function getBuiltinAdapter(pluginId) {
  return Object.prototype.hasOwnProperty.call(BUILTIN_ADAPTERS, pluginId)
    ? BUILTIN_ADAPTERS[pluginId]
    : null;
}
