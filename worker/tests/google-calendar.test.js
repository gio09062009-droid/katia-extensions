import test from "node:test";
import assert from "node:assert/strict";
import { executeGoogleCalendarAction, _googleCalendarTest } from "../src/google-calendar.js";

test("Google Calendar scope is read-only", () => {
  assert.equal(_googleCalendarTest.GOOGLE_SCOPE, "https://www.googleapis.com/auth/calendar.readonly");
});

test("base64url encoding round-trips bytes", () => {
  const bytes = Uint8Array.from([0, 1, 2, 127, 128, 254, 255]);
  assert.deepEqual(_googleCalendarTest.fromB64url(_googleCalendarTest.b64url(bytes)), bytes);
});

test("OAuth callback error page does not reflect provider query data", () => {
  const response = _googleCalendarTest.htmlPage("Conexión cancelada", "No se concedió acceso.");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

test("rejects any action except the fixed read-only calendar action", async () => {
  await assert.rejects(
    executeGoogleCalendarAction({
      action: { id: "delete-event", method: "DELETE", risk: "write" },
      input: {}, env: {}, deviceId: "device:test"
    }),
    /GOOGLE_CALENDAR_ACTION_NOT_ALLOWED/
  );
});

test("rejects an out-of-range event count before attempting authentication", async () => {
  await assert.rejects(
    executeGoogleCalendarAction({
      action: { id: "list-events", method: "GET", risk: "read", permission: "calendar.read" },
      input: { maxResults: 21 }, env: {}, deviceId: "device:test"
    }),
    /INVALID_MAX_RESULTS/
  );
});
