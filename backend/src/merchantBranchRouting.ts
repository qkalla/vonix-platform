export type MerchantCoordinate = {
  latitude: number | string | { toNumber(): number };
  longitude: number | string | { toNumber(): number };
};

export function haversineDistanceKm(
  first: { lat: number; lng: number },
  second: { lat: number; lng: number },
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDifference = radians(second.lat - first.lat);
  const longitudeDifference = radians(second.lng - first.lng);
  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6_371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export function selectNearestMerchantBranch<T extends MerchantCoordinate>(
  destination: { lat: number; lng: number },
  branches: readonly T[],
): { branch: T; distanceKm: number } {
  if (!branches.length) {
    throw new Error("At least one active merchant branch is required.");
  }
  const nearest = branches
    .map((branch) => ({
      branch,
      distanceKm: haversineDistanceKm(destination, {
        lat: Number(branch.latitude),
        lng: Number(branch.longitude),
      }),
    }))
    .sort((left, right) => left.distanceKm - right.distanceKm)[0];
  if (!nearest || !Number.isFinite(nearest.distanceKm)) {
    throw new Error("Merchant branch coordinates must be finite.");
  }
  return nearest;
}
