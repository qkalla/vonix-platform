import { redis } from "../redis.js";

/**
 * Self-learning fleet traffic engine.
 *
 * Every accepted driver/courier telemetry fix is bucketed into ~250 m road
 * cells. Each cell keeps a rolling 15-minute window of speed samples in Redis
 * (sorted set, score = epoch ms) with an in-memory fallback when Redis is
 * unavailable. ETA estimation uses the observed cell speed when the window
 * holds ≥ MIN_SAMPLES samples; otherwise it falls back to Yerevan district
 * rush-hour multipliers applied to a baseline urban speed.
 */

export const TRAFFIC_WINDOW_MS = 15 * 60_000;
export const MIN_SEGMENT_SAMPLES = 2;
const BASE_URBAN_SPEED_KMH = 22;
const CELL_DEGREES = 0.0025; // ≈ 250–280 m in Yerevan

/** Yerevan district rush-hour speed factors (multiplier on baseline speed). */
export const DISTRICT_RUSH_MULTIPLIERS: Record<string, number> = {
  Kentron: 0.55,
  Abovyan: 0.6,
  Tumanyan: 0.7,
  Arabkir: 0.75,
  Arabkir_Nor: 0.75,
  Shengavit: 0.7,
  Kanaker_Zeytun: 0.7,
  Malatia_Sebastia: 0.65,
  Erebuni: 0.7,
  Nork: 0.8,
  Ajapnyak: 0.75,
  Davtashen: 0.8,
  default: 0.85,
};

type MemoryCell = { speeds: { at: number; kmh: number }[] };
const memoryCells = new Map<string, MemoryCell>();
const MAX_MEMORY_CELLS = 20_000;

function cellKey(lat: number, lng: number): string {
  return `${Math.floor(lat / CELL_DEGREES)}:${Math.floor(lng / CELL_DEGREES)}`;
}

function redisCellKey(cell: string): string {
  return `traffic:${cell}`;
}

export async function recordTrafficSample(input: {
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg?: number | null;
  timestamp?: Date;
}): Promise<void> {
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng)) return;
  const speed = Math.max(0, Math.min(160, input.speedKmh));
  if (!Number.isFinite(speed)) return;
  const at = (input.timestamp ?? new Date()).getTime();
  const cell = cellKey(input.lat, input.lng);
  try {
    const key = redisCellKey(cell);
    const member = `${at}:${Math.round(speed * 10)}`;
    await redis.zadd(key, at, member);
    await redis.zremrangebyscore(key, 0, at - TRAFFIC_WINDOW_MS);
    await redis.expire(key, Math.ceil(TRAFFIC_WINDOW_MS / 1000) + 60);
    return;
  } catch {
    // fall through to memory
  }
  let bucket = memoryCells.get(cell);
  if (!bucket) {
    if (memoryCells.size >= MAX_MEMORY_CELLS) memoryCells.clear();
    bucket = { speeds: [] };
    memoryCells.set(cell, bucket);
  }
  bucket.speeds.push({ at, kmh: speed });
  bucket.speeds = bucket.speeds.filter((s) => at - s.at < TRAFFIC_WINDOW_MS);
}

async function segmentSpeedKmh(cell: string): Promise<{ avg: number; samples: number } | null> {
  const now = Date.now();
  try {
    const key = redisCellKey(cell);
    const members = await redis.zrangebyscore(key, now - TRAFFIC_WINDOW_MS, now);
    const speeds = members
      .map((m) => Number(m.split(":")[1]) / 10)
      .filter((v) => Number.isFinite(v) && v > 0);
    if (speeds.length === 0) return null;
    return { avg: speeds.reduce((a, b) => a + b, 0) / speeds.length, samples: speeds.length };
  } catch {
    const bucket = memoryCells.get(cell);
    if (!bucket) return null;
    const speeds = bucket.speeds.filter((s) => now - s.at < TRAFFIC_WINDOW_MS).map((s) => s.kmh);
    if (speeds.length === 0) return null;
    return { avg: speeds.reduce((a, b) => a + b, 0) / speeds.length, samples: speeds.length };
  }
}

const CONGESTION_CACHE_TTL_S = 4 * 60;

/**
 * Live congestion ratio from TomTom or HERE Routing APIs.
 * Returns liveDuration/freeFlowDuration (>1 = congested). Cached in Redis for
 * 4 minutes; returns null on missing keys, network failure, or bad payload —
 * callers fall back to fleet telemetry / district matrix, never random data.
 */
