import AsyncStorage from "@react-native-async-storage/async-storage";
import type { VonixPlace } from "@/type";

const SAVED_PLACES_KEY = "vonix.passenger.savedPlaces";

export type SavedPlace = {
  id: string;
  label: string;
  place: VonixPlace;
};

function validPlace(value: unknown): value is SavedPlace {
  if (typeof value !== "object" || value === null) return false;
  const saved = value as Partial<SavedPlace>;
  const coordinate = saved.place?.location;
  return (
    typeof saved.id === "string" &&
    typeof saved.label === "string" &&
    saved.label.trim().length > 0 &&
    typeof saved.place?.description === "string" &&
    typeof coordinate?.lat === "number" &&
    Number.isFinite(coordinate.lat) &&
    coordinate.lat >= -90 &&
    coordinate.lat <= 90 &&
    typeof coordinate.lng === "number" &&
    Number.isFinite(coordinate.lng) &&
    coordinate.lng >= -180 &&
    coordinate.lng <= 180
  );
}

export async function getSavedPlaces(): Promise<SavedPlace[]> {
  const serialized = await AsyncStorage.getItem(SAVED_PLACES_KEY);
  if (!serialized) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Saved places could not be read. Remove the damaged entries and try again.");
  }
  if (!Array.isArray(parsed) || !parsed.every(validPlace)) {
    throw new Error("Saved places could not be read. Remove the damaged entries and try again.");
  }
  return parsed;
}

export async function savePlace(
  label: string,
  place: VonixPlace
): Promise<SavedPlace[]> {
  const normalizedLabel = label.trim();
  if (!normalizedLabel || normalizedLabel.length > 32) {
    throw new Error("Enter a saved-place name up to 32 characters.");
  }
  const current = await getSavedPlaces();
  const next: SavedPlace[] = [
    {
      id: normalizedLabel.toLowerCase(),
      label: normalizedLabel,
      place,
    },
    ...current.filter(
      (item) => item.label.toLowerCase() !== normalizedLabel.toLowerCase()
    ),
  ].slice(0, 8);
  await AsyncStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(next));
  return next;
}

export async function removeSavedPlace(id: string): Promise<SavedPlace[]> {
  const next = (await getSavedPlaces()).filter((item) => item.id !== id);
  await AsyncStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(next));
  return next;
}

export async function renameSavedPlace(
  id: string,
  label: string
): Promise<SavedPlace[]> {
  const normalizedLabel = label.trim();
  if (!normalizedLabel || normalizedLabel.length > 32) {
    throw new Error("Enter a saved-place name up to 32 characters.");
  }
  const current = await getSavedPlaces();
  if (
    current.some(
      (item) =>
        item.id !== id &&
        item.label.toLowerCase() === normalizedLabel.toLowerCase()
    )
  ) {
    throw new Error("A saved place already uses that name.");
  }
  const updated = current.map((item) =>
    item.id === id
      ? {
          ...item,
          id: normalizedLabel.toLowerCase(),
          label: normalizedLabel,
        }
      : item
  );
  await AsyncStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(updated));
  return updated;
}
