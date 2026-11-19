import { latLngToCell } from "h3-js";
import { env } from "./config.js";
import { redis } from "./redis.js";

export type WeatherCondition = "clear" | "rain" | "heavy_rain" | "snow";
export type TrafficCondition = "none" | "moderate" | "heavy";

export type ZoneConditions = {
  h3Cell: string;
  weather: WeatherCondition;
  traffic: TrafficCondition;
  /** Live road speed / free-flow speed ratio (1 = clear, <1 = congested). */
  speedRatio: number | null;
  weatherSource: "provider" | "redis" | "fallback";
  trafficSource: "provider" | "redis" | "fallback";
  fetchedAt: string;
};

export const WEATHER_MULTIPLIERS: Record<WeatherCondition, number> = {
  clear: 1,
  rain: 1.1,
  heavy_rain: 1.2,
  snow: 1.3,
};

export const TRAFFIC_MULTIPLIERS: Record<TrafficCondition, number> = {
  none: 1,
  moderate: 1.08,
  heavy: 1.18,
};

const CONDITION_TTL_SECONDS = 300;
const PROVIDER_TIMEOUT_MS = 4_000;

const PRICING_H3_RESOLUTION = 7;

function pricingCell(latitude: number, longitude: number): string {
  return latLngToCell(latitude, longitude, PRICING_H3_RESOLUTION);
}

function cellCacheKey(cell: string): string {
  return `conditions:h3:${cell}`;
}

function isWeatherCondition(value: unknown): value is WeatherCondition {
  return (
    value === "clear" ||
    value === "rain" ||
    value === "heavy_rain" ||
    value === "snow"
  );
}

function isTrafficCondition(value: unknown): value is TrafficCondition {
  return value === "none" || value === "moderate" || value === "heavy";
}

async function fetchJson(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function mapOpenWeatherCode(code: unknown): WeatherCondition {
  if (typeof code !== "number" || !Number.isFinite(code)) return "clear";
  // WMO weather condition codes.
  if (code >= 95) return "heavy_rain"; // thunderstorm
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 61 && code <= 67) return "rain";
  if (code === 80 || code === 81 || code === 82) return "rain";
  return "clear";
}

async function fetchProviderWeather(
  latitude: number,
  longitude: number,
): Promise<WeatherCondition | null> {
  if (!env.OPENWEATHER_API_KEY) return null;
  const url =
    `${env.OPENWEATHER_BASE_URL}/data/2.5/weather` +
    `?lat=${latitude}&lon=${longitude}&appid=${encodeURIComponent(env.OPENWEATHER_API_KEY)}&units=metric`;
  const payload = await fetchJson(url);
  if (!payload || typeof payload !== "object") return null;
  const weather = (payload as { weather?: unknown }).weather;
  if (!Array.isArray(weather) || weather.length === 0) return null;
  const first = weather[0];
  if (!first || typeof first !== "object") return null;
  return mapOpenWeatherCode((first as { id?: unknown }).id);
}

async function fetchProviderTraffic(
  latitude: number,
  longitude: number,
): Promise<{ condition: TrafficCondition; speedRatio: number } | null> {
  if (!env.TRAFFIC_PROVIDER_URL || !env.TRAFFIC_API_KEY) return null;
  const url = env.TRAFFIC_PROVIDER_URL
    .replaceAll("{lat}", String(latitude))
    .replaceAll("{lon}", String(longitude))
    .replaceAll("{key}", encodeURIComponent(env.TRAFFIC_API_KEY));
  const payload = await fetchJson(url);
  if (!payload || typeof payload !== "object") return null;
  const rawSegments = (payload as { flowSegmentData?: unknown })
    .flowSegmentData;
  const segments = Array.isArray(rawSegments)
    ? rawSegments
    : rawSegments && typeof rawSegments === "object"
      ? [rawSegments]
      : [];
  if (segments.length === 0) return null;
  let ratioSum = 0;
  let ratioCount = 0;
  let roadClosure = false;
  for (const segment of segments) {
    if (!segment || typeof segment !== "object") continue;
    const { currentSpeed, freeFlowSpeed, roadClosure: closed } = segment as {
      currentSpeed?: unknown;
      freeFlowSpeed?: unknown;
      roadClosure?: unknown;
    };
    if (closed === true) roadClosure = true;
    if (
      typeof currentSpeed === "number" &&
      typeof freeFlowSpeed === "number" &&
      Number.isFinite(currentSpeed) &&
      Number.isFinite(freeFlowSpeed) &&
      freeFlowSpeed > 0
    ) {
      ratioSum += currentSpeed / freeFlowSpeed;
      ratioCount += 1;
    }
  }
  if (ratioCount === 0 && !roadClosure) return null;
  const ratio =
    ratioCount === 0 ? 0.4 : Math.min(1, Math.max(0, ratioSum / ratioCount));
  const condition: TrafficCondition =
    roadClosure || ratio < 0.5 ? "heavy" : ratio < 0.8 ? "moderate" : "none";
  return { condition, speedRatio: Math.round(ratio * 1000) / 1000 };
}