export async function congestionRatio(input: {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
}): Promise<number | null> {
  const cell = cellKey((input.fromLat + input.toLat) / 2, (input.fromLng + input.toLng) / 2);
  const cacheKey = `traffic:congestion:${cell}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) {
      const v = Number(cached);
      return Number.isFinite(v) && v > 0 ? v : null;
    }
  } catch {
    // Redis unavailable — proceed without cache
  }

  const tomtomKey = process.env.TOMTOM_API_KEY;
  const hereKey = process.env.HERE_API_KEY;
  let ratio: number | null = null;

  if (tomtomKey) {
    try {
      const url =
        `https://api.tomtom.com/routing/1/calculateRoute/` +
        `${input.fromLat},${input.fromLng}:${input.toLat},${input.toLng}` +
        `/json?key=${tomtomKey}&traffic=true&routeType=fastest&computeTravelTimeFor=all`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4_000) });
      if (res.ok) {
        const body = (await res.json()) as {
          routes?: { summary?: { travelTimeInSeconds?: number; noTrafficTravelTimeInSeconds?: number } }[];
        };
        const s = body.routes?.[0]?.summary;
        if (s?.travelTimeInSeconds && s.noTrafficTravelTimeInSeconds) {
          ratio = s.travelTimeInSeconds / Math.max(1, s.noTrafficTravelTimeInSeconds);
        }
      }
    } catch {
      ratio = null;
    }
  }

  if (ratio === null && hereKey) {
    try {
      const url =
        `https://router.hereapi.com/v8/routes?` +
        `transportMode=car&origin=${input.fromLat},${input.fromLng}` +
        `&destination=${input.toLat},${input.toLng}` +
        `&return=summary,travelSummary&apikey=${hereKey}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4_000) });
      if (res.ok) {
        const body = (await res.json()) as {
          routes?: { sections?: { summary?: { duration?: number; baseDuration?: number } }[] }[];
        };
        const sections = body.routes?.[0]?.sections ?? [];
        let live = 0;
        let free = 0;
        for (const s of sections) {
          live += s.summary?.duration ?? 0;
          free += s.summary?.baseDuration ?? 0;
        }
        if (live > 0 && free > 0) ratio = live / free;
      }
    } catch {
      ratio = null;
    }
  }

  if (ratio !== null && Number.isFinite(ratio)) {
    try {
      await redis.set(cacheKey, String(Math.round(ratio * 1000) / 1000), "EX", CONGESTION_CACHE_TTL_S);
    } catch {
      // cache write failure is non-fatal
    }
    return Math.max(0.5, Math.min(4, ratio));
  }
  return null;
}

export function districtFor(lat: number, lng: number): string {
  // Coarse Yerevan district lookup — bounding boxes, "default" fallback.
  if (lat >= 40.172 && lat <= 40.192 && lng >= 44.498 && lng <= 44.532) return "Kentron";
  if (lat > 40.192 && lng > 44.51 && lng < 44.56) return "Abovyan";
  if (lat >= 40.168 && lat < 40.175 && lng > 44.49 && lng < 44.53) return "Tumanyan";
  if (lat <= 40.166 && lng > 44.46 && lng < 44.55) return "Erebuni";
  return "default";
}

export function isRushHour(now = new Date()): boolean {
  // Yerevan local = UTC+4; rush windows 08:00–10:00 and 17:00–20:00.
  const localHour = (now.getUTCHours() + 4) % 24;
  return (localHour >= 8 && localHour < 10) || (localHour >= 17 && localHour < 20);
}

/**
 * Real driving ETA estimate in minutes. Uses observed fleet segment speeds
 * when enough samples exist; otherwise baseline speed × district rush-hour
 * factor. Distance is great-circle × 1.3 road circuity.
 */
export async function estimateEtaMinutes(input: {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  now?: Date;
}): Promise<{ minutes: number; basedOn: "fleet" | "fallback"; samples: number }> {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(input.toLat - input.fromLat);
  const dLng = rad(input.toLng - input.fromLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(input.fromLat)) * Math.cos(rad(input.toLat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.3;

  const cell = cellKey((input.fromLat + input.toLat) / 2, (input.fromLng + input.toLng) / 2);
  const [seg, congestion] = await Promise.all([
    segmentSpeedKmh(cell),
    congestionRatio(input),
  ]);
  let speedKmh: number;
  let basedOn: "fleet" | "fallback" = "fallback";
  let samples = 0;
  if (seg && seg.samples >= MIN_SEGMENT_SAMPLES) {
    speedKmh = Math.max(6, seg.avg);
    basedOn = "fleet";
    samples = seg.samples;
  } else if (congestion !== null) {
    // Live routing congestion: slower ratio → slower effective speed.
    speedKmh = Math.max(6, BASE_URBAN_SPEED_KMH * 1.6 / congestion);
    samples = 0;
  } else {
    const district = districtFor(input.fromLat, input.fromLng);
    const rush = isRushHour(input.now) ? DISTRICT_RUSH_MULTIPLIERS[district] ?? 0.85 : 1;
    speedKmh = BASE_URBAN_SPEED_KMH * rush;
    samples = seg?.samples ?? 0;
  }
  return { minutes: Math.max(1, Math.round((km / speedKmh) * 60)), basedOn, samples };
}
