import type { Coordinate, TrafficSegment } from "@/type";
import type { RouteSegment } from "@/components/map/VonixRoute";

export const TRAFFIC_COLORS = {
  low: "#10B981",
  moderate: "#F59E0B",
  heavy: "#EF4444",
} as const;

export const ROUTE_FALLBACK_COLOR = "#32BB78";

/** Parses persisted `[lng, lat][]` route geometry (Order.routeCoordinates). */
export function toCoordinates(value: unknown): Coordinate[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isCoordinatePair)
    .map(([lng, lat]) => ({ lng, lat }));
}

function isCoordinatePair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  );
}

/**
 * Converts backend `/quote` + `/tracking` traffic segments
 * (`{ coords: [lng, lat][], congestion }`) into cased polylines the map can
 * render with emerald/amber/crimson coloring. Malformed entries are dropped;
 * an empty result means callers should fall back to the flat route line.
 */
export function toRouteSegments(
  segments: TrafficSegment[] | null | undefined,
): RouteSegment[] {
  if (!Array.isArray(segments)) return [];
  return segments.flatMap((segment) => {
    if (!segment || !Array.isArray(segment.coords)) return [];
    const coordinates: Coordinate[] = segment.coords
      .filter(isCoordinatePair)
      .map(([lng, lat]) => ({ lng, lat }));
    if (coordinates.length < 2) return [];
    const color =
      segment.congestion === "moderate"
        ? TRAFFIC_COLORS.moderate
        : segment.congestion === "heavy"
          ? TRAFFIC_COLORS.heavy
          : TRAFFIC_COLORS.low;
    return [{ coordinates, color }];
  });
}
