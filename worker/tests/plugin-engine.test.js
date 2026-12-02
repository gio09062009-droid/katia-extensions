import test from "node:test";
import assert from "node:assert/strict";
import { validatePluginExecution, getBuiltinAdapter } from "../src/plugin-engine.js";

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
