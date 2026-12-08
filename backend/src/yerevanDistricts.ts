import { haversineDistanceKm } from "./merchantBranchRouting.js";

/**
 * Yerevan administrative districts (Yerevan town communities).
 * Coordinates are approximate district centroids; detection picks the
 * nearest centroid — accurate enough for Yerevan's compact districts and
 * cheap enough to run on every branch save without a spatial dataset.
 */
const YEREVAN_DISTRICTS: ReadonlyArray<{ name: string; lat: number; lng: number }> = [
  { name: "Kentron", lat: 40.1792, lng: 44.5155 },
  { name: "Erebuni", lat: 40.1640, lng: 44.5450 },
  { name: "Arabkir", lat: 40.2220, lng: 44.5050 },
  { name: "Malatia-Sebastia", lat: 40.1380, lng: 44.4350 },
  { name: "Kanaker-Zeytun", lat: 40.2080, lng: 44.4680 },
  { name: "Shengavit", lat: 40.1360, lng: 44.5050 },
  { name: "Nor Nork", lat: 40.1980, lng: 44.5780 },
  { name: "Ajapnyak", lat: 40.2280, lng: 44.4880 },
  { name: "Davtashen", lat: 40.2360, lng: 44.5280 },
  { name: "Avan", lat: 40.2640, lng: 44.5620 },
  { name: "Nubarashen", lat: 40.0880, lng: 44.5650 },
];

const YEREVAN_BOUNDS = {
  minLat: 40.05,
  maxLat: 40.30,
  minLng: 44.30,
  maxLng: 44.70,
};

export function isYerevanCoordinate(lat: number, lng: number): boolean {
  return (
    lat >= YEREVAN_BOUNDS.minLat &&
    lat <= YEREVAN_BOUNDS.maxLat &&
    lng >= YEREVAN_BOUNDS.minLng &&
    lng <= YEREVAN_BOUNDS.maxLng
  );
}

export function detectYerevanDistrict(
  lat: number,
  lng: number,
): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isYerevanCoordinate(lat, lng)) {
    return null;
  }
  let best: { name: string; distanceKm: number } | null = null;
  for (const district of YEREVAN_DISTRICTS) {
    const distanceKm = haversineDistanceKm({ lat, lng }, district);
    if (!best || distanceKm < best.distanceKm) {
      best = { name: district.name, distanceKm };
    }
  }
  return best?.name ?? null;
}
