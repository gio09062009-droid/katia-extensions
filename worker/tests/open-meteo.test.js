import test from "node:test";
import assert from "node:assert/strict";
import { executeOpenMeteoAction, _openMeteoTest } from "../src/open-meteo.js";

const currentAction = { id: "get-current", method: "GET", risk: "read" };
const forecastAction = { id: "get-forecast", method: "GET", risk: "read" };

test("current weather uses only the fixed Open-Meteo host and approved parameters", async () => {
  let requested;
  const output = await executeOpenMeteoAction({
    action: currentAction,
    input: { latitude: -25.3, longitude: -57.6 },
    fetchImpl: async (url, options) => {
      requested = { url: new URL(url), options };
      return new Response(JSON.stringify({
        latitude: -25.3,
        longitude: -57.6,
        timezone: "America/Asuncion",
        current: {
          time: "2026-12-04T10:00",
          temperature_2m: 29,
          relative_humidity_2m: 60,
          apparent_temperature: 32,
          is_day: 1,
          precipitation: 0,
          weather_code: 2,
          wind_speed_10m: 8
        },
        current_units: { temperature_2m: "°C", wind_speed_10m: "km/h" }
      }), { headers: { "content-type": "application/json" } });
    }
  });
  assert.equal(requested.url.origin, "https://api.open-meteo.com");
  assert.equal(requested.url.pathname, "/v1/forecast");
  assert.equal(requested.url.searchParams.get("latitude"), "-25.3");
  assert.equal(requested.url.searchParams.get("longitude"), "-57.6");
  assert.equal(requested.url.searchParams.get("timezone"), "auto");
  assert.equal(requested.url.searchParams.has("current"), true);
  assert.equal(requested.url.searchParams.has("daily"), false);
  assert.equal(requested.options.method, "GET");
  assert.equal(output.current.temperature, 29);
  assert.equal(output.timezone, "America/Asuncion");
});

test("forecast requests are limited to seven days and fixed daily fields", async () => {
  let requested;
  const output = await executeOpenMeteoAction({
    action: forecastAction,
    input: { latitude: 0, longitude: 0, forecastDays: 5 },
    fetchImpl: async url => {
      requested = new URL(url);
      return new Response(JSON.stringify({
        latitude: 0,
        longitude: 0,
        timezone: "UTC",
        daily: {
          time: ["2026-12-04", "2026-12-05"],
          weather_code: [1, 2],
          temperature_2m_max: [28, 29],
          temperature_2m_min: [20, 21],
          precipitation_probability_max: [10, 20]
        },
        daily_units: { temperature_2m_max: "°C" }
      }), { headers: { "content-type": "application/json" } });
    }
  });
  assert.equal(requested.searchParams.get("forecast_days"), "5");
  assert.equal(requested.searchParams.has("daily"), true);
  assert.equal(requested.searchParams.has("current"), false);
  assert.equal(output.daily.time.length, 2);
});

test("rejects invalid coordinates, excessive forecast length, and caller URL fields before fetch", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; throw new Error("must not fetch"); };
  await assert.rejects(executeOpenMeteoAction({
    action: currentAction, input: { latitude: 91, longitude: 0 }, fetchImpl
  }), /OPEN_METEO_INVALID_INPUT/);
  await assert.rejects(executeOpenMeteoAction({
    action: forecastAction, input: { latitude: 0, longitude: 0, forecastDays: 8 }, fetchImpl
  }), /OPEN_METEO_INVALID_INPUT/);
  await assert.rejects(executeOpenMeteoAction({
    action: currentAction, input: { latitude: 0, longitude: 0, url: "https://evil.example" }, fetchImpl
  }), /OPEN_METEO_INVALID_INPUT/);
  assert.equal(calls, 0);
});

test("rejects unapproved actions and oversized provider responses", async () => {
  await assert.rejects(executeOpenMeteoAction({
    action: { id: "delete", method: "DELETE", risk: "write" },
    input: { latitude: 0, longitude: 0 },
    fetchImpl: async () => new Response("{}")
  }), /OPEN_METEO_ACTION_NOT_ALLOWED/);
  await assert.rejects(executeOpenMeteoAction({
    action: currentAction,
    input: { latitude: 0, longitude: 0 },
    fetchImpl: async () => new Response(" ".repeat(_openMeteoTest.MAX_RESPONSE_BYTES + 1))
  }), /OPEN_METEO_RESPONSE_TOO_LARGE/);
});

test("rejects invalid provider JSON and provider errors", async () => {
  await assert.rejects(executeOpenMeteoAction({
    action: currentAction,
    input: { latitude: 0, longitude: 0 },
    fetchImpl: async () => new Response("not-json")
  }), /OPEN_METEO_INVALID_RESPONSE/);
  await assert.rejects(executeOpenMeteoAction({
    action: currentAction,
    input: { latitude: 0, longitude: 0 },
    fetchImpl: async () => new Response("{}", { status: 503 })
  }), /OPEN_METEO_UNAVAILABLE/);
});
