import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, getApiAccessToken } from "@/services/api";
import { queryCache } from "@/services/queryCache";
import type { VonixPlace } from "@/type";

const SAVED_PLACES_KEY = "vonix.passenger.savedPlaces";
const CACHE_KEY = "queryCache:savedPlaces";

import { getAuthState, isPersistedSignedOut } from "@/services/authState";
import { AuthRequiredError, requireSignIn } from "@/services/authGuard";

export type SavedPlace = {
  id: string;
  label: string;
  place: VonixPlace;
};

type RemoteAddress = {
  id: string;
  label: string;
  description: string;
  lat: number;
  lng: number;
};

function remoteToSavedPlace(address: RemoteAddress): SavedPlace {
  return {
    id: address.id,
    label: address.label,
    place: {
      description: address.description,
      location: { lat: address.lat, lng: address.lng },
    },
  };
}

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

async function readLocalPlaces(): Promise<SavedPlace[]> {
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

async function writeLocalPlaces(places: SavedPlace[]): Promise<void> {
  await AsyncStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(places));
}

async function fetchRemotePlaces(): Promise<SavedPlace[] | null> {
  try {
    // Strict gate: never hit /addresses unless signed in with a live access
    // token. A logged-out or token-less client must never issue this request,
    // which eliminates the 401 retry loop entirely.
    if (await isPersistedSignedOut()) return null;
    const auth = getAuthState();
    const token = await getApiAccessToken().catch(() => null);
    if (auth.status !== "signedIn" || !token) return null;
    const data = await api.get<{ addresses?: RemoteAddress[] } | null>("/addresses");
    const addresses = Array.isArray(data?.addresses) ? data.addresses : [];
    return addresses
      .filter(
        (address) =>
          typeof address?.id === "string" &&
          typeof address?.label === "string" &&
          typeof address?.lat === "number" &&
          Number.isFinite(address.lat) &&
          typeof address?.lng === "number" &&
          Number.isFinite(address.lng),
      )
      .map(remoteToSavedPlace);
  } catch {
    return null;
  }
}

/**
 * Hard guest auth gate: when no access token exists, never hit the network.
 * Return the local cached list (possibly empty) immediately with zero network
 * requests. Never retry on 401 for guests.
 */
export async function getSavedPlaces(): Promise<SavedPlace[]> {
  // Try SWR cache first (in-memory + persisted).
  const cached = queryCache.get<SavedPlace[]>(CACHE_KEY);
  if (cached) return cached;

  return queryCache.getOrFetch<SavedPlace[]>(CACHE_KEY, async () => {
    const remote = await fetchRemotePlaces();
    if (remote) {
      let local: SavedPlace[] = [];
      try {
        local = await readLocalPlaces();
      } catch {
        local = [];
      }
      const remoteIds = new Set(remote.map((item) => item.id));
      const merged = [
        ...remote,
        ...local.filter((item) => !remoteIds.has(item.id)),
      ];
      await writeLocalPlaces(merged).catch(() => undefined);
      return merged;
    }
    return readLocalPlaces();
  }, { ttlMs: 60_000 });
}

export async function savePlace(
  label: string,
  place: VonixPlace
): Promise<SavedPlace[]> {
  // Guest gate: if not signed in, persist locally only — never hit the network.
  const { isPersistedSignedOut } = await import("@/services/authState");
  if (await isPersistedSignedOut()) {
    const current = await readLocalPlaces();
    const normalizedLabel = label.trim();
    if (!normalizedLabel || normalizedLabel.length > 32) {
      throw new Error("Enter a saved-place name up to 32 characters.");
    }
    const lat = place.location?.lat;
    const lng = place.location?.lng;
    if (
      typeof lat !== "number" ||
      !Number.isFinite(lat) ||
      typeof lng !== "number" ||
      !Number.isFinite(lng)
    ) {
      throw new Error("This place has no valid coordinates.");
    }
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
    await writeLocalPlaces(next);
    queryCache.set<SavedPlace[]>(CACHE_KEY, next);
    return next;
  }

  if (!(await requireSignIn({ type: "savedPlace", returnTo: "/search" }))) {
    throw new AuthRequiredError();
  }
  const normalizedLabel = label.trim();
  if (!normalizedLabel || normalizedLabel.length > 32) {
    throw new Error("Enter a saved-place name up to 32 characters.");
  }
  const lat = place.location?.lat;
  const lng = place.location?.lng;
  if (
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    typeof lng !== "number" ||
    !Number.isFinite(lng)
  ) {
    throw new Error("This place has no valid coordinates.");
  }

  try {
    const data = await api.post<{ address?: RemoteAddress }>("/addresses", {
      label: normalizedLabel,
      description: (place.description ?? "").slice(0, 300),
      lat,
      lng,
    });
    if (data.address) {
      const saved = remoteToSavedPlace(data.address);
      const current = await getSavedPlaces();
      const next = [
        saved,
        ...current.filter(
          (item) =>
            item.id !== saved.id &&
            item.label.toLowerCase() !== normalizedLabel.toLowerCase(),
        ),
      ].slice(0, 8);
      await writeLocalPlaces(next);
      queryCache.set<SavedPlace[]>(CACHE_KEY, next);
      return next;
    }
  } catch {
    // Any remote failure (offline, route not deployed, server error) —
    // fall through to local persistence so saving never breaks.
  }

  const current = await readLocalPlaces();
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
  await writeLocalPlaces(next);
  queryCache.set<SavedPlace[]>(CACHE_KEY, next);
  return next;
}

export async function removeSavedPlace(id: string): Promise<SavedPlace[]> {
  try {
    await api.delete(`/addresses/${encodeURIComponent(id)}`);
  } catch {
    // Offline or already removed remotely — still drop the local copy.
  }
  const next = (await readLocalPlaces()).filter((item) => item.id !== id);
  await writeLocalPlaces(next);
  queryCache.set<SavedPlace[]>(CACHE_KEY, next);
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
  const target = current.find((item) => item.id === id);
  if (target) {
    try {
      const data = await api.patch<{ address?: RemoteAddress }>(
        `/addresses/${encodeURIComponent(id)}`,
        { label: normalizedLabel },
      );
      if (data.address) {
        const renamed = remoteToSavedPlace(data.address);
        const next = current.map((item) =>
          item.id === id ? renamed : item,
        );
        await writeLocalPlaces(next);
        queryCache.set<SavedPlace[]>(CACHE_KEY, next);
        return next;
      }
    } catch {
      // Remote rename failed (offline / not deployed / not found) —
      // fall through to local rename.
    }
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
  await writeLocalPlaces(updated);
  queryCache.set<SavedPlace[]>(CACHE_KEY, updated);
  return updated;
}
