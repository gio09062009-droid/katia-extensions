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

test("does not expose a generic or manifest-controlled network adapter", () => {
  assert.equal(getBuiltinAdapter("calendar-reader"), null);
  assert.equal(getBuiltinAdapter("https://attacker.example"), null);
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
