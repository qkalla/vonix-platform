import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ACTIVE_TRIP_STATUSES,
  isActiveTripSnapshot,
  type ActiveTripSnapshot,
} from "@/services/activeTripStorage";

const STORAGE_KEY = "vonix.passenger.activeRides.v1";

/** Maximum number of concurrent in-flight rides per passenger. */
export const MAX_ACTIVE_RIDES = 5;

export type ActiveRideEntry = ActiveTripSnapshot;

function isActiveRideEntry(value: unknown): value is ActiveRideEntry {
  return (
    isActiveTripSnapshot(value) &&
    ACTIVE_TRIP_STATUSES.includes(value.status)
  );
}

export async function loadActiveRides(): Promise<ActiveRideEntry[]> {
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
  if (!serialized) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isActiveRideEntry);
}

/**
 * Insert or update a ride in the active-rides collection.
 * Returns false when the collection already holds MAX_ACTIVE_RIDES
 * distinct rides and `entry` is a new requestId.
 */
export async function upsertActiveRide(
  entry: ActiveRideEntry,
): Promise<boolean> {
  if (!isActiveRideEntry(entry)) return false;
  const rides = await loadActiveRides();
  const index = rides.findIndex((ride) => ride.requestId === entry.requestId);
  if (index === -1 && rides.length >= MAX_ACTIVE_RIDES) return false;
  const next =
    index === -1
      ? [entry, ...rides]
      : rides.map((ride, i) => (i === index ? entry : ride));
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return true;
}

export async function removeActiveRide(requestId: string): Promise<void> {
  const rides = await loadActiveRides();
  const next = rides.filter((ride) => ride.requestId !== requestId);
  if (next.length === rides.length) return;
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export async function clearActiveRides(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
