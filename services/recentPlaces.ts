import AsyncStorage from "@react-native-async-storage/async-storage";
import type { VonixPlace } from "@/type";

const RECENT_PLACES_KEY = "vonix.passenger.recentPlaces";
const MAX_RECENT_PLACES = 8;

export type RecentPlace = {
  id: string;
  label: string;
  place: VonixPlace;
};

function isRecentPlace(value: unknown): value is RecentPlace {
  if (typeof value !== "object" || value === null) return false;
  const recent = value as Partial<RecentPlace>;
  const point = recent.place?.location;
  return (
    typeof recent.id === "string" &&
    typeof recent.label === "string" &&
    recent.label.trim().length > 0 &&
    typeof recent.place?.description === "string" &&
    typeof point?.lat === "number" &&
    Number.isFinite(point.lat) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lng) &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

function placeId(place: VonixPlace): string {
  return `${place.location.lat.toFixed(5)},${place.location.lng.toFixed(5)}`;
}

export async function getRecentPlaces(): Promise<RecentPlace[]> {
  const serialized = await AsyncStorage.getItem(RECENT_PLACES_KEY);
  if (!serialized) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Recent locations could not be read.");
  }
  if (!Array.isArray(parsed) || !parsed.every(isRecentPlace)) {
    throw new Error("Recent locations could not be read.");
  }
  return parsed.slice(0, MAX_RECENT_PLACES);
}

export async function rememberRecentPlace(
  label: string,
  place: VonixPlace,
): Promise<RecentPlace[]> {
  const normalizedLabel = label.trim();
  if (!normalizedLabel) {
    throw new Error("A recent location needs a readable name.");
  }
  const id = placeId(place);
  const current = await getRecentPlaces();
  const next = [
    { id, label: normalizedLabel, place },
    ...current.filter((entry) => entry.id !== id),
  ].slice(0, MAX_RECENT_PLACES);
  await AsyncStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
  return next;
}
