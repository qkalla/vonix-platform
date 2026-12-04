import { OrderStatus } from "@prisma/client";
import { prisma } from "../db.js";

/**
 * Dynamic zone demand/supply surge & driver heatmap.
 *
 * Partitions Yerevan into ~500 m grid cells. Every EVAL_INTERVAL_MS the
 * evaluator counts online drivers and unassigned orders per cell, derives a
 * demand ratio, and publishes a bounded surge multiplier plus a heat level
 * (0–4) readable by /admin/operations and the Vonix Business driver app.
 * Bounds come from AppRemoteConfig.surgeMinMultiplier/surgeMaxMultiplier.
 */

export const SURGE_EVAL_INTERVAL_MS = 30_000;
const CELL_DEGREES = 0.0045; // ≈ 500 m
/** Republic of Armenia coverage (all marzes), not just Yerevan. */
const ARMENIA_BOUNDS = {
  minLat: 38.84,
  maxLat: 41.3,
  minLng: 43.44,
  maxLng: 46.63,
};
/** Hard anti-Yandex cap: surge can never exceed 1.25×, default peak 1.15×. */
export const HARD_SURGE_CAP = 1.25;
export const PEAK_SURGE_TARGET = 1.15;

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

export type ZoneSurge = {
  cell: string;
  centerLat: number;
  centerLng: number;
  onlineDrivers: number;
  openDemand: number;
  demandRatio: number;
  multiplier: number;
  heat: HeatLevel;
};

const zones = new Map<string, ZoneSurge>();
let lastEvalAt: Date | null = null;

function cellKey(lat: number, lng: number): string {
  return `${Math.floor(lat / CELL_DEGREES)}:${Math.floor(lng / CELL_DEGREES)}`;
}

function cellCenter(cell: string): { lat: number; lng: number } {
  const [a, b] = cell.split(":").map(Number);
  return {
    lat: ((a ?? 0) + 0.5) * CELL_DEGREES,
    lng: ((b ?? 0) + 0.5) * CELL_DEGREES,
  };
}

async function surgeBounds(): Promise<{ min: number; max: number }> {
  try {
    const cfg = await prisma.appRemoteConfig.findUnique({
      where: { id: "global" },
      select: { surgeMinMultiplier: true, surgeMaxMultiplier: true },
    });
    const min = cfg?.surgeMinMultiplier ?? 1;
    const rawMax = cfg?.surgeMaxMultiplier ?? PEAK_SURGE_TARGET;
    // Never allow configured bounds to exceed the hard anti-Yandex cap.
    const max = Math.min(Math.max(rawMax, min), HARD_SURGE_CAP);
    return { min: Math.min(Math.max(min, 1), HARD_SURGE_CAP), max };
  } catch {
    return { min: 1, max: PEAK_SURGE_TARGET };
  }
}

export function heatFor(ratio: number): HeatLevel {
  if (ratio >= 3) return 4;
  if (ratio >= 2) return 3;
  if (ratio >= 1.2) return 2;
  if (ratio >= 0.8) return 1;
  return 0;
}

export async function evaluateSurgeZones(now = new Date()): Promise<ZoneSurge[]> {
  const [drivers, orders, bounds] = await Promise.all([
    prisma.driverProfile.findMany({
      where: { isOnline: true, latitude: { not: null }, longitude: { not: null } },
      select: { latitude: true, longitude: true },
      take: 5_000,
    }),
    prisma.order.findMany({
      where: {
        driverProfileId: null,
        status: { in: [OrderStatus.REQUESTED, OrderStatus.PAYMENT_FAILED_PENDING_RETRY] },
      },
      select: { pickupLatitude: true, pickupLongitude: true },
      take: 5_000,
    }),
    surgeBounds(),
  ]);

  const next = new Map<string, { drivers: number; demand: number; latSum: number; lngSum: number; n: number }>();
  const bump = (lat: number | null, lng: number | null, kind: "drivers" | "demand") => {
    if (lat === null || lng === null) return;
    if (lat < ARMENIA_BOUNDS.minLat || lat > ARMENIA_BOUNDS.maxLat ||
        lng < ARMENIA_BOUNDS.minLng || lng > ARMENIA_BOUNDS.maxLng) return;
    const key = cellKey(lat, lng);
    let cell = next.get(key);
    if (!cell) {
      cell = { drivers: 0, demand: 0, latSum: 0, lngSum: 0, n: 0 };
      next.set(key, cell);
    }
    if (kind === "drivers") cell.drivers += 1;
    else cell.demand += 1;
    cell.latSum += lat;
    cell.lngSum += lng;
    cell.n += 1;
  };
  for (const d of drivers) {
    bump(d.latitude === null ? null : Number(d.latitude), d.longitude === null ? null : Number(d.longitude), "drivers");
  }
  for (const o of orders) bump(Number(o.pickupLatitude), Number(o.pickupLongitude), "demand");

  const result: ZoneSurge[] = [];
  for (const [cell, c] of next) {
    const ratio = c.demand / Math.max(1, c.drivers);
    const multiplier =
      ratio <= 1
        ? 1
        : Math.min(bounds.max, Math.max(bounds.min, 1 + (ratio - 1) * 0.4));
    const center = cellCenter(cell);
    result.push({
      cell,
      centerLat: c.n ? c.latSum / c.n : center.lat,
      centerLng: c.n ? c.lngSum / c.n : center.lng,
      onlineDrivers: c.drivers,
      openDemand: c.demand,
      demandRatio: Math.round(ratio * 100) / 100,
      multiplier: Math.round(multiplier * 100) / 100,
      heat: heatFor(ratio),
    });
  }
  zones.clear();
  for (const z of result) zones.set(z.cell, z);
  lastEvalAt = now;
  return result;
}

export function getSurgeSnapshot(): { evaluatedAt: string | null; zones: ZoneSurge[] } {
  return { evaluatedAt: lastEvalAt?.toISOString() ?? null, zones: [...zones.values()] };
}

export function startSurgeEvaluator(): () => void {
  const timer = setInterval(() => {
    void evaluateSurgeZones().catch(() => undefined);
  }, SURGE_EVAL_INTERVAL_MS);
  timer.unref?.();
  void evaluateSurgeZones().catch(() => undefined);
  return () => clearInterval(timer);
}
