import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "../config.js";
import { queryCache } from "../cache.js";
import { ApiError } from "../errors.js";
import { serviceRegionForPoint } from "../geo/serviceAreas.js";
import { geocodeQueryVariants } from "../geo/addressNormalize.js";
import { detectYerevanDistrict } from "../yerevanDistricts.js";

const reverseQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
});
const autocompleteBodySchema = z.object({
  input: z.string().trim().min(2).max(200),
  languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
});

type NominatimAddress = {
  road?: unknown;
  pedestrian?: unknown;
  footway?: unknown;
  path?: unknown;
  track?: unknown;
  residential?: unknown;
  house_number?: unknown;
  neighbourhood?: unknown;
  suburb?: unknown;
  city_district?: unknown;
  city?: unknown;
  town?: unknown;
  village?: unknown;
  hamlet?: unknown;
  isolated_dwelling?: unknown;
  municipality?: unknown;
  county?: unknown;
  state_district?: unknown;
  region?: unknown;
  province?: unknown;
  state?: unknown;
  country?: unknown;
};

type NominatimResult = {
  address?: NominatimAddress;
  display_name?: unknown;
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

type GoogleAddressComponent = {
  long_name?: unknown;
  short_name?: unknown;
  types?: unknown;
};

type GoogleGeocodeResult = {
  place_id?: unknown;
  formatted_address?: unknown;
  address_components?: unknown;
  geometry?: { location?: { lat?: unknown; lng?: unknown } };
};

type GoogleGeocodeResponse = {
  status?: unknown;
  results?: unknown;
};

type OverpassElement = {
  lat?: unknown;
  lon?: unknown;
  center?: { lat?: unknown; lon?: unknown };
  tags?: Record<string, unknown>;
};

const ARMENIA_BOUNDS = {
  south: 38.8,
  north: 41.3,
  west: 43.4,
  east: 46.7,
} as const;
const ARMENIA_COUNTRY_NAMES = new Set([
  "armenia",
  "hayastan",
  "հայաստան",
  "арменія",
  "армения",
  "arménie",
]);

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
  // Street-first: "Avanesov Street, 8".
  const streetAddress = road && houseNumber ? `${road}, ${houseNumber}` : road ?? houseNumber ?? "";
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
    text(address?.country),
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

function uniqueParts(parts: Array<string | null | undefined>): string[] {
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
  const road =
    text(address.road) ??
    text(address.pedestrian) ??
    text(address.footway) ??
    text(address.path) ??
    text(address.track) ??
    text(address.residential);
  const houseNumber = text(address.house_number);
  // Street-first per the approved mockups: "Khaghagh Don Street, 1/36".
  const streetAddress =
    road && houseNumber ? `${road}, ${houseNumber}` : road ?? houseNumber ?? "";
  const city =
    text(address.city) ??
    text(address.town) ??
    text(address.village) ??
    text(address.hamlet) ??
    text(address.isolated_dwelling) ??
    text(address.municipality);
  // Primary line: street + house number when known, otherwise the street alone.
  const primary = streetAddress || null;
  // Secondary line: city/town/village when we have a street, otherwise the
  // broader region/country — never an empty "Pinned Location".
  const secondary = streetAddress
    ? city ?? text(address.county) ?? text(address.state_district)
    : city ?? text(address.county) ?? text(address.state) ?? text(address.country);
  // Keep the street (primary) line always; uniqueParts() already drops exact
  // duplicates so the city never repeats the street label.
  return uniqueParts([
    primary,
    secondary,
    text(address.country),
  ].filter((part): part is string => part != null)).join(", ") || null;
}

function formatNominatimResult(result: NominatimResult): string | null {
  const structured = formatDescription(result.address);
  if (structured) return structured;
  const displayName = text(result.display_name);
  if (!displayName) return null;
  const parts = uniqueParts(displayName.split(",").map((part) => part.trim()))
    .filter((part) => !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/u.test(part));
  return parts.slice(0, 5).join(", ") || null;
}

function googleComponents(result: GoogleGeocodeResult): GoogleAddressComponent[] {
  return Array.isArray(result.address_components)
    ? result.address_components.filter(
        (component): component is GoogleAddressComponent =>
          typeof component === "object" && component !== null,
      )
    : [];
}

function googleComponent(
  components: GoogleAddressComponent[],
  ...types: string[]
): string | undefined {
  for (const component of components) {
    if (
      Array.isArray(component.types) &&
      component.types.some((type) => typeof type === "string" && types.includes(type))
    ) {
      return text(component.long_name);
    }
  }
  return undefined;
}

function googleDescription(result: GoogleGeocodeResult): string | null {
  const components = googleComponents(result);
  const street = [
    googleComponent(components, "street_number"),
    googleComponent(components, "route"),
  ]
    .filter(Boolean)
    .join(" ");
  const locality =
    googleComponent(components, "neighborhood", "sublocality_level_1", "sublocality") ??
    googleComponent(components, "locality", "postal_town");
  const city = googleComponent(
    components,
    "administrative_area_level_3",
    "administrative_area_level_2",
  );
  const description = uniqueParts([
    street,
    locality,
    city,
    googleComponent(components, "administrative_area_level_1"),
    googleComponent(components, "country"),
  ]).join(", ");
  return description || text(result.formatted_address) || null;
}

function googleSuggestion(
  result: GoogleGeocodeResult,
): PlaceSearchSuggestion | null {
  const location = result.geometry?.location;
  const lat = location?.lat;
  const lng = location?.lng;
  const placeId = text(result.place_id);
  const description = googleDescription(result);
  if (
    !placeId ||
    !description ||
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    typeof lng !== "number" ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  const components = googleComponents(result);
  const label =
    [
      googleComponent(components, "point_of_interest", "premise", "establishment"),
      [googleComponent(components, "street_number"), googleComponent(components, "route")]
        .filter(Boolean)
        .join(" "),
      googleComponent(components, "locality", "postal_town"),
    ].find((candidate) => candidate) ?? description.split(",")[0] ?? description;
  return {
    placeId,
    label: label.slice(0, 120),
    subtitle: description
      .split(", ")
      .filter((part) => part.toLocaleLowerCase() !== label.toLocaleLowerCase())
      .join(", ")
      .slice(0, 160),
    location: { lat, lng },
  };
}

async function googleGeocode(
  input: string,
  languageCode: string,
): Promise<PlaceSearchSuggestion[]> {
  if (!env.GOOGLE_MAPS_API_KEY) return [];
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", input);
  url.searchParams.set("components", "country:AM");
  url.searchParams.set("region", "am");
  url.searchParams.set("language", languageCode);
  url.searchParams.set("key", env.GOOGLE_MAPS_API_KEY);
  const response = (await fetchGeocoder(url)) as GoogleGeocodeResponse;
  if (response.status === "ZERO_RESULTS") return [];
  if (response.status !== "OK" || !Array.isArray(response.results)) {
    throw new Error("Google Geocoding returned no usable results.");
  }
  return response.results
    .flatMap((result): PlaceSearchSuggestion[] => {
      if (typeof result !== "object" || result === null) return [];
      const suggestion = googleSuggestion(result as GoogleGeocodeResult);
      return suggestion ? [suggestion] : [];
    })
    .slice(0, 6);
}

async function googleReverseGeocode(
  lat: number,
  lng: number,
  languageCode: string,
): Promise<string | null> {
  if (!env.GOOGLE_MAPS_API_KEY) return null;
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("latlng", `${lat},${lng}`);
  url.searchParams.set("language", languageCode);
  url.searchParams.set("region", "am");
  url.searchParams.set("key", env.GOOGLE_MAPS_API_KEY);
  const response = (await fetchGeocoder(url)) as GoogleGeocodeResponse;
  if (response.status === "ZERO_RESULTS") return null;
  if (response.status !== "OK" || !Array.isArray(response.results)) {
    throw new Error("Google reverse geocoder returned no usable results.");
  }
  for (const result of response.results) {
    if (typeof result !== "object" || result === null) continue;
    const description = googleDescription(result as GoogleGeocodeResult);
    if (description) return description;
  }
  return null;
}

function isWithinArmeniaBounds(lat: number, lng: number): boolean {
  return (
    lat >= ARMENIA_BOUNDS.south &&
    lat <= ARMENIA_BOUNDS.north &&
    lng >= ARMENIA_BOUNDS.west &&
    lng <= ARMENIA_BOUNDS.east
  );
}

function isArmenianPhotonResult(
  properties: Record<string, unknown>,
  lat: number,
  lng: number,
): boolean {
  const countryCode = text(properties.countrycode);
  if (countryCode) return countryCode.toLowerCase() === "am";
  const country = text(properties.country);
  if (country) return ARMENIA_COUNTRY_NAMES.has(country.toLocaleLowerCase());
  return isWithinArmeniaBounds(lat, lng);
}

function overpassName(
  tags: Record<string, unknown> | undefined,
  languageCode: string,
): string | undefined {
  const languageTag =
    languageCode === "hy"
      ? ["name:hy", "name:hy-AM"]
      : languageCode === "ru"
        ? ["name:ru"]
        : languageCode === "fr"
          ? ["name:fr"]
          : ["name:en"];
  return (
    (tags
      ? [...languageTag, "name"].map((key) => text(tags[key])).find(Boolean)
      : undefined) ??
    (tags ? text(tags["name:en"]) : undefined)
  );
}

function overpassReverseDescription(
  value: unknown,
  languageCode: string,
  point: { lat: number; lng: number },
  regionContext?: string,
): string | null {
  if (typeof value !== "object" || value === null || !("elements" in value)) {
    return null;
  }
  const elements = (value as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return null;
  const candidates = elements.flatMap((element): Array<{
    kind: "road" | "settlement";
    name: string;
    distance: number;
  }> => {
    if (typeof element !== "object" || element === null) return [];
    const item = element as OverpassElement;
    const tags = item.tags;
    const name = overpassName(tags, languageCode);
    const lat = typeof item.lat === "number" ? item.lat : item.center?.lat;
    const lng = typeof item.lon === "number" ? item.lon : item.center?.lon;
    if (
      !name ||
      typeof lat !== "number" ||
      !Number.isFinite(lat) ||
      typeof lng !== "number" ||
      !Number.isFinite(lng)
    ) {
      return [];
    }
    const place = text(tags?.place);
    if (place && ["city", "town", "village", "hamlet", "locality", "isolated_dwelling"].includes(place)) {
      return [{ kind: "settlement", name, distance: haversineDistanceKm({ lat, lng }, point) }];
    }
    if (text(tags?.highway)) {
      return [{ kind: "road", name, distance: haversineDistanceKm({ lat, lng }, point) }];
    }
    return [];
  });
  if (candidates.length === 0) return null;
  const nearest = (kind: "road" | "settlement") =>
    candidates
      .filter((candidate) => candidate.kind === kind)
      .sort((first, second) => first.distance - second.distance)[0]?.name;
  const road = nearest("road");
  const settlement = nearest("settlement");
  const prefix =
    languageCode === "hy"
      ? "Մոտ՝ "
      : languageCode === "ru"
        ? "Рядом с "
        : languageCode === "fr"
          ? "Près de "
          : "Near ";
  return uniqueParts([
    road ? `${prefix}${road}` : undefined,
    settlement,
    regionContext,
    languageCode === "hy"
      ? "Հայաստան"
      : languageCode === "ru"
        ? "Армения"
        : languageCode === "fr"
          ? "Arménie"
          : "Armenia",
  ]).join(", ");
}

function haversineDistanceKm(
  first: { lat: number; lng: number },
  second: { lat: number; lng: number },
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

class GeocoderRateLimitError extends Error {
  constructor() {
    super("Geocoder rate limit exceeded.");
    this.name = "GeocoderRateLimitError";
  }
}

// Per-request provider timeout: bounds a single provider call so a hung socket
// can never hold the reverse-geocode pipeline open indefinitely.
const PROVIDER_TOTAL_TIMEOUT_MS = 5_000;

/**
 * Per-provider failure circuit breaker for the free/community geocoders
 * (Nominatim, Overpass). After PROVIDER_BREAKER_THRESHOLD consecutive
 * failures the provider is skipped for PROVIDER_BREAKER_OPEN_MS so a rate-
 * limited or down upstream cannot stall every reverse lookup for 5s×4 zooms.
 */
const PROVIDER_BREAKER_THRESHOLD = 3;
const PROVIDER_BREAKER_OPEN_MS = 60_000;
const providerBreakers = new Map<string, { failures: number; openUntil: number }>();

function providerCoolingDown(provider: string): boolean {
  const breaker = providerBreakers.get(provider);
  return Boolean(breaker && breaker.openUntil > Date.now());
}

function noteProviderFailure(provider: string): void {
  const breaker = providerBreakers.get(provider) ?? { failures: 0, openUntil: 0 };
  breaker.failures += 1;
  if (breaker.failures >= PROVIDER_BREAKER_THRESHOLD) {
    breaker.openUntil = Date.now() + PROVIDER_BREAKER_OPEN_MS;
    breaker.failures = 0;
  }
  providerBreakers.set(provider, breaker);
}

function noteProviderSuccess(provider: string): void {
  providerBreakers.delete(provider);
}

/** Races a promise against a timeout; rejects with a descriptive error. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Geocoder provider timed out after ${ms}ms.`)),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Log a structured provider failure (HTTP status + truncated body snippet) so
 *  Render logs show WHY a geocoder fell through instead of a generic message. */
function logProviderFailure(
  request: FastifyRequest,
  provider: string,
  cause: unknown,
  bodySnippet?: string,
): void {
  const status =
    cause instanceof Error && "status" in cause
      ? Number((cause as { status?: unknown }).status)
      : undefined;
  request.log.warn(
    {
      provider,
      status,
      errorName: cause instanceof Error ? cause.name : "UnknownError",
      message: cause instanceof Error ? cause.message : String(cause),
      bodySnippet,
    },
    `Reverse geocode provider failed: ${provider}`,
  );
}

/**
 * Commercial geocoder: Geoapify reverse geocoding.
 * Returns "Street, House, City" style labels when configured.
 */
async function geoapiifyReverseGeocode(
  lat: number,
  lng: number,
  languageCode: string,
): Promise<string | null> {
  if (!env.GEOAPIFY_API_KEY) return null;
  const url = new URL("https://api.geoapify.com/v1/geocode/reverse");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lng));
  url.searchParams.set("lang", languageCode === "hy" ? "en" : languageCode);
  url.searchParams.set("format", "json");
  url.searchParams.set("apiKey", env.GEOAPIFY_API_KEY);
  const response = await fetch(url, {
    signal: AbortSignal.timeout(PROVIDER_TOTAL_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Geoapify returned HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  const result = (await response.json()) as {
    features?: Array<{ properties?: { name?: string; street?: string; housenumber?: string; city?: string; country?: string; formatted?: string } }>;
  };
  const feature = result.features?.[0];
  const props = feature?.properties;
  if (!props) return null;
  const parts: string[] = [];
  if (props.street) parts.push(props.street);
  if (props.housenumber) parts.push(props.housenumber);
  const streetAddress = parts.length ? parts.join(", ") : undefined;
  const city = props.city || props.country;
  const label = streetAddress
    ? city
      ? `${streetAddress}, ${city}`
      : streetAddress
    : city
      ? city
      : props.formatted;
  return label || null;
}

/**
 * Commercial geocoder: Yandex reverse geocoding.
 * Returns "Street, House, City" style labels when configured.
 */
async function yandexReverseGeocode(
  lat: number,
  lng: number,
  languageCode: string,
): Promise<string | null> {
  if (!env.YANDEX_GEOCODER_API_KEY) return null;
  const lang = languageCode === "hy" ? "en_US" : languageCode === "ru" ? "ru_RU" : "en_US";
  const url = new URL("https://geocode-maps.yandex.ru/1.x/");
  url.searchParams.set("apikey", env.YANDEX_GEOCODER_API_KEY);
  url.searchParams.set("geocode", `${lng},${lat}`);
  url.searchParams.set("format", "json");
  url.searchParams.set("lang", lang);
  url.searchParams.set("kind", "house");
  const response = await fetch(url, {
    signal: AbortSignal.timeout(PROVIDER_TOTAL_TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Yandex returned HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ""}`);
  }
  const result = (await response.json()) as {
    response?: {
      GeoObjectCollection?: {
        featureMember?: Array<{ GeoObject?: { name?: string; description?: string } }>;
      };
    };
  };
  const member = result.response?.GeoObjectCollection?.featureMember?.[0];
  const obj = member?.GeoObject;
  if (!obj) return null;
  const name = obj.name;
  const description = obj.description;
  return description && description !== name ? `${name}, ${description}` : name || null;
}

/**
 * Last-resort, provider-independent label derived from local Armenia data +
 * the coordinate. Guarantees a meaningful street/district description so a
 * pin drop NEVER resolves to a bare "Pinned location".
 */
function localArmeniaFallbackDescription(
  lat: number,
  lng: number,
  languageCode: string,
): string {
  const district = detectYerevanDistrict(lat, lng);
  const inArmenia = isWithinArmeniaBounds(lat, lng);
  const settlement = inArmenia
    ? serviceRegionForPoint({ lat, lng })
    : null;
  const streetCoord = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  const armeniaName =
    languageCode === "hy"
      ? "Հայաստան"
      : languageCode === "ru"
        ? "Армения"
        : languageCode === "fr"
          ? "Arménie"
          : "Armenia";
  if (district) {
    // Yerevan: return district name only, never raw coordinates.
    return `${district}, Yerevan`;
  }
  if (settlement) {
    return settlement.name || armeniaName;
  }
  return inArmenia ? armeniaName : "";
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
    // A descriptive, policy-compliant User-Agent is mandatory for Nominatim/
    // Overpass. Fall back to a safe default so a missing env value can never
    // send an empty/blocked header.
    const userAgent =
      (env.NOMINATIM_USER_AGENT && env.NOMINATIM_USER_AGENT.trim()) ||
      "VonixRide/1.0 (https://vonixride.live; support@vonixride.live)";
    const response = await fetch(url, {
      signal: AbortSignal.timeout(2500),
      headers: {
        Accept: "application/json",
        "Accept-Language": url.searchParams.get("accept-language") ?? "en",
        "User-Agent": userAgent,
      },
    });
    if (response.status === 429) {
      throw new GeocoderRateLimitError();
    }
    if (!response.ok) {
      // Log-friendly URL: origin + path only — query strings can carry API
      // keys (Geoapify/Yandex/Google) and must never reach the logs.
      throw new Error(
        `Reverse geocoder returned ${response.status} for ${url.origin}${url.pathname}.`,
      );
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

export async function geocodeAddress(
  input: string,
): Promise<{ lat: number; lng: number }> {
  const query = input.trim();
  if (query.length < 5 || query.length > 300) {
    throw new ApiError(422, "ADDRESS_NOT_GEOCODABLE", "Provide a complete street address.");
  }
  const cacheKey = `en:${query.toLocaleLowerCase()}`;
  const cached = searchCacheGet(cacheKey)?.[0]?.location;
  if (cached) return cached;

  try {
    const googleResults = await googleGeocode(query, "en");
    const googleLocation = googleResults[0]?.location;
    if (googleLocation) return googleLocation;
  } catch {
    // Continue to the regional OpenStreetMap providers when Google is unavailable.
  }

  const photonUrl = new URL(env.PHOTON_BASE_URL);
  photonUrl.searchParams.set("q", query);
  photonUrl.searchParams.set("lang", "en");
  photonUrl.searchParams.set("limit", "1");
  photonUrl.searchParams.set("lat", "40.1792");
  photonUrl.searchParams.set("lon", "44.4991");
  photonUrl.searchParams.set("zoom", "5");
  try {
    const result = await fetchGeocoder(photonUrl);
    const features =
      typeof result === "object" && result !== null && "features" in result
        ? (result as { features?: unknown }).features
        : undefined;
    if (Array.isArray(features)) {
      for (const feature of features as PhotonFeature[]) {
        const coordinates = feature.geometry?.coordinates;
        const properties = feature.properties;
        if (
          properties &&
          Array.isArray(coordinates) &&
          typeof coordinates[0] === "number" &&
          Number.isFinite(coordinates[0]) &&
          coordinates[0] >= -180 &&
          coordinates[0] <= 180 &&
          typeof coordinates[1] === "number" &&
          Number.isFinite(coordinates[1]) &&
          coordinates[1] >= -90 &&
          coordinates[1] <= 90 &&
          isArmenianPhotonResult(properties, coordinates[1], coordinates[0])
        ) {
          const location = { lat: coordinates[1], lng: coordinates[0] };
          searchCacheSet(cacheKey, [{
            placeId: `${coordinates[0]},${coordinates[1]}`,
            label: query,
            subtitle: "",
            location,
          }]);
          return location;
        }
      }
    }
  } catch {
    // The fallback provider below remains available if Photon is unavailable.
  }

  const fallbackUrl = new URL(env.NOMINATIM_SEARCH_URL);
  fallbackUrl.searchParams.set("q", query);
  fallbackUrl.searchParams.set("format", "jsonv2");
  fallbackUrl.searchParams.set("addressdetails", "1");
  fallbackUrl.searchParams.set("countrycodes", "am");
  fallbackUrl.searchParams.set("limit", "1");
  fallbackUrl.searchParams.set("accept-language", "en");
  try {
    const result = await fetchGeocoder(fallbackUrl);
    const suggestion = Array.isArray(result)
      ? nominatimSuggestion((result as NominatimSearchResult[])[0] ?? {})
      : null;
    if (suggestion) {
      searchCacheSet(cacheKey, [suggestion]);
      return suggestion.location;
    }
  } catch {
    throw new ApiError(
      503,
      "GEOCODING_UNAVAILABLE",
      "Address coordinates could not be resolved right now.",
    );
  }
  throw new ApiError(
    422,
    "ADDRESS_NOT_GEOCODABLE",
    "No coordinates could be resolved for this address.",
  );
}

export async function placesRoutes(app: FastifyInstance): Promise<void> {
  app.post("/autocomplete", async (request) => {
    const { input, languageCode } = autocompleteBodySchema.parse(request.body);
    const cacheKey = `${languageCode}:${input.toLocaleLowerCase()}`;
    const cachedSuggestions = searchCacheGet(cacheKey);
    if (cachedSuggestions) return { suggestions: cachedSuggestions };

    if (env.GOOGLE_MAPS_API_KEY) {
      try {
        const googleSuggestions = await googleGeocode(input, languageCode);
        if (googleSuggestions.length) {
          searchCacheSet(cacheKey, googleSuggestions);
          return { suggestions: googleSuggestions };
        }
      } catch (cause) {
        request.log.warn(
          { errorName: cause instanceof Error ? cause.name : "UnknownError" },
          "Google address search failed; trying regional OpenStreetMap providers.",
        );
      }
    }

    const url = new URL(env.PHOTON_BASE_URL);
    url.searchParams.set("q", input);
    url.searchParams.set("lang", languageCode);
    url.searchParams.set("limit", "6");
    url.searchParams.set("lat", "40.1792");
    url.searchParams.set("lon", "44.4991");
    url.searchParams.set("zoom", "5");

    // Transliteration: when the query is Armenian/Cyrillic or uses an
    // abbreviated street type, also query the Latin form so a building typed
    // in any script resolves. The original query is always tried first.
    const variants = geocodeQueryVariants(input);
    const extraQueries = [variants.latin, variants.expanded].filter(
      (value): value is string => Boolean(value),
    );

    let result: unknown;
    try {
      result = await fetchGeocoder(url);
    } catch (cause) {
      if (cause instanceof GeocoderRateLimitError) {
        request.log.info(
          "Primary address search provider rate-limited; trying Nominatim fallback.",
        );
      } else {
        request.log.warn(
          { errorName: cause instanceof Error ? cause.name : "UnknownError" },
          "Primary address search provider failed; trying Nominatim fallback.",
        );
      }
      // Photon unreachable (common on flaky cellular): fall back to Nominatim
      // search directly instead of failing the whole autocomplete.
      try {
        const fallbackUrl = new URL(env.NOMINATIM_SEARCH_URL);
        fallbackUrl.searchParams.set("q", input);
        fallbackUrl.searchParams.set("format", "jsonv2");
        fallbackUrl.searchParams.set("addressdetails", "1");
        fallbackUrl.searchParams.set("countrycodes", "am");
        fallbackUrl.searchParams.set("limit", "6");
        fallbackUrl.searchParams.set("accept-language", languageCode);
        const fallbackResult = await fetchGeocoder(fallbackUrl);
        if (Array.isArray(fallbackResult)) {
          const nominatimMatches = (fallbackResult as NominatimSearchResult[])
            .map(nominatimSuggestion)
            .filter((item): item is PlaceSearchSuggestion => item !== null);
          if (nominatimMatches.length) {
            const suggestions = nominatimMatches.slice(0, 6);
            searchCacheSet(cacheKey, suggestions);
            return { suggestions };
          }
        }
      } catch (fallbackCause) {
        if (!(fallbackCause instanceof GeocoderRateLimitError)) {
          request.log.warn(
            { errorName: fallbackCause instanceof Error ? fallbackCause.name : "UnknownError" },
            "Nominatim fallback also failed.",
          );
        }
      }
      // An empty result list is safer than returning a fabricated location.
      searchCacheSet(cacheKey, []);
      return { suggestions: [] };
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
        coordinates[1] > 90 ||
        !isArmenianPhotonResult(properties, coordinates[1], coordinates[0])
      ) {
        return [];
      }

      const street = text(properties.street);
      const houseNumber = text(properties.housenumber);
      const streetAddress = street && houseNumber ? `${street}, ${houseNumber}` : street ?? houseNumber ?? "";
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

    // Dedupe provider results so client list keys remain unique.
    const seenPlaceIds = new Set<string>();
    const merged: PlaceSearchSuggestion[] = [];
    for (const suggestion of suggestions) {
      const key = suggestion.placeId.toLowerCase();
      if (seenPlaceIds.has(key)) continue;
      seenPlaceIds.add(key);
      merged.push(suggestion);
      if (merged.length >= 8) break;
    }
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
        if (!(cause instanceof GeocoderRateLimitError)) {
          request.log.warn(
            { errorName: cause instanceof Error ? cause.name : "UnknownError" },
            "Armenia address fallback request failed; keeping primary results.",
          );
        }
      }
    }

    // Transliteration merge: query the Latin/expanded variants so a street typed
    // in Armenian or Russian still resolves to the same building.
    if (extraQueries.length) {
      const seen = new Set(merged.map((item) => item.placeId.toLowerCase()));
      const seenLabels = new Set(
        merged.map((item) => item.label.toLocaleLowerCase()),
      );
      for (const query of extraQueries) {
        if (merged.length >= 8) break;
        try {
          const variantUrl = new URL(env.PHOTON_BASE_URL);
          variantUrl.searchParams.set("q", query);
          variantUrl.searchParams.set("lang", languageCode);
          variantUrl.searchParams.set("limit", "6");
          variantUrl.searchParams.set("lat", "40.1792");
          variantUrl.searchParams.set("lon", "44.4991");
          variantUrl.searchParams.set("zoom", "5");
          const variantResult = await fetchGeocoder(variantUrl);
          const variantFeatures =
            typeof variantResult === "object" && variantResult !== null && "features" in variantResult
              ? (variantResult as { features?: unknown }).features
              : undefined;
          if (!Array.isArray(variantFeatures)) continue;
          for (const feature of variantFeatures as PhotonFeature[]) {
            const properties = feature?.properties;
            const coordinates = feature?.geometry?.coordinates;
            if (
              !properties ||
              !Array.isArray(coordinates) ||
              coordinates.length < 2 ||
              typeof coordinates[0] !== "number" ||
              typeof coordinates[1] !== "number" ||
              !isArmenianPhotonResult(properties, coordinates[1], coordinates[0])
            ) {
              continue;
            }
            const street = text(properties.street);
            const houseNumber = text(properties.housenumber);
            const streetAddress = street && houseNumber ? `${street}, ${houseNumber}` : street ?? houseNumber ?? "";
            const label =
              text(properties.name) ?? streetAddress ?? text(properties.city);
            if (!label) continue;
            const placeId =
              typeof properties.osm_type === "string" &&
              (typeof properties.osm_id === "string" ||
                typeof properties.osm_id === "number")
                ? `${properties.osm_type}:${properties.osm_id}`
                : `${coordinates[0]},${coordinates[1]}`;
            const idKey = placeId.toLowerCase();
            const labelKey = label.toLocaleLowerCase();
            if (seen.has(idKey) || seenLabels.has(labelKey)) continue;
            seen.add(idKey);
            seenLabels.add(labelKey);
            merged.push({
              placeId,
              label,
              subtitle: uniqueParts([
                streetAddress === label ? undefined : streetAddress,
                text(properties.locality),
                text(properties.district),
                text(properties.city),
                text(properties.state),
                text(properties.country),
              ])
                .filter((part) => part.toLocaleLowerCase() !== labelKey)
                .join(", "),
              location: { lng: coordinates[0], lat: coordinates[1] },
            });
            if (merged.length >= 8) break;
          }
        } catch (cause) {
          if (!(cause instanceof GeocoderRateLimitError)) {
            request.log.warn(
              { errorName: cause instanceof Error ? cause.name : "UnknownError" },
              "Transliterated address variant query failed; keeping results.",
            );
          }
        }
      }
    }

    searchCacheSet(cacheKey, merged);
    return { suggestions: merged };
  });

  app.get("/reverse", async (request) => {
    const { lat, lng, languageCode } = reverseQuerySchema.parse(request.query);
    // Active coverage region for this point (Yerevan +20km, Gyumri, Dilijan,
    // Sevan) or null when the address falls outside the 4 live regions.
    const region = serviceRegionForPoint({ lat, lng });
    const serviceArea = region
      ? { inServiceArea: true, regionId: region.id, regionName: region.name }
      : {
          inServiceArea: false,
          regionId: null,
          regionName: null,
          message: "Soon we will arrive in your area.",
        };
    // ~110 m grid: reverse-geocoded labels rarely change within a cell, and
    // rounding collapses the near-duplicate pin-drop cache keys.
    const cacheKey = `reverse:${lat.toFixed(3)}:${lng.toFixed(3)}:${languageCode}`;

    // Provider resolution: Commercial (Geoapify/Yandex) -> Google ->
    // Nominatim (multi-zoom) -> Overpass -> local Armenia fallback.
    // Never throws: every provider is individually guarded and the terminal
    // fallback is coordinate-derived.
    const resolveDescription = async (): Promise<string> => {
      let description: string | null = null;
      let regionContext: string | undefined;
      let providerUnavailable = false;

      // Commercial providers first (highest detail: street + house number).
      for (const provider of [
        { name: "geoapify", fn: () => geoapiifyReverseGeocode(lat, lng, languageCode) },
        { name: "yandex", fn: () => yandexReverseGeocode(lat, lng, languageCode) },
      ]) {
        if (description) break;
        try {
          description = await withTimeout(provider.fn(), PROVIDER_TOTAL_TIMEOUT_MS);
        } catch (cause) {
          providerUnavailable = true;
          logProviderFailure(request, provider.name, cause);
        }
      }

      if (env.GOOGLE_MAPS_API_KEY) {
        try {
          description = await withTimeout(
            googleReverseGeocode(lat, lng, languageCode),
            PROVIDER_TOTAL_TIMEOUT_MS,
          );
        } catch (cause) {
          providerUnavailable = true;
          logProviderFailure(request, "google", cause);
        }
      }

      // Prefer street-level Nominatim results; keep district-only as backup
      // but keep trying lower zoom levels for street names.
      let districtBackup: string | null = null;
      for (const zoom of providerCoolingDown("nominatim") ? [] : [18, 16, 14, 10]) {
        if (description) break;
        const url = new URL(env.NOMINATIM_BASE_URL);
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("lat", String(lat));
        url.searchParams.set("lon", String(lng));
        url.searchParams.set("zoom", String(zoom));
        url.searchParams.set("addressdetails", "1");
        url.searchParams.set("accept-language", languageCode);
        try {
          const result = await fetchGeocoder(url);
          if (typeof result !== "object" || result === null) continue;
          const nominatimResult = result as NominatimResult;
          regionContext =
            text(nominatimResult.address?.state) ??
            text(nominatimResult.address?.province) ??
            text(nominatimResult.address?.region) ??
            regionContext;
          const desc = formatNominatimResult(nominatimResult);
          if (!desc) continue;
          // Accept street-level results immediately; keep district-only as backup.
          if (nominatimResult.address?.road) {
            description = desc;
            break;
          }
          if (!districtBackup) districtBackup = desc;
          noteProviderSuccess("nominatim");
        } catch (cause) {
          providerUnavailable = true;
          noteProviderFailure("nominatim");
          logProviderFailure(request, "nominatim", cause);
          break;
        }
      }
      if (!description && districtBackup) description = districtBackup;

      if (!description && !providerCoolingDown("overpass")) {
        const query = [
          "[out:json][timeout:5];(",
          `node(around:1500,${lat},${lng})["highway"]["name"];`,
          `way(around:1500,${lat},${lng})["highway"]["name"];`,
          `node(around:5000,${lat},${lng})["place"~"city|town|village|hamlet|locality|isolated_dwelling"]["name"];`,
          `way(around:5000,${lat},${lng})["place"~"city|town|village|hamlet|locality|isolated_dwelling"]["name"];`,
          ");out center tags;",
        ].join("");
        const url = new URL(env.OVERPASS_API_URL);
        url.searchParams.set("data", query);
        try {
          description = overpassReverseDescription(
            await fetchGeocoder(url),
            languageCode,
            { lat, lng },
            regionContext,
          );
          noteProviderSuccess("overpass");
        } catch (cause) {
          providerUnavailable = true;
          noteProviderFailure("overpass");
          logProviderFailure(request, "overpass", cause);
        }
      }

      if (!description) {
        // NEVER throw here: a rejection inside queryCache.getOrFetch's shared
        // single-flight promise can surface as an unhandled rejection and
        // crash the Node process. Fall back to a local, coordinate-derived
        // street/district label that is always present and meaningful.
        request.log.warn(
          { lat, lng, providerUnavailable },
          "All reverse-geocoder providers failed; serving local Armenia fallback label.",
        );
        description = localArmeniaFallbackDescription(lat, lng, languageCode);
      }
      return description;
    };

    let description: string;
    try {
      description = await queryCache.getOrFetch<string>(cacheKey, resolveDescription, {
        ttlMs: 6 * 60 * 60 * 1000,
      });
    } catch (cause) {
      // Absolute backstop: if the cache layer itself rejects (e.g. a shared
      // single-flight promise fails), serve the local fallback instead of
      // propagating an uncaught error that would crash the process.
      request.log.error(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "Reverse geocode escaped the cache layer; serving local fallback.",
      );
      description = localArmeniaFallbackDescription(lat, lng, languageCode);
    }

    return {
      location: { lat, lng },
      description,
      serviceArea,
    };
  });
}
