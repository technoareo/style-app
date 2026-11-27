import test from "node:test";
import assert from "node:assert/strict";
import { loadSingaporeWeather, parseSingaporeWeather } from "../src/server/singaporeWeather";

const now = Date.parse("2026-11-27T09:30:00+08:00");
const temperature = (timestamp: string) => ({
  code: 0, data: { readings: [{ timestamp, data: [
    { stationId: "S24", value: 33 },
    { stationId: "S111", value: 29.7 },
  ] }] },
});
const forecast = (end: string) => ({
  code: 0, data: { items: [{
    valid_period: { start: "2026-11-27T08:00:00+08:00", end },
    forecasts: [{ area: "Changi", forecast: "Fair" }, { area: "City", forecast: "Showers" }],
  }] },
});

test("weather matches the central station and an active City outlook", () => {
  const result = parseSingaporeWeather(
    temperature("2026-11-27T09:25:00+08:00"), forecast("2026-11-27T10:00:00+08:00"), now,
  );
  assert.equal(result.temperature, 30);
  assert.equal(result.forecast, "Showers");
});

test("weather refuses stale observations and omits expired or missing outlooks", () => {
  const fresh = temperature("2026-11-27T09:25:00+08:00");
  assert.throws(() => parseSingaporeWeather(temperature("2026-11-27T08:20:00+08:00"), null, now));
  assert.equal(parseSingaporeWeather(fresh, forecast("2026-11-27T09:30:00+08:00"), now).forecast, null);
  assert.equal(parseSingaporeWeather(fresh, null, now).temperature, 30);
});

test("concurrent weather requests share one fetch per feed and back off after failure", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await Promise.all([
    assert.rejects(loadSingaporeWeather(), /provider unavailable/),
    assert.rejects(loadSingaporeWeather(), /provider unavailable/),
  ]);
  assert.equal(fetch.mock.callCount(), 2);
  await assert.rejects(loadSingaporeWeather(), /provider unavailable/);
  assert.equal(fetch.mock.callCount(), 2);
});
