import { ApiError } from "../errors.js";

export type ServiceAreaPoint = { lat: number; lng: number };

export const ACTIVE_SERVICE_REGIONS = [
  {
    id: "yerevan",
    name: "Yerevan",
    center: { lat: 40.1792, lng: 44.4991 },
    radiusKm: 20,
  },
  {
    id: "gyumri",
    name: "Gyumri",
    center: { lat: 40.7894, lng: 43.8475 },
    radiusKm: 12,
  },
  {
    id: "dilijan",
    name: "Dilijan",
    center: { lat: 40.741, lng: 44.8636 },
    radiusKm: 10,
  },
  {
    id: "sevan",
    name: "Sevan",
    center: { lat: 40.5484, lng: 44.9482 },
    radiusKm: 12,
  },
] as const;

export type ActiveServiceRegion = (typeof ACTIVE_SERVICE_REGIONS)[number];

export function distanceBetweenPointsKm(
  first: ServiceAreaPoint,
  second: ServiceAreaPoint,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.lat - first.lat);
  const longitudeDelta = radians(second.lng - first.lng);
  const arc =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

export function serviceRegionForPoint(
  point: ServiceAreaPoint,
): ActiveServiceRegion | null {
  if (
    !Number.isFinite(point.lat) ||
    point.lat < -90 ||
    point.lat > 90 ||
    !Number.isFinite(point.lng) ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    return null;
  }
  return (
    ACTIVE_SERVICE_REGIONS.find(
      (region) =>
        distanceBetweenPointsKm(point, region.center) <= region.radiusKm,
    ) ?? null
  );
}

export function assertPointsInActiveServiceRegions(
  points: readonly ServiceAreaPoint[],
): void {
  if (points.some((point) => !serviceRegionForPoint(point))) {
    throw new ApiError(
      422,
      "OUT_OF_SERVICE_AREA",
      "Soon we will arrive in your area.",
      { status: "OUT_OF_SERVICE_AREA" },
    );
  }
}
