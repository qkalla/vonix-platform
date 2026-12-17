import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL } from "@/config";
import type { AppLanguage } from "@/services/language";
import type { DynamicGeoPoint, UniversalAddress } from "@/type";
import { queryCache } from "@/services/queryCache";

export type PlaceCategory =
  | "hospital"
  | "pharmacy"
  | "school"
  | "airport"
  | "mall"
  | "supermarket"
  | "restaurant"
  | "cafe"
  | "park"
  | "street"
  | "saved"
  | "other";

/** Strip a leading "lat, lng" coordinate pair from a reverse-geocoded
 * description so UI never shows raw coordinates. Client-side safeguard for
 * when the backend still returns coordinate-derived fallback labels. */
export function cleanDescription(description?: string | null): string {
  if (!description) return "";
  const cleaned = description
    .replace(/^[-+]?\d{1,2}(?:\.\d+)?\s*,\s*[-+]?\d{1,3}(?:\.\d+)?\s*,?\s*/, "")
    .trim();
  return cleaned || description.trim();
}

export type PlaceEntrance = { lat: number; lng: number; label?: string };

export type PlaceSearchResult = {
  id: string;
  label: string;
  subtitle: string;
  placeId: string;
  location: DynamicGeoPoint;
  /** Clean headline (POI name or "Street, Number") — preferred over `label`. */
  title?: string;
  /** Normalized POI class used to pick the row icon. */
  category?: PlaceCategory;
  /** Building entrances for curbside pickup snapping, when available. */
  entrances?: PlaceEntrance[];
};

export type RestaurantSearchResult = {
  id: string;
  name: string;
  address: string;
  location: DynamicGeoPoint;
  rating: number | null;
};

export function cleanAddressText(value: string): string {
  const segments = value
    .split(/[·,]/u)
    .map((segment) => segment.trim().replace(/\s+/gu, " "))
    .filter(Boolean);
  const unique: string[] = [];
  const seen = new Set<string>();

  for (const segment of segments) {
    const words = segment.split(" ");
    const compacted: string[] = [];
    for (let index = 0; index < words.length;) {
      let repeatedSize = 0;
      const maxSize = Math.floor((words.length - index) / 2);
      for (let size = maxSize; size > 0; size -= 1) {
        const first = words.slice(index, index + size).join(" ").toLocaleLowerCase();
        const next = words.slice(index + size, index + size * 2).join(" ").toLocaleLowerCase();
        if (first !== next) continue;
        let repeats = 2;
        while (
          index + size * (repeats + 1) <= words.length &&
          words.slice(index + size * repeats, index + size * (repeats + 1))
            .join(" ")
            .toLocaleLowerCase() === first
        ) {
          repeats += 1;
        }
        repeatedSize = size;
        index += size * repeats;
        compacted.push(...words.slice(index - size * repeats, index - size * (repeats - 1)));
        break;
      }
      if (repeatedSize === 0) {
        compacted.push(words[index] ?? "");
        index += 1;
      }
    }
    const cleaned = compacted.join(" ").trim();
    const key = cleaned.toLocaleLowerCase();
    if (cleaned && !seen.has(key)) {
      seen.add(key);
      unique.push(cleaned);
    }
  }
  return unique.join(", ");
}

export function cleanPlaceSearchResult(result: PlaceSearchResult): PlaceSearchResult {
  const label = cleanAddressText(result.label);
  const subtitle = cleanAddressText(result.subtitle)
    .split(", ")
    .filter((part) => part.toLocaleLowerCase() !== label.toLocaleLowerCase())
    .join(", ");
  return { ...result, label, subtitle };
}

const CACHE_INDEX_KEY = "vonix.locationSearch.cacheIndex";
const CACHE_ENTRY_PREFIX = "vonix.locationSearch.query.";
const MAX_CACHED_QUERIES = 12;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function coordinateFrom(value: unknown): DynamicGeoPoint | null {
  const coordinate = asRecord(value);
  const lat = coordinate?.lat;
  const lng = coordinate?.lng;
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

function serviceBaseUrl(): string {
  if (!API_BASE_URL) {
    throw new Error("Address search requires the Vonix location service.");
  }
  return API_BASE_URL.replace(/\/+$/, "");
}

// The hosted API can sleep between requests (free-tier cold starts); without a
// deadline a hung socket leaves the search UI spinning forever.
const LOCATION_REQUEST_TIMEOUT_MS = 25_000;
const UNRESOLVED_PLACE_LABEL: Record<AppLanguage, string> = {
  en: "Selected map point",
  hy: "Քարտեզում ընտրված վայր",
  ru: "Выбранная точка на карте",
  fr: "Point sélectionné sur la carte",
};

function fetchLocation(
  url: string,
  init: RequestInit | undefined,
  signal: AbortSignal | undefined,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Location request timed out.")),
    LOCATION_REQUEST_TIMEOUT_MS,
  );
  const forwardAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", forwardAbort, { once: true });
  }
  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  });
}

function languageForInput(input: string, selectedLanguage: AppLanguage): AppLanguage {
  if (/[\u0530-\u058f]/u.test(input)) return "hy";
  if (/[\u0400-\u052f]/u.test(input)) return "ru";
  return selectedLanguage;
}

