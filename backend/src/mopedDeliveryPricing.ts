export const MOPED_BASE_FARE_AMD = 350;
export const MOPED_INCLUDED_DISTANCE_KM = 2;
export const MOPED_PER_KM_AMD = 120;

export function calculateMopedDeliveryFare(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Moped delivery distance must be finite and non-negative.");
  }
  return MOPED_BASE_FARE_AMD +
    Math.ceil(Math.max(0, distanceKm - MOPED_INCLUDED_DISTANCE_KM)) *
      MOPED_PER_KM_AMD;
}
