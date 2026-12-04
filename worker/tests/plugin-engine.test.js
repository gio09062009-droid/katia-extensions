import test from "node:test";
import assert from "node:assert/strict";
import { validatePluginExecution, getBuiltinAdapter } from "../src/plugin-engine.js";
import { _test } from "../src/index.js";

const manifest = {
  id: "calendar-reader",
  permissions: ["calendar.read", "profile.read"],
  actions: [
    { id: "list-events", method: "GET", risk: "read", permission: "calendar.read" },
    { id: "delete-event", method: "DELETE", risk: "write", permission: "calendar.write" }
  ]
};

test("accepts a well-formed execution request without granting authority", () => {
  assert.deepEqual(
    validatePluginExecution({ pluginId: "calendar-reader", actionId: "list-events", input: {} }),
    { pluginId: "calendar-reader", actionId: "list-events", input: {} }
  );
});

test("rejects malformed IDs and non-object input", () => {
  assert.equal(validatePluginExecution({ pluginId: "../x", actionId: "list-events" }).status, 400);
  assert.equal(validatePluginExecution({ pluginId: "calendar-reader", actionId: "list-events", input: [] }).status, 400);
});

test("requires the action permission to be declared and granted", () => {
  const denied = validatePluginExecution(
    { pluginId: "calendar-reader", actionId: "list-events" },
    { manifest, grantedPermissions: ["profile.read"] }
  );
  assert.equal(denied.status, 403);
  const allowed = validatePluginExecution(
    { pluginId: "calendar-reader", actionId: "list-events" },
    { manifest, grantedPermissions: ["calendar.read"] }
  );
  assert.equal(allowed.action.id, "list-events");
});

test("requires explicit confirmation for write actions", () => {
  const writeManifest = { ...manifest, permissions: ["calendar.write"] };
  const context = { manifest: writeManifest, grantedPermissions: ["calendar.write"] };
  assert.equal(validatePluginExecution({ pluginId: "calendar-reader", actionId: "delete-event" }, context).status, 409);
  const confirmed = validatePluginExecution(
    { pluginId: "calendar-reader", actionId: "delete-event", confirmWrite: true },
    { manifest: writeManifest, grantedPermissions: ["calendar.write"] }
  );
  assert.equal(confirmed.action.id, "delete-event");
});

test("requires every permission declared by a multi-permission action", () => {
  const multiManifest = {
    id: "katia-weather",
    permissions: ["weather.forecast.read", "location.coordinates.use"],
    actions: [{
      id: "get-forecast",
      method: "GET",
      risk: "read",
      requiredPermissions: ["weather.forecast.read", "location.coordinates.use"]
    }]
  };
  const allowed = validatePluginExecution(
    { pluginId: "katia-weather", actionId: "get-forecast" },
    { manifest: multiManifest, grantedPermissions: ["weather.forecast.read", "location.coordinates.use"] }
  );
  assert.equal(allowed.action.id, "get-forecast");
  const denied = validatePluginExecution(
    { pluginId: "katia-weather", actionId: "get-forecast" },
    { manifest: multiManifest, grantedPermissions: ["weather.forecast.read"] }
  );
  assert.equal(denied.status, 403);
});

test("does not expose a generic or manifest-controlled network adapter", () => {
  assert.equal(getBuiltinAdapter("calendar-reader"), null);
  assert.equal(getBuiltinAdapter("https://attacker.example"), null);
});

test("legacy registry accepts the canonical SDK v1 manifest and normalizes read-only defaults", () => {
  const canonical = {
    apiVersion: "katia.plugin/v1",
    id: "katia.weather",
    version: "0.1.0",
    name: "Katia Weather",
    description: "Weather information from user-confirmed coordinates.",
    permissions: ["weather.forecast.read", "location.coordinates.use"],
    actions: [{
      id: "get.forecast",
      name: "Get forecast",
      description: "Read a forecast.",
      requiredPermissions: ["weather.forecast.read", "location.coordinates.use"]
    }]
  };
  const normalized = _test.validatePluginManifest(canonical);
  assert.equal(normalized.apiVersion, "katia.plugin/v1");
  assert.equal(normalized.provider.name, "Publicador de GitHub");
  assert.equal(normalized.auth.type, "none");
  assert.equal(normalized.entrypoint.path, "instructions.md");
  assert.equal(normalized.actions[0].method, "GET");
  assert.equal(normalized.actions[0].risk, "read");
  assert.equal(normalized.actions[0].path, "/v1/actions/get-forecast");
});

test("canonical actions may explicitly require no permissions", () => {
  const canonical = {
    apiVersion: "katia.plugin/v1",
    id: "public.weather",
    version: "1.0.0",
    name: "Public Weather",
    description: "Public weather data.",
    permissions: [],
    actions: [{
      id: "get.public",
      name: "Get public data",
      description: "Read public data.",
      requiredPermissions: []
    }]
  };
  const normalized = _test.validatePluginManifest(canonical);
  const decision = validatePluginExecution(
    { pluginId: "public.weather", actionId: "get.public" },
    { manifest: normalized, grantedPermissions: [] }
  );
  assert.equal(decision.action.id, "get.public");
});

test("manifest validator accepts multiple requiredPermissions and rejects undeclared permissions", () => {
  const valid = {
    manifest_version: "1.0",
    id: "katia-weather",
    name: "Katia Weather",
    version: "0.1.0",
    description: "Read current weather and forecasts.",
    provider: { name: "Open-Meteo", website: "https://open-meteo.com" },
    auth: { type: "none" },
    permissions: ["weather.forecast.read", "location.coordinates.use"],
    categories: ["weather"],
    capabilities: ["weather.forecast"],
    actions: [{
      id: "get-forecast",
      name: "Get forecast",
      description: "Read a forecast for user-confirmed coordinates.",
      method: "GET",
      path: "/v1/forecast",
      risk: "read",
      requiredPermissions: ["weather.forecast.read", "location.coordinates.use"]
    }],
    entrypoint: { type: "declarative", path: "instructions.md" }
  };
  assert.deepEqual(
    _test.validatePluginManifest(structuredClone(valid)).actions[0].requiredPermissions,
    ["weather.forecast.read", "location.coordinates.use"]
  );
  const invalid = structuredClone(valid);
  invalid.actions[0].requiredPermissions.push("calendar.read");
  assert.throws(() => _test.validatePluginManifest(invalid), /permisos requeridos/);
});

test("manifest validator accepts declared action permissions and rejects undeclared ones", () => {
  const valid = {
    manifest_version: "1.0",
    id: "calendar-reader",
    name: "Calendar Reader",
    version: "1.0.0",
    description: "Read calendar events.",
    provider: { name: "Example" },
    auth: { type: "none" },
    permissions: ["calendar.read"],
    categories: [],
    capabilities: ["calendar.events.list"],
    actions: [{
      id: "list-events",
      name: "List events",
      description: "List calendar events.",
      method: "GET",
      path: "/v1/events",
      risk: "read",
      permission: "calendar.read"
    }],
    entrypoint: { type: "declarative", path: "instructions.md" }
  };
  assert.equal(_test.validatePluginManifest(structuredClone(valid)).actions[0].permission, "calendar.read");
  const invalid = structuredClone(valid);
  invalid.actions[0].permission = "calendar.write";
  assert.throws(() => _test.validatePluginManifest(invalid), /permiso de acción/);
});
