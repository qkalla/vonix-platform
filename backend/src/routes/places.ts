import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../config.js";
import { ApiError } from "../errors.js";

const reverseQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  languageCode: z.enum(["en", "hy", "ru"]).default("en"),
});
const autocompleteBodySchema = z.object({
  input: z.string().trim().min(2).max(200),
  languageCode: z.enum(["en", "hy", "ru"]).default("en"),
});

type NominatimAddress = {
  road?: unknown;
  pedestrian?: unknown;
  footway?: unknown;
  house_number?: unknown;
  neighbourhood?: unknown;
  suburb?: unknown;
  city_district?: unknown;
  city?: unknown;
  town?: unknown;
  village?: unknown;
  municipality?: unknown;
  state?: unknown;
  country?: unknown;
};

type NominatimResult = {
  address?: NominatimAddress;
};

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHE_SIZE = 1_000;
const MIN_REQUEST_INTERVAL_MS = 1_000;
const cache = new Map<string, { description: string; expiresAt: number }>();
const searchCache = new Map<
  string,
  { suggestions: PlaceSearchSuggestion[]; expiresAt: number }
>();
let requestQueue: Promise<void> = Promise.resolve();
let lastProviderRequestAt = 0;

type PlaceSearchSuggestion = {
  placeId: string;
  label: string;
  subtitle: string;
  location: { lat: number; lng: number };
};

type NominatimSearchResult = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  address?: NominatimAddress;
};

function nominatimSuggestion(
  item: NominatimSearchResult,
): PlaceSearchSuggestion | null {
  const lat = Number(item.lat);
  const lon = Number(item.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  const address = item.address;
  const road = text(address?.road) ?? text(address?.pedestrian) ?? text(address?.footway);
  const houseNumber = text(address?.house_number);
  const streetAddress = [houseNumber, road].filter(Boolean).join(" ");
  const label =
    text(item.name) ??
    (streetAddress || null) ??
    text(address?.suburb) ??
    text(address?.city) ??
    text(address?.town) ??
    text(address?.village) ??
    text(item.display_name);
  if (!label) return null;
  const subtitle = uniqueParts([
    streetAddress === label ? undefined : streetAddress || undefined,
    text(address?.suburb),
    text(address?.city_district),
    text(address?.city) ?? text(address?.town) ?? text(address?.village),
    text(address?.state),
    "Armenia",
  ])
    .filter((part) => part.toLocaleLowerCase() !== label.toLocaleLowerCase())
    .join(", ");
  const placeId =
    item.osm_type && item.osm_id !== undefined
      ? `${item.osm_type}:${item.osm_id}`
      : `${lon},${lat}`;
  return {
    placeId,
    label: label.slice(0, 120),
    subtitle: subtitle.slice(0, 160),
    location: { lng: lon, lat },
  };
}

type PhotonFeature = {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, unknown>;
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function uniqueParts(parts: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  return parts.filter((part): part is string => {
    if (!part) return false;
    const normalized = part.toLocaleLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function formatDescription(address: NominatimAddress | undefined): string | null {
  if (!address) return null;
  const road = text(address.road) ?? text(address.pedestrian) ?? text(address.footway);
  const street = [text(address.house_number), road].filter(Boolean).join(" ");
  const locality =
    text(address.neighbourhood) ??
    text(address.suburb) ??
    text(address.city_district);
  const city =
    text(address.city) ??
    text(address.town) ??
    text(address.village) ??
    text(address.municipality);
  const description = uniqueParts([
    street,
    locality,
    city,
    text(address.state),
    text(address.country),
  ]).join(", ");
  return description || null;
}

async function fetchGeocoder(url: URL): Promise<unknown> {
  const queuedRequest = requestQueue.then(async () => {
    const delay = Math.max(
      0,
      MIN_REQUEST_INTERVAL_MS - (Date.now() - lastProviderRequestAt),
    );
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    lastProviderRequestAt = Date.now();
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5_000),
      headers: {
        Accept: "application/json",
        "Accept-Language": url.searchParams.get("accept-language") ?? "en",
        "User-Agent": env.NOMINATIM_USER_AGENT,
      },
    });
    if (!response.ok) {
      throw new Error(`Reverse geocoder returned ${response.status}.`);
    }
    return response.json();
  });
  requestQueue = queuedRequest.then(
    () => undefined,
    () => undefined,
  );

  return queuedRequest;
}

function searchCacheGet(key: string): PlaceSearchSuggestion[] | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    searchCache.delete(key);
    return null;
  }
  searchCache.delete(key);
  searchCache.set(key, entry);
  return entry.suggestions;
}