async function readCachedConditions(
  cell: string,
): Promise<ZoneConditions | null> {
  try {
    const raw = await redis.get(cellCacheKey(cell));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ZoneConditions>;
    if (
      typeof parsed.h3Cell === "string" &&
      isWeatherCondition(parsed.weather) &&
      isTrafficCondition(parsed.traffic)
    ) {
      return {
        h3Cell: parsed.h3Cell,
        weather: parsed.weather,
        traffic: parsed.traffic,
        speedRatio:
          typeof parsed.speedRatio === "number" ? parsed.speedRatio : null,
        weatherSource:
          parsed.weatherSource === "provider" ? "provider" : "redis",
        trafficSource:
          parsed.trafficSource === "provider" ? "provider" : "redis",
        fetchedAt:
          typeof parsed.fetchedAt === "string"
            ? parsed.fetchedAt
            : new Date().toISOString(),
      };
    }
  } catch {
    // fall through
  }
  return null;
}

async function writeCachedConditions(
  cell: string,
  conditions: ZoneConditions,
): Promise<void> {
  try {
    await redis.set(
      cellCacheKey(cell),
      JSON.stringify(conditions),
      "EX",
      CONDITION_TTL_SECONDS,
    );
  } catch {
    // cache is best-effort
  }
}

const FALLBACK: Omit<ZoneConditions, "h3Cell"> = {
  weather: "clear",
  traffic: "none",
  speedRatio: null,
  weatherSource: "fallback",
  trafficSource: "fallback",
  fetchedAt: new Date(0).toISOString(),
};

/**
 * Resolve weather + traffic conditions for the H3 pricing cell containing the
 * given coordinate. Conditions are cached per-cell in Redis so adjacent zones
 * (e.g. Kentron vs Erebuni) resolve independently. Provider failures degrade
 * to the legacy `weather:yerevan:condition` Redis key and then to safe
 * defaults — this function never throws.
 */
export async function getZoneConditions(
  latitude: number,
  longitude: number,
): Promise<ZoneConditions> {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { h3Cell: "invalid", ...FALLBACK };
  }
  const cell = pricingCell(latitude, longitude);
  const cached = await readCachedConditions(cell);
  if (cached) return cached;

  const [providerWeather, providerTraffic] = await Promise.all([
    fetchProviderWeather(latitude, longitude),
    fetchProviderTraffic(latitude, longitude),
  ]);

  let weather: WeatherCondition = "clear";
  let weatherSource: ZoneConditions["weatherSource"] = "fallback";
  if (providerWeather) {
    weather = providerWeather;
    weatherSource = "provider";
  } else {
    try {
      const legacy = await redis.get("weather:yerevan:condition");
      const normalized = (legacy ?? "").toLowerCase();
      if (isWeatherCondition(normalized)) {
        weather = normalized;
        weatherSource = "redis";
      }
    } catch {
      // fallback
    }
  }

  let traffic: TrafficCondition = "none";
  let trafficSource: ZoneConditions["trafficSource"] = "fallback";
  let speedRatio: number | null = null;
  if (providerTraffic) {
    traffic = providerTraffic.condition;
    speedRatio = providerTraffic.speedRatio;
    trafficSource = "provider";
  } else {
    try {
      const override = await redis.get(`traffic:h3:${cell}`);
      const normalized = (override ?? "").toLowerCase();
      if (isTrafficCondition(normalized)) {
        traffic = normalized;
        trafficSource = "redis";
      }
    } catch {
      // fallback
    }
  }

  const conditions: ZoneConditions = {
    h3Cell: cell,
    weather,
    traffic,
    speedRatio,
    weatherSource,
    trafficSource,
    fetchedAt: new Date().toISOString(),
  };
  void writeCachedConditions(cell, conditions);
  return conditions;
}
