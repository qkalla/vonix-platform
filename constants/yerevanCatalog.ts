import type { FoodRestaurant } from "@/services/foodOrders";

const ARMENIA_CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  yerevan: { lat: 40.1792, lng: 44.4991 },
  gyumri: { lat: 40.7894, lng: 43.8475 },
  vanadzor: { lat: 40.8128, lng: 44.4883 },
  dilijan: { lat: 40.741, lng: 44.8636 },
  sevan: { lat: 40.5484, lng: 44.9415 },
  echmiadzin: { lat: 40.1656, lng: 44.2946 },
  vagharshapat: { lat: 40.1656, lng: 44.2946 },
  abovyan: { lat: 40.2739, lng: 44.6339 },
  kapan: { lat: 39.2076, lng: 46.4058 },
  ashtarak: { lat: 40.2991, lng: 44.3621 },
  tsaghkadzor: { lat: 40.5333, lng: 44.7167 },
};

function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export const DEFAULT_AREA_RADIUS_KM = 20;

/**
 * Filters merchants to those within `maxRadiusKm` (default 20 km) of the
 * user's live/selected coordinates (or city name when GPS is unavailable),
 * and sorts closest-first. Never shows stores farther than 20 km away.
 */
export function sortStoresByArea<T extends FoodRestaurant>(
  stores: readonly T[],
  userCoords?: { lat: number; lng: number } | null,
  areaLabel?: string | null,
  maxRadiusKm: number = DEFAULT_AREA_RADIUS_KM,
): T[] {
  const labelLower = (areaLabel ?? "").toLowerCase();

  const distanceForStore = (store: T): number | null => {
    if (typeof store.distanceMeters === "number" && Number.isFinite(store.distanceMeters)) {
      return store.distanceMeters / 1000;
    }
    if (!userCoords) return null;
    const townLower = (store.town ?? "").toLowerCase();
    const coord =
      store.nearestBranch?.location ??
      ARMENIA_CITY_COORDS[townLower] ??
      ARMENIA_CITY_COORDS.yerevan;
    return haversineKm(userCoords, coord);
  };

  const withDistance = stores.map((store) => ({
    store,
    distanceKm: distanceForStore(store),
  }));

  const filtered = withDistance.filter(({ store, distanceKm }) => {
    if (distanceKm !== null) {
      return distanceKm <= maxRadiusKm;
    }
    // When GPS coordinates are not yet resolved, filter by matching city if known
    const townLower = (store.town ?? "").toLowerCase();
    const matchedCity = Object.keys(ARMENIA_CITY_COORDS).find((city) =>
      labelLower.includes(city),
    );
    if (matchedCity) {
      return townLower.includes(matchedCity);
    }
    return true;
  });

  filtered.sort((a, b) => {
    const aTownLower = (a.store.town ?? "").toLowerCase();
    const bTownLower = (b.store.town ?? "").toLowerCase();
    const aLabelMatch = aTownLower.length > 0 && labelLower.includes(aTownLower);
    const bLabelMatch = bTownLower.length > 0 && labelLower.includes(bTownLower);
    if (aLabelMatch !== bLabelMatch) return aLabelMatch ? -1 : 1;

    if (a.distanceKm !== null && b.distanceKm !== null) {
      return a.distanceKm - b.distanceKm;
    }
    return 0;
  });

  return filtered.map(({ store, distanceKm }) =>
    distanceKm !== null && store.distanceMeters === undefined
      ? { ...store, distanceMeters: Math.round(distanceKm * 1000) }
      : store,
  );
}