function cacheKey(input: string, language: AppLanguage): string {
  let hash = 2166136261;
  const source = `${language}:${input.trim().normalize("NFKC").toLocaleLowerCase()}`;
  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }
  return `${CACHE_ENTRY_PREFIX}${(hash >>> 0).toString(36)}`;
}

function parseSuggestions(payload: unknown): PlaceSearchResult[] {
  const suggestions = asRecord(payload)?.suggestions;
  if (!Array.isArray(suggestions)) {
    throw new Error("Vonix location service returned invalid search results.");
  }
  return suggestions.flatMap((item): PlaceSearchResult[] => {
    const result = asRecord(item);
    const id = result?.placeId;
    const label = result?.label;
    const subtitle = result?.subtitle;
    const location = coordinateFrom(result?.location);
    const title = result?.title;
    const category = result?.category;
    const entrances = result?.entrances;
    if (
      typeof id !== "string" ||
      !id ||
      typeof label !== "string" ||
      !label.trim() ||
      typeof subtitle !== "string" ||
      !location
    ) {
      return [];
    }
    const parsedEntrances = Array.isArray(entrances)
      ? entrances.flatMap((entry) => {
          const point = asRecord(entry);
          const lat = point?.lat;
          const lng = point?.lng;
          if (
            typeof lat !== "number" ||
            typeof lng !== "number" ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng)
          ) {
            return [];
          }
          const entranceLabel = point?.label;
          return [
            {
              lat,
              lng,
              ...(typeof entranceLabel === "string" && entranceLabel.trim()
                ? { label: entranceLabel.trim() }
                : {}),
            },
          ];
        })
      : undefined;
    return [
      cleanPlaceSearchResult({
        id,
        placeId: id,
        label,
        subtitle,
        location,
        ...(typeof title === "string" && title.trim()
          ? { title: title.trim() }
          : {}),
        ...(typeof category === "string" ? { category: category as PlaceCategory } : {}),
        ...(parsedEntrances?.length ? { entrances: parsedEntrances } : {}),
      }),
    ];
  });
}

async function readCacheIndex(): Promise<string[]> {
  try {
    const serialized = await AsyncStorage.getItem(CACHE_INDEX_KEY);
    if (!serialized) return [];
    const parsed: unknown = JSON.parse(serialized);
    return Array.isArray(parsed) &&
      parsed.every((entry) => typeof entry === "string")
      ? parsed
      : [];
  } catch (cause) {
    console.warn("Location search cache index could not be read.", cause);
    return [];
  }
}

async function cacheResults(
  key: string,
  results: PlaceSearchResult[],
): Promise<void> {
  try {
    const recent = (await readCacheIndex()).filter((entry) => entry !== key);
    const next = [key, ...recent].slice(0, MAX_CACHED_QUERIES);
    await AsyncStorage.setItem(key, JSON.stringify(results.slice(0, 5)));
    await AsyncStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(next));
    await Promise.all(
      recent
        .slice(MAX_CACHED_QUERIES - 1)
        .map((expired) => AsyncStorage.removeItem(expired)),
    );
  } catch (cause) {
    console.warn("Location search results could not be cached.", cause);
  }
}

async function readCachedResults(key: string): Promise<PlaceSearchResult[] | null> {
  try {
    const serialized = await AsyncStorage.getItem(key);
    if (!serialized) return null;
    const parsed: unknown = JSON.parse(serialized);
    return parseSuggestions({ suggestions: parsed });
  } catch (cause) {
    console.warn("A cached location search could not be read.", cause);
    return null;
  }
}

export async function searchPlaces(
  input: string,
  signal?: AbortSignal,
  selectedLanguage: AppLanguage = "en",
): Promise<PlaceSearchResult[]> {
  const query = input.trim();
  if (query.length < 3) return [];
  const language = languageForInput(query, selectedLanguage);
  const key = cacheKey(query, language);
  const cached = await readCachedResults(key);

  if (!API_BASE_URL) {
    if (cached) return cached;
    throw new Error("Address search is offline and this query is not cached.");
  }

  try {
    const response = await fetchLocation(
      `${serviceBaseUrl()}/v1/places/autocomplete`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: query, languageCode: language }),
      },
      signal,
    );
    if (!response.ok) {
      throw new Error(`Vonix location service returned ${response.status}.`);
    }
    const results = parseSuggestions(await response.json());
    await cacheResults(key, results);
    return results;
  } catch (cause) {
    if (signal?.aborted) throw cause;
    if (cached) return cached;
    throw cause;
  }
}

