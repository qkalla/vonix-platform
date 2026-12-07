import AsyncStorage from "@react-native-async-storage/async-storage";
import type { FareTier, ServiceType, VonixPlace } from "@/type";

const STORAGE_KEY = "vonix.passenger.activeTrip";
const ORDER_ID_PATTERN =
  /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type ActiveTripStatus =
  | "matching"
  | "driver_assigned"
  | "en_route"
  | "in_progress";

export const ACTIVE_TRIP_STATUSES: readonly ActiveTripStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
];

export type ActiveTripSnapshot = {
  requestId: string;
  status: ActiveTripStatus;
  service: ServiceType;
  origin: VonixPlace;
  destination: VonixPlace;
  startedAt: string;
  quoteId?: string;
  fareAmd?: number;
  fareTier?: FareTier;
  etaAt?: string;
  routeDurationSeconds?: number;
};

function isPlace(value: unknown): value is VonixPlace {
  if (typeof value !== "object" || value === null) return false;
  const place = value as Partial<VonixPlace>;
  return (
    typeof place.description === "string" &&
    place.description.trim().length > 0 &&
    typeof place.location?.lat === "number" &&
    Number.isFinite(place.location.lat) &&
    place.location.lat >= -90 &&
    place.location.lat <= 90 &&
    typeof place.location.lng === "number" &&
    Number.isFinite(place.location.lng) &&
    place.location.lng >= -180 &&
    place.location.lng <= 180
  );
}

export function isActiveTripSnapshot(value: unknown): value is ActiveTripSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Partial<ActiveTripSnapshot>;
  return (
    typeof snapshot.requestId === "string" &&
    ORDER_ID_PATTERN.test(snapshot.requestId) &&
    typeof snapshot.status === "string" &&
    ACTIVE_TRIP_STATUSES.includes(snapshot.status as ActiveTripStatus) &&
    (snapshot.service === "taxi" ||
      snapshot.service === "moped" ||
      snapshot.service === "cargo") &&
    isPlace(snapshot.origin) &&
    isPlace(snapshot.destination) &&
    typeof snapshot.startedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.startedAt)) &&
    (snapshot.quoteId === undefined ||
      (typeof snapshot.quoteId === "string" &&
        snapshot.quoteId.trim().length > 0 &&
        snapshot.quoteId.length <= 200)) &&
    (snapshot.fareAmd === undefined ||
      (typeof snapshot.fareAmd === "number" &&
        Number.isSafeInteger(snapshot.fareAmd) &&
        snapshot.fareAmd > 0)) &&
    (snapshot.fareTier === undefined ||
      snapshot.fareTier === "start" ||
      snapshot.fareTier === "comfort" ||
      snapshot.fareTier === "comfort_plus" ||
      snapshot.fareTier === "electro" ||
      snapshot.fareTier === "multi_place" ||
      snapshot.fareTier === "business") &&
    (snapshot.etaAt === undefined ||
      (typeof snapshot.etaAt === "string" &&
        Number.isFinite(Date.parse(snapshot.etaAt)))) &&
    (snapshot.routeDurationSeconds === undefined ||
      (typeof snapshot.routeDurationSeconds === "number" &&
        Number.isFinite(snapshot.routeDurationSeconds) &&
        snapshot.routeDurationSeconds >= 0 &&
        snapshot.routeDurationSeconds <= 86_400))
  );
}

export async function loadActiveTripSnapshot(): Promise<ActiveTripSnapshot | null> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return null;
  const value: unknown = JSON.parse(serialized);
  if (!isActiveTripSnapshot(value)) {
    throw new Error("Stored active trip has an invalid format.");
  }
  return value;
}

export async function saveActiveTripSnapshot(
  snapshot: ActiveTripSnapshot | null,
): Promise<void> {
  if (snapshot === null) {
    await AsyncStorage.removeItem(STORAGE_KEY);
    return;
  }
  if (!isActiveTripSnapshot(snapshot)) {
    throw new Error("Cannot persist an invalid active trip.");
  }
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
}
