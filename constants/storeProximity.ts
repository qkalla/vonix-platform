import type { FoodRestaurant } from "@/services/foodOrders";

function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Uses backend-calculated distance when available, otherwise sorts by actual
 * customer-to-branch distance. Without coordinates, it preserves API order.
 */
export function sortStoresByDistance<T extends FoodRestaurant>(
  stores: readonly T[],
  userCoords?: { lat: number; lng: number } | null,
): T[] {
  const withDistance = stores.map((store, index) => {
    const distanceMeters =
      typeof store.distanceMeters === "number" &&
      Number.isFinite(store.distanceMeters)
        ? store.distanceMeters
        : userCoords && store.nearestBranch?.location
          ? haversineMeters(userCoords, store.nearestBranch.location)
          : null;
    return { store, index, distanceMeters };
  });

  withDistance.sort((a, b) => {
    if (a.distanceMeters === null && b.distanceMeters === null) {
      return a.index - b.index;
    }
    if (a.distanceMeters === null) return 1;
    if (b.distanceMeters === null) return -1;
    return a.distanceMeters - b.distanceMeters;
  });

  return withDistance.map(({ store, distanceMeters }) =>
    distanceMeters !== null && store.distanceMeters === undefined
      ? { ...store, distanceMeters: Math.round(distanceMeters) }
      : store,
  );
}