export async function reverseGeocode(
  point: DynamicGeoPoint,
  language: AppLanguage = "en",
  signal?: AbortSignal,
): Promise<UniversalAddress> {
  if (
    !Number.isFinite(point.lat) ||
    point.lat < -90 ||
    point.lat > 90 ||
    !Number.isFinite(point.lng) ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    throw new Error("Cannot reverse-geocode invalid coordinates.");
  }
  const url = `${serviceBaseUrl()}/v1/places/reverse?lat=${point.lat}&lng=${point.lng}&languageCode=${language}`;
  let response: Response;
  try {
    response = await fetchLocation(url, undefined, signal);
  } catch (cause) {
    // Cellular flaps: one short retry before surfacing the failure so the
    // pin-picker almost never falls back to a generic label.
    if (signal?.aborted) throw cause;
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (signal?.aborted) throw cause;
    response = await fetchLocation(url, undefined, signal);
  }
  if (!response.ok) {
    throw new Error(`Vonix reverse geocoder returned ${response.status}.`);
  }
  const result = asRecord(await response.json());
  const location = coordinateFrom(result?.location);
  const description = result?.description;
  if (!location) {
    throw new Error("Vonix reverse geocoder returned an invalid address.");
  }
  const label =
    typeof description === "string" && description.trim()
      ? description
      : UNRESOLVED_PLACE_LABEL[language];
  return { location, description: label };
}

export async function searchRestaurants(
  input: string,
  signal?: AbortSignal,
  language: AppLanguage = "en",
  center?: DynamicGeoPoint,
): Promise<RestaurantSearchResult[]> {
  const query = input.trim();
  if (query.length < 3) return [];
  const response = await fetchLocation(
    `${serviceBaseUrl()}/v1/places/restaurants/search`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: query,
        languageCode: languageForInput(query, language),
        ...(center ? { locationBias: center } : {}),
      }),
    },
    signal,
  );
  if (!response.ok) {
    throw new Error(`Vonix restaurant search returned ${response.status}.`);
  }
  const places = asRecord(await response.json())?.places;
  if (!Array.isArray(places)) {
    throw new Error("Vonix restaurant search returned invalid results.");
  }
  return places.flatMap((entry): RestaurantSearchResult[] => {
    const place = asRecord(entry);
    const id = place?.id;
    const name = place?.name;
    const address = place?.address;
    const location = coordinateFrom(place?.location);
    if (
      !place ||
      typeof id !== "string" ||
      typeof name !== "string" ||
      typeof address !== "string" ||
      !location
    ) {
      return [];
    }
    return [{
      id,
      name,
      address,
      location,
      rating: typeof place.rating === "number" ? place.rating : null,
    }];
  });
}

/**
 * Debounced search wrapper. Callers should keep a reference to the returned
 * cancel function and invoke it when the input changes or the component
 * unmounts, so only the latest keystroke actually hits the network.
 *
 * Usage:
 *   const debouncedSearch = debounceSearch(searchPlaces, 400);
 *   const cancel = debouncedSearch(query, (results) => setResults(results));
 */
export function debounceSearch(
  searchFn: (
    input: string,
    signal?: AbortSignal,
    language?: AppLanguage,
  ) => Promise<PlaceSearchResult[]>,
  delayMs: number = 400,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentController: AbortController | null = null;

  return async (
    input: string,
    onResult: (results: PlaceSearchResult[]) => void,
    selectedLanguage: AppLanguage = "en",
  ): Promise<() => void> => {
    // Cancel any in-flight request from the previous keystroke.
    if (currentController) {
      currentController.abort();
    }
    if (timer) clearTimeout(timer);

    const controller = new AbortController();
    currentController = controller;

    timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      try {
        const results = await searchFn(input, controller.signal, selectedLanguage);
        if (!controller.signal.aborted) {
          onResult(results);
        }
      } catch {
        // Swallow abort errors and other failures; UI shows stale/empty state.
      }
    }, delayMs);

    return () => {
      if (timer) clearTimeout(timer);
      currentController?.abort();
    };
  };
}

/**
 * Client-first reverse geocoding: try on-device
 * `Location.reverseGeocodeAsync` first, falling back to the server only when
 * the device cannot resolve a human-readable address. Skips the network
 * entirely if the pin moved < 40 meters from the last resolved coordinate.
 */
export async function reverseGeocodeClientFirst(
  point: DynamicGeoPoint,
  language: AppLanguage = "en",
  signal?: AbortSignal,
  lastResolved?: { lat: number; lng: number; label: string },
): Promise<UniversalAddress> {
  // Skip if the pin moved less than 40 meters from the last resolved point.
  if (lastResolved) {
    const dLat = point.lat - lastResolved.lat;
    const dLng = point.lng - lastResolved.lng;
    const distMeters = Math.hypot(dLat * 111_320, dLng * 111_320 * Math.cos((point.lat * Math.PI) / 180));
    if (distMeters < 40) {
      return { location: point, description: lastResolved.label };
    }
  }

  // Try on-device reverse geocoding first (no network).
  try {
    const { Location } = require("expo-location");
    const addr = await Location.reverseGeocodeAsync({ latitude: point.lat, longitude: point.lng });
    if (addr && addr.length > 0) {
      const first = addr[0];
      const label = [
        first.street,
        first.city,
        first.region,
        first.country,
      ]
        .filter(Boolean)
        .join(", ");
      if (label.trim()) {
        return { location: point, description: label.trim() };
      }
    }
  } catch {
    // expo-location not available or permission denied — fall through to server.
  }

  // Fall back to server reverse geocoding.
  return reverseGeocode(point, language, signal);
}
