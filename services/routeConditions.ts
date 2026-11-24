import { Theme } from "@/constants/Theme";
import { api } from "@/services/api";
import type { Coordinate } from "@/type";
import type { RouteSegment } from "@/components/map/VonixRoute";

export type RouteConditionPoint = {
  lat: number;
  lng: number;
  h3Cell: string;
  weather: string;
  traffic: string;
  speedRatio: number | null;
};

const SAMPLE_SPACING_METERS = 350;
const MAX_SAMPLES = 60;

function segmentDistanceMeters(a: Coordinate, b: Coordinate): number {
  const radians = (d: number) => (d * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Sample a route polyline at ~350m spacing (capped at 60 points) and return
 * the sampled coordinates plus their index in the original polyline, so
 * conditions can be projected back onto every original road vertex.
 */
export function sampleRouteCoordinates(
  coordinates: Coordinate[],
  spacingMeters = SAMPLE_SPACING_METERS,
): { coordinate: Coordinate; sourceIndex: number }[] {
  if (coordinates.length <= 2) {
    return coordinates.map((coordinate, sourceIndex) => ({
      coordinate,
      sourceIndex,
    }));
  }
  const sampled: { coordinate: Coordinate; sourceIndex: number }[] = [
    { coordinate: coordinates[0], sourceIndex: 0 },
  ];
  let accumulated = 0;
  for (let i = 1; i < coordinates.length; i += 1) {
    accumulated += segmentDistanceMeters(coordinates[i - 1], coordinates[i]);
    if (accumulated >= spacingMeters) {
      sampled.push({ coordinate: coordinates[i], sourceIndex: i });
      accumulated = 0;
    }
  }
  const lastIndex = coordinates.length - 1;
  if (sampled[sampled.length - 1].sourceIndex !== lastIndex) {
    sampled.push({ coordinate: coordinates[lastIndex], sourceIndex: lastIndex });
  }
  if (sampled.length <= MAX_SAMPLES) return sampled;
  const step = Math.ceil(sampled.length / MAX_SAMPLES);
  const decimated = sampled.filter((_, index) => index % step === 0);
  if (decimated[decimated.length - 1].sourceIndex !== lastIndex) {
    decimated.push(sampled[sampled.length - 1]);
  }
  return decimated;
}

function conditionColor(point: RouteConditionPoint | undefined): string {
  if (!point) return Theme.brand.blue; // Vonix blue — no data fallback
  if (point.traffic === "heavy" || point.weather === "snow") return "#EF4444";
  if (point.traffic === "moderate" || point.weather === "heavy_rain") {
    return "#F59E0B";
  }
  if (point.traffic === "none" && point.weather === "clear") return "#22C55E";
  if (point.speedRatio !== null && point.speedRatio < 0.8) return "#F59E0B";
  return Theme.brand.blue;
}

/**
 * Fetch per-cell conditions for a route and return one color per ORIGINAL
 * polyline vertex. Colors are projected from the ~350m samples onto the full
 * geometry by nearest along-route distance, so the rendered line keeps every
 * road vertex — never a decimated chord across blocks.
 */
export async function colorRouteCoordinates(
  coordinates: Coordinate[],
  signal?: AbortSignal,
): Promise<string[] | null> {
  if (coordinates.length < 2) return null;
  const samples = sampleRouteCoordinates(coordinates);
  try {
    const response = await api.post<{ points: RouteConditionPoint[] }>(
      "/geo/conditions/batch",
      { points: samples.map(({ coordinate }) => [coordinate.lat, coordinate.lng]) },
      { signal },
    );
    const byKey = new Map(
      response.points.map((point) => [`${point.lat},${point.lng}`, point]),
    );
    const sampleColors = samples.map(({ coordinate }) =>
      conditionColor(byKey.get(`${coordinate.lat},${coordinate.lng}`)),
    );

    // Cumulative along-route distance for original vertices and samples.
    const cum: number[] = [0];
    for (let i = 1; i < coordinates.length; i += 1) {
      cum.push(cum[i - 1] + segmentDistanceMeters(coordinates[i - 1], coordinates[i]));
    }
    const sampleCum = samples.map(({ sourceIndex }) => cum[sourceIndex]);

    // Each original vertex takes the color of the nearest sample by arc length.
    let sampleCursor = 0;
    return coordinates.map((_, index) => {
      const distance = cum[index];
      while (
        sampleCursor < sampleCum.length - 2 &&
        Math.abs(sampleCum[sampleCursor + 1] - distance) <
          Math.abs(sampleCum[sampleCursor] - distance)
      ) {
        sampleCursor += 1;
      }
      return sampleColors[sampleCursor];
    });
  } catch {
    return null;
  }
}

/**
 * Build maximal same-color LineString runs from a coordinate list plus a
 * parallel per-vertex color array. Preserves every vertex of the input
 * polyline, so roads, roundabouts and ramps are drawn exactly.
 */
export function segmentsFromColors(
  coordinates: Coordinate[],
  colors: string[],
): RouteSegment[] {
  const segments: RouteSegment[] = [];
  let current: RouteSegment | null = null;
  for (let i = 0; i < coordinates.length; i += 1) {
    const color = colors[i] ?? Theme.brand.blue;
    if (current && current.color === color) {
      current.coordinates.push(coordinates[i]);
    } else {
      if (current) segments.push(current);
      current = { coordinates: [coordinates[i]], color };
    }
  }
  // A segment needs >= 2 points to render.
  return segments.filter((segment) => segment.coordinates.length >= 2);
}

/**
 * @deprecated Use colorRouteCoordinates + segmentsFromColors so the full
 * road geometry is preserved. Kept for compatibility.
 */
export async function trafficColoredSegments(
  coordinates: Coordinate[],
  signal?: AbortSignal,
): Promise<RouteSegment[] | null> {
  const colors = await colorRouteCoordinates(coordinates, signal);
  if (!colors) return null;
  const segments = segmentsFromColors(coordinates, colors);
  return segments.length > 0 ? segments : null;
}
