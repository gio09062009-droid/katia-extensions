const OPEN_METEO_ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const MAX_RESPONSE_BYTES = 64 * 1024;
const CURRENT_FIELDS = [
  "temperature_2m",
  "relative_humidity_2m",
  "apparent_temperature",
  "is_day",
  "precipitation",
  "weather_code",
  "wind_speed_10m"
].join(",");
const DAILY_FIELDS = [
  "weather_code",
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_probability_max"
].join(",");

function validateInput(input, actionId) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("OPEN_METEO_INVALID_INPUT");
  }
  const allowed = actionId === "get-forecast"
    ? ["latitude", "longitude", "forecastDays"]
    : ["latitude", "longitude"];
  if (Object.keys(input).some(key => !allowed.includes(key))) {
    throw new Error("OPEN_METEO_INVALID_INPUT");
  }
  const { latitude, longitude } = input;
  if (typeof latitude !== "number" || !Number.isFinite(latitude) ||
      latitude < -90 || latitude > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) ||
      longitude < -180 || longitude > 180) {
    throw new Error("OPEN_METEO_INVALID_INPUT");
  }
  const forecastDays = input.forecastDays === undefined ? 3 : input.forecastDays;
  if (actionId === "get-forecast" &&
      (!Number.isInteger(forecastDays) || forecastDays < 1 || forecastDays > 7)) {
    throw new Error("OPEN_METEO_INVALID_INPUT");
  }
  return { latitude, longitude, forecastDays };
}

async function readLimitedJson(response) {
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_RESPONSE_BYTES) throw new Error("OPEN_METEO_RESPONSE_TOO_LARGE");
  const reader = response.body && response.body.getReader();
  let body = "";
  if (!reader) {
    body = await response.text();
    if (new TextEncoder().encode(body).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error("OPEN_METEO_RESPONSE_TOO_LARGE");
    }
  } else {
    const chunks = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("OPEN_METEO_RESPONSE_TOO_LARGE");
      }
      chunks.push(part.value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      body = new TextDecoder("utf-8", { fatal: true }).decode(merged);
    } catch {
      throw new Error("OPEN_METEO_INVALID_RESPONSE");
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("OPEN_METEO_INVALID_RESPONSE");
  }
}

/**
 * Fixed-host, read-only Open-Meteo adapter.
 * No caller-controlled URL, host, path, or arbitrary query parameters.
 */
export async function executeOpenMeteoAction({ action, input, fetchImpl = fetch }) {
  if (!action || !["get-current", "get-forecast"].includes(action.id) ||
      action.method !== "GET" || action.risk !== "read") {
    throw new Error("OPEN_METEO_ACTION_NOT_ALLOWED");
  }
  const values = validateInput(input, action.id);
  const url = new URL(OPEN_METEO_ENDPOINT);
  url.searchParams.set("latitude", String(values.latitude));
  url.searchParams.set("longitude", String(values.longitude));
  url.searchParams.set("timezone", "auto");
  if (action.id === "get-current") {
    url.searchParams.set("current", CURRENT_FIELDS);
  } else {
    url.searchParams.set("daily", DAILY_FIELDS);
    url.searchParams.set("forecast_days", String(values.forecastDays));
  }

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
  } catch {
    throw new Error("OPEN_METEO_UNAVAILABLE");
  }
  if (!response || !response.ok) throw new Error("OPEN_METEO_UNAVAILABLE");
  const data = await readLimitedJson(response);
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      typeof data.timezone !== "string" || !Number.isFinite(data.latitude) ||
      !Number.isFinite(data.longitude)) {
    throw new Error("OPEN_METEO_INVALID_RESPONSE");
  }

  const result = {
    latitude: data.latitude,
    longitude: data.longitude,
    timezone: data.timezone,
    timezoneAbbreviation: typeof data.timezone_abbreviation === "string"
      ? data.timezone_abbreviation
      : null
  };
  if (action.id === "get-current") {
    if (!data.current || typeof data.current !== "object" || Array.isArray(data.current)) {
      throw new Error("OPEN_METEO_INVALID_RESPONSE");
    }
    result.current = {
      time: typeof data.current.time === "string" ? data.current.time : null,
      temperature: Number.isFinite(data.current.temperature_2m) ? data.current.temperature_2m : null,
      relativeHumidity: Number.isFinite(data.current.relative_humidity_2m) ? data.current.relative_humidity_2m : null,
      apparentTemperature: Number.isFinite(data.current.apparent_temperature) ? data.current.apparent_temperature : null,
      isDay: data.current.is_day === 1 ? true : data.current.is_day === 0 ? false : null,
      precipitation: Number.isFinite(data.current.precipitation) ? data.current.precipitation : null,
      weatherCode: Number.isInteger(data.current.weather_code) ? data.current.weather_code : null,
      windSpeed: Number.isFinite(data.current.wind_speed_10m) ? data.current.wind_speed_10m : null,
      temperatureUnit: typeof data.current_units?.temperature_2m === "string" ? data.current_units.temperature_2m : null,
      windSpeedUnit: typeof data.current_units?.wind_speed_10m === "string" ? data.current_units.wind_speed_10m : null
    };
  } else {
    if (!data.daily || typeof data.daily !== "object" || Array.isArray(data.daily) ||
        !Array.isArray(data.daily.time) || data.daily.time.length > 7) {
      throw new Error("OPEN_METEO_INVALID_RESPONSE");
    }
    result.daily = {
      time: data.daily.time,
      weatherCode: Array.isArray(data.daily.weather_code) ? data.daily.weather_code.slice(0, 7) : [],
      temperatureMax: Array.isArray(data.daily.temperature_2m_max) ? data.daily.temperature_2m_max.slice(0, 7) : [],
      temperatureMin: Array.isArray(data.daily.temperature_2m_min) ? data.daily.temperature_2m_min.slice(0, 7) : [],
      precipitationProbabilityMax: Array.isArray(data.daily.precipitation_probability_max) ? data.daily.precipitation_probability_max.slice(0, 7) : [],
      temperatureUnit: typeof data.daily_units?.temperature_2m_max === "string" ? data.daily_units.temperature_2m_max : null
    };
  }
  return result;
}

export const _openMeteoTest = { OPEN_METEO_ENDPOINT, MAX_RESPONSE_BYTES, validateInput };
