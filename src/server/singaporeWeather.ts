import { z } from "zod";

const base = "https://api-open.data.gov.sg/v2/real-time/api/";
const temperatures = z.object({ code: z.literal(0), data: z.object({
  readings: z.array(z.object({ timestamp: z.string(), data: z.array(z.object({
    stationId: z.string(), value: z.number().min(-10).max(45),
  })) })),
}) });
const forecasts = z.object({ code: z.literal(0), data: z.object({
  items: z.array(z.object({
    valid_period: z.object({ start: z.string(), end: z.string() }),
    forecasts: z.array(z.object({ area: z.string(), forecast: z.string().min(1).max(100) })),
  })),
}) });

export function parseSingaporeWeather(temperature: unknown, forecast: unknown, now: number) {
  const readings = temperatures.parse(temperature).data.readings;
  const reading = readings.find(({ timestamp }) => {
    const age = now - Date.parse(timestamp);
    return age >= 0 && age <= 30 * 60_000;
  });
  const value = reading?.data.find(({ stationId }) => stationId === "S111")?.value;
  if (value === undefined || !reading) throw new Error("No fresh central Singapore temperature.");
  const current = forecasts.safeParse(forecast);
  const active = current.success ? current.data.data.items.find(({ valid_period }) =>
    Date.parse(valid_period.start) <= now && now < Date.parse(valid_period.end),
  ) : undefined;
  return {
    temperature: Math.round(value),
    observedAt: reading.timestamp,
    forecast: active?.forecasts.find(({ area }) => area === "City")?.forecast ?? null,
    forecastEndsAt: active?.valid_period.end ?? null,
    accessedAt: new Date(now).toISOString(),
  };
}

type Weather = ReturnType<typeof parseSingaporeWeather>;
let cache: { until: number; value: Weather } | undefined;
let pending: Promise<Weather> | undefined;
let retryAfter = 0;

async function readFeed(endpoint: string) {
  const response = await fetch(base + endpoint, {
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Weather provider unavailable.");
  return response.json() as Promise<unknown>;
}

export function loadSingaporeWeather(): Promise<Weather> {
  if (cache && Date.now() < cache.until) return Promise.resolve(cache.value);
  if (Date.now() < retryAfter) return Promise.reject(new Error("Weather provider unavailable."));
  pending ??= Promise.all([
    readFeed("air-temperature"),
    readFeed("two-hr-forecast").catch(() => null),
  ]).then(([temperature, forecast]) => {
    const now = Date.now();
    const value = parseSingaporeWeather(temperature, forecast, now);
    const forecastEnd = value.forecastEndsAt ? Date.parse(value.forecastEndsAt) : Infinity;
    cache = { value, until: Math.min(now + 5 * 60_000, forecastEnd, Date.parse(value.observedAt) + 30 * 60_000) };
    return value;
  }).catch((error: unknown) => {
    // Briefly share the failure as well as successes across callers.
    retryAfter = Date.now() + 30_000;
    throw error;
  }).finally(() => { pending = undefined; });
  return pending;
}
