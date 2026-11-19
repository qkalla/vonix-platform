import AsyncStorage from "@react-native-async-storage/async-storage";
import type { TripHistoryItem } from "@/type";

const STORAGE_KEY = "vonix.passenger.tripHistory";
const MAX_TRIPS = 20;

function isTripHistoryItem(value: unknown): value is TripHistoryItem {
  if (typeof value !== "object" || value === null) return false;
  const trip = value as Partial<TripHistoryItem>;
  const validPlace = (place: unknown) => {
    if (typeof place !== "object" || place === null) return false;
    const candidate = place as TripHistoryItem["origin"];
    return (
      typeof candidate.description === "string" &&
      candidate.description.trim().length > 0 &&
      Number.isFinite(candidate.location?.lat) &&
      candidate.location.lat >= -90 &&
      candidate.location.lat <= 90 &&
      Number.isFinite(candidate.location?.lng) &&
      candidate.location.lng >= -180 &&
      candidate.location.lng <= 180
    );
  };
  return (
    typeof trip.requestId === "string" &&
    trip.requestId.length > 0 &&
    trip.status === "completed" &&
    (trip.service === "taxi" ||
      trip.service === "moped" ||
      trip.service === "cargo") &&
    validPlace(trip.origin) &&
    validPlace(trip.destination) &&
    typeof trip.fareAmd === "number" &&
    Number.isSafeInteger(trip.fareAmd) &&
    trip.fareAmd >= 0 &&
    typeof trip.completedAt === "string" &&
    Number.isFinite(Date.parse(trip.completedAt))
  );
}

export async function loadStoredTripHistory(): Promise<TripHistoryItem[]> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return [];
  const value: unknown = JSON.parse(serialized);
  if (!Array.isArray(value) || !value.every(isTripHistoryItem)) {
    throw new Error("Stored trip history has an invalid format.");
  }
  return value.slice(0, MAX_TRIPS);
}

export async function saveStoredTripHistory(
  trips: readonly TripHistoryItem[],
): Promise<void> {
  const recent = [...trips]
    .filter(isTripHistoryItem)
    .sort(
      (left, right) =>
        Date.parse(right.completedAt) - Date.parse(left.completedAt),
    )
    .slice(0, MAX_TRIPS);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(recent));
}
