import test from "node:test";
import assert from "node:assert/strict";
import { loadSingaporeWeather, parseSingaporeWeather } from "../src/server/singaporeWeather";
import { NextRequest } from "next/server";
import { GET } from "../src/app/api/weather/singapore/route";

const now = Date.parse("2026-11-27T09:30:00+08:00");
test("the operator switch refuses live weather without contacting the provider", async (t) => {
  const old = process.env.STYLE_LIVE_WEATHER_ENABLED;
  process.env.STYLE_LIVE_WEATHER_ENABLED = "false";
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected provider request");
  });
  try {
    const response = await GET(new NextRequest("http://127.0.0.1/api/weather/singapore"));
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /Live weather is paused/);
    assert.equal(fetch.mock.callCount(), 0);
  } finally {
    if (old === undefined) delete process.env.STYLE_LIVE_WEATHER_ENABLED;
    else process.env.STYLE_LIVE_WEATHER_ENABLED = old;
  }
});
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

test("weather chooses the freshest central reading and omits invalid forecast windows", () => {
  const older = temperature("2026-11-27T09:10:00+08:00").data.readings[0];
  const fresh = temperature("2026-11-27T09:25:00+08:00");
  const otherStation = { timestamp: "2026-11-27T09:29:00+08:00", data: [{ stationId: "S24", value: 33 }] };
  fresh.data.readings.unshift(older, otherStation);
  const result = parseSingaporeWeather(fresh, forecast("2026-11-27T20:00:00+08:00"), now);
  assert.equal(result.observedAt, "2026-11-27T09:25:00+08:00");
  assert.equal(result.forecast, null);
  assert.equal(result.forecastEndsAt, null);
  const missingCity = forecast("2026-11-27T10:00:00+08:00");
  missingCity.data.items[0].forecasts.pop();
  assert.equal(parseSingaporeWeather(fresh, missingCity, now).forecastEndsAt, null);
});

test("concurrent weather requests share one fetch per feed and back off after failure", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  let rateLimited = false;
  const fetch = t.mock.method(globalThis, "fetch", async () => rateLimited
    ? new Response(null, { status: 429, headers: { "Retry-After": "120" } })
    : new Response(null, { status: 503 }));
  await Promise.all([
    assert.rejects(loadSingaporeWeather(), /provider unavailable/),
    assert.rejects(loadSingaporeWeather(), /provider unavailable/),
  ]);
  assert.equal(fetch.mock.callCount(), 2);
  await assert.rejects(loadSingaporeWeather(), /provider unavailable/);
  assert.equal(fetch.mock.callCount(), 2);
  t.mock.timers.tick(30_000);
  rateLimited = true;
  await assert.rejects(loadSingaporeWeather(), /provider unavailable/);
  assert.equal(fetch.mock.callCount(), 4);
  t.mock.timers.tick(119_000);
  await assert.rejects(loadSingaporeWeather(), /provider unavailable/);
  assert.equal(fetch.mock.callCount(), 4);
  t.mock.timers.tick(1_000);
  rateLimited = false;
  await assert.rejects(loadSingaporeWeather(), /provider unavailable/);
  assert.equal(fetch.mock.callCount(), 6);
});
