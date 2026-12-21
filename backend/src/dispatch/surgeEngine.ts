import { OrderStatus } from "@prisma/client";
import { prisma } from "../db.js";
import { clampStrictSurge } from "../pricing.js";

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
const YEREVAN_BOUNDS = {
  minLat: 40.14,
  maxLat: 40.23,
  minLng: 44.45,
  maxLng: 44.60,
};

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
    const max = Math.max(min, cfg?.surgeMaxMultiplier ?? 2.5);
    return { min: Math.min(Math.max(min, 1), 3), max: Math.min(Math.max(max, min), 3) };
  } catch {
    return { min: 1, max: 2.5 };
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
    if (lat < YEREVAN_BOUNDS.minLat || lat > YEREVAN_BOUNDS.maxLat ||
        lng < YEREVAN_BOUNDS.minLng || lng > YEREVAN_BOUNDS.maxLng) return;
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
    const rawMultiplier =
      ratio <= 1
        ? 1
        : Math.min(bounds.max, Math.max(bounds.min, 1 + (ratio - 1) * 0.4));
    // Balanced, capped dynamic pricing: never exceed the strict 1.45x ceiling
    // even if OPS configured a higher surgeMaxMultiplier.
    const multiplier = clampStrictSurge(rawMultiplier);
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

const SURGE_SNAPSHOT_TTL_MS = 45_000;
let surgeCacheExpiresAt = 0;
let surgeInflight: Promise<void> | null = null;

/**
 * On-demand surge computation: callers get the last snapshot immediately and a
 * single shared refresh runs at most once per SURGE_SNAPSHOT_TTL_MS, so there
 * is no background interval burning Neon queries while idle.
 */
export async function getFreshSurgeSnapshot(): Promise<{
  evaluatedAt: string | null;
  zones: ZoneSurge[];
}> {
  if (Date.now() >= surgeCacheExpiresAt) {
    if (!surgeInflight) {
      surgeInflight = evaluateSurgeZones()
        .then(() => {
          surgeCacheExpiresAt = Date.now() + SURGE_SNAPSHOT_TTL_MS;
        })
        .catch(() => undefined)
        .finally(() => {
          surgeInflight = null;
        });
    }
    await surgeInflight;
  }
  return getSurgeSnapshot();
}