function searchCacheSet(
  key: string,
  suggestions: PlaceSearchSuggestion[],
): void {
  searchCache.delete(key);
  searchCache.set(key, {
    suggestions,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  if (searchCache.size > MAX_CACHE_SIZE) {
    const oldest = searchCache.keys().next().value;
    if (oldest !== undefined) searchCache.delete(oldest);
  }
}

function cacheGet(key: string): string | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.description;
}

function cacheSet(key: string, description: string): void {
  cache.delete(key);
  cache.set(key, { description, expiresAt: Date.now() + CACHE_TTL_MS });
  if (cache.size > MAX_CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

export async function placesRoutes(app: FastifyInstance): Promise<void> {
  app.post("/autocomplete", async (request) => {
    const { input, languageCode } = autocompleteBodySchema.parse(request.body);
    const cacheKey = `${languageCode}:${input.toLocaleLowerCase()}`;
    const cachedSuggestions = searchCacheGet(cacheKey);
    if (cachedSuggestions) return { suggestions: cachedSuggestions };

    const url = new URL(env.PHOTON_BASE_URL);
    url.searchParams.set("q", input);
    url.searchParams.set("lang", languageCode);
    url.searchParams.set("limit", "6");
    // Vonix operates in Armenia: confine Photon results to the country bbox
    // and bias ranking toward Yerevan so e.g. "Erebuni" cannot surface
    // same-named places in Latvia or the UK.
    url.searchParams.set("bbox", "43.3,38.7,46.7,41.4");
    url.searchParams.set("lat", "40.1872");
    url.searchParams.set("lon", "44.5152");

    let result: unknown;
    try {
      result = await fetchGeocoder(url);
    } catch (cause) {
      request.log.warn(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "Address search provider request failed.",
      );
      throw new ApiError(
        503,
        "GEOCODING_PROVIDER_UNAVAILABLE",
        "Address search is temporarily unavailable.",
      );
    }

    const features =
      typeof result === "object" && result !== null && "features" in result
        ? (result as { features?: unknown }).features
        : undefined;
    if (!Array.isArray(features)) {
      throw new ApiError(
        502,
        "INVALID_GEOCODING_RESPONSE",
        "The address search provider returned an invalid response.",
      );
    }

    // Photon can return the same OSM feature twice; downstream clients key
    // list rows by placeId, so duplicates must be dropped here.
    const seenPhotonIds = new Set<string>();
    const suggestions = features.flatMap((feature: PhotonFeature): PlaceSearchSuggestion[] => {
      const properties = feature?.properties;
      const coordinates = feature?.geometry?.coordinates;
      if (
        !properties ||
        !Array.isArray(coordinates) ||
        coordinates.length < 2 ||
        typeof coordinates[0] !== "number" ||
        !Number.isFinite(coordinates[0]) ||
        coordinates[0] < -180 ||
        coordinates[0] > 180 ||
        typeof coordinates[1] !== "number" ||
        !Number.isFinite(coordinates[1]) ||
        coordinates[1] < -90 ||
        coordinates[1] > 90
      ) {
        return [];
      }

      const street = text(properties.street);
      const houseNumber = text(properties.housenumber);
      const streetAddress = [houseNumber, street].filter(Boolean).join(" ");
      const label =
        text(properties.name) ??
        streetAddress ??
        text(properties.district) ??
        text(properties.city) ??
        text(properties.country);
      if (!label) return [];

      const subtitle = uniqueParts([
        streetAddress === label ? undefined : streetAddress,
        text(properties.locality),
        text(properties.district),
        text(properties.city),
        text(properties.state),
        text(properties.country),
      ])
        .filter((part) => part.toLocaleLowerCase() !== label.toLocaleLowerCase())
        .join(", ");
      const placeId =
        typeof properties.osm_type === "string" &&
        (typeof properties.osm_id === "string" ||
          typeof properties.osm_id === "number")
          ? `${properties.osm_type}:${properties.osm_id}`
          : `${coordinates[0]},${coordinates[1]}`;
      const dedupeKey = placeId.toLowerCase();
      if (seenPhotonIds.has(dedupeKey)) return [];
      seenPhotonIds.add(dedupeKey);
      return [{
        placeId,
        label,
        subtitle,
        location: { lng: coordinates[0], lat: coordinates[1] },
      }];
    });

    let merged = suggestions;
    if (merged.length < 4) {
      try {
        const fallbackUrl = new URL(env.NOMINATIM_SEARCH_URL);
        fallbackUrl.searchParams.set("q", input);
        fallbackUrl.searchParams.set("format", "jsonv2");
        fallbackUrl.searchParams.set("addressdetails", "1");
        fallbackUrl.searchParams.set("countrycodes", "am");
        fallbackUrl.searchParams.set("limit", "6");
        fallbackUrl.searchParams.set(
          "accept-language",
          languageCode,
        );
        const fallbackResult = await fetchGeocoder(fallbackUrl);
        if (Array.isArray(fallbackResult)) {
          const seen = new Set(
            merged.map((item) => item.placeId.toLowerCase()),
          );
          for (const item of fallbackResult as NominatimSearchResult[]) {
            const suggestion = nominatimSuggestion(item);
            if (!suggestion) continue;
            const key = suggestion.placeId.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(suggestion);
            if (merged.length >= 6) break;
          }
        }
      } catch (cause) {
        request.log.warn(
          { errorName: cause instanceof Error ? cause.name : "UnknownError" },
          "Armenia address fallback request failed; keeping primary results.",
        );
      }
    }

    searchCacheSet(cacheKey, merged);
    return { suggestions: merged };
  });

  app.get("/reverse", async (request) => {
    const { lat, lng, languageCode } = reverseQuerySchema.parse(request.query);
    const cacheKey = `${lat.toFixed(5)}:${lng.toFixed(5)}:${languageCode}`;
    const cachedDescription = cacheGet(cacheKey);
    if (cachedDescription) {
      return {
        location: { lat, lng },
        description: cachedDescription,
      };
    }

    const url = new URL(env.NOMINATIM_BASE_URL);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));
    url.searchParams.set("zoom", "18");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("accept-language", languageCode);

    let result: unknown;
    try {
      result = await fetchGeocoder(url);
    } catch (cause) {
      request.log.warn(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "Reverse geocoding provider request failed.",
      );
      throw new ApiError(
        503,
        "GEOCODING_PROVIDER_UNAVAILABLE",
        "Address lookup is temporarily unavailable.",
      );
    }

    const address =
      typeof result === "object" && result !== null && "address" in result
        ? (result as NominatimResult).address
        : undefined;
    const description = formatDescription(address);
    if (!description) {
      throw new ApiError(
        404,
        "ADDRESS_NOT_FOUND",
        "No readable address was found for this location.",
      );
    }

    cacheSet(cacheKey, description);
    return { location: { lat, lng }, description };
  });
}
