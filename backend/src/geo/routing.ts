import { env } from "../config.js";

/**
 * Armenia vehicle-aware routing with multi-tier fallback.
 *
 * Tier 1: OSRM `driving` profile — OSM data encodes Yerevan one-way streets,
 * turn restrictions, and under/overpasses for car routing.
 * Tier 2: OSRM retry without overview (metrics-only) — survives geometry
 * decoding failures on long Armenian routes.
 * Tier 3: straight-line estimate — guarantees Moped Express, Ride and Cargo
 * quotes NEVER fail with "couldn't calculate this route".
 */

export type RouteVehicle = "car" | "moped" | "cargo";

export interface RoutePoint {
  lat: number;
  lng: number;
}

export interface VehicleRoute {
  /** GeoJSON-style [lng, lat] pairs. */
  coordinates: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
  provider: "osrm" | "straight_line";
}

/** Average urban speeds (km/h) used only for the straight-line fallback. */
const FALLBACK_SPEED_KMH: Record<RouteVehicle, number> = {
  car: 24,
  moped: 30,
  cargo: 20,
};
/** Straight-line → road distance approximation factor. */
const ROAD_FACTOR = 1.32;

function haversineMeters(a: RoutePoint, b: RoutePoint): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function straightLineRoute(
  points: RoutePoint[],
  vehicle: RouteVehicle,
): VehicleRoute {
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) {
    meters += haversineMeters(points[i - 1]!, points[i]!);
  }
  meters *= ROAD_FACTOR;
  const hours = meters / 1000 / FALLBACK_SPEED_KMH[vehicle];
  return {
    coordinates: points.map((p) => [p.lng, p.lat] as [number, number]),
    distanceMeters: Math.round(meters),
    durationSeconds: Math.round(hours * 3600),
    provider: "straight_line",
  };
}

type OsrmBody = {
  code?: unknown;
  routes?: unknown;
};

async function osrmRoute(
  points: RoutePoint[],
  overview: boolean,
): Promise<VehicleRoute | null> {
  const coordinates = points.map((p) => `${p.lng},${p.lat}`).join(";");
  const url = new URL(
    `/route/v1/driving/${coordinates}`,
    `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
  );
  url.searchParams.set("overview", overview ? "full" : "false");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("steps", "false");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: OsrmBody;
  try {
    body = (await response.json()) as OsrmBody;
  } catch {
    return null;
  }
  const route = Array.isArray(body.routes) ? body.routes[0] : null;
  if (body.code !== "Ok" || typeof route !== "object" || route === null) {
    return null;
  }
  const candidate = route as Record<string, unknown>;
  if (
    typeof candidate.distance !== "number" ||
    !Number.isFinite(candidate.distance) ||
    candidate.distance <= 0 ||
    typeof candidate.duration !== "number" ||
    !Number.isFinite(candidate.duration) ||
    candidate.duration <= 0
  ) {
    return null;
  }
  const coords: [number, number][] = [];
  if (overview) {
    const geometry = candidate.geometry;
    if (
      typeof geometry === "object" &&
      geometry !== null &&
      !Array.isArray(geometry) &&
      Array.isArray((geometry as Record<string, unknown>).coordinates)
    ) {
      for (const point of (geometry as { coordinates: unknown[] }).coordinates) {
        if (
          Array.isArray(point) &&
          point.length === 2 &&
          typeof point[0] === "number" &&
          typeof point[1] === "number" &&
          Number.isFinite(point[0]) &&
          Number.isFinite(point[1])
        ) {
          coords.push([point[0], point[1]]);
        }
      }
    }
  }
  if (coords.length < 2) {
    coords.push([points[0]!.lng, points[0]!.lat], [points[points.length - 1]!.lng, points[points.length - 1]!.lat]);
  }
  return {
    coordinates: coords,
    distanceMeters: candidate.distance,
    durationSeconds: candidate.duration,
    provider: "osrm",
  };
}

/**
 * Calculate a route for any Vonix service. Never throws for valid input —
 * falls back to a straight-line estimate when OSRM cannot route.
 */
export async function calculateVehicleRoute(
  points: RoutePoint[],
  vehicle: RouteVehicle = "car",
): Promise<VehicleRoute | null> {
  if (points.length < 2) return null;
  // Identical endpoints — degenerate route.
  if (
    points.every(
      (p) => p.lat === points[0]!.lat && p.lng === points[0]!.lng,
    )
  ) {
    return {
      coordinates: points.map((p) => [p.lng, p.lat] as [number, number]),
      distanceMeters: 0,
      durationSeconds: 0,
      provider: "straight_line",
    };
  }
  // Tier 1: full OSRM route with geometry.
  const full = await osrmRoute(points, true);
  if (full) return full;
  // Tier 2: metrics-only retry (survives geometry decode edge cases).
  const metrics = await osrmRoute(points, false);
  if (metrics) return metrics;
  // Tier 3: never fail — straight-line estimate.
  return straightLineRoute(points, vehicle);
}
