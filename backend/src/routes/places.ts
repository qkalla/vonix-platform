import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../config.js";
import { ApiError } from "../errors.js";
import { redis } from "../redis.js";

const reverseQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
  languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
  snap: z.enum(["0", "1"]).default("1"),
});
const autocompleteBodySchema = z.object({
  input: z.string().trim().min(2).max(200),
  languageCode: z.enum(["en", "hy", "ru", "fr"]).default("en"),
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
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const REDIS_TTL_S = 24 * 60 * 60;
const MAX_CACHE_SIZE = 1_000;
const MIN_REQUEST_INTERVAL_MS = 1_000;
const cache = new Map<string, { description: string; expiresAt: number }>();
const searchCache = new Map<
  string,
  { suggestions: PlaceSearchSuggestion[]; expiresAt: number }
>();
let requestQueue: Promise<void> = Promise.resolve();
let lastProviderRequestAt = 0;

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

export type PlaceEntrance = { lat: number; lng: number; label?: string };

type PlaceSearchSuggestion = {
  placeId: string;
  label: string;
  subtitle: string;
  location: { lat: number; lng: number };
  /** Clean primary title: POI name or "Street, House Number" — never "Near …". */
  title: string;
  /** Normalized POI class so clients render the right icon. */
  category: PlaceCategory;
  /** Building entrances for curbside pickup snapping, when the provider has them. */
  entrances?: PlaceEntrance[];
};

type NominatimSearchResult = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
  category?: string;
  type?: string;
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
  const category = inferPlaceCategory(
    item.category,
    item.type,
    item.name,
    road,
  );
  const title = label.slice(0, 120);
  return {
    placeId,
    label: title,
    subtitle: withCategoryPrefix(subtitle, category).slice(0, 160),
    location: { lng: lon, lat },
    title,
    category,
  };
}

type PhotonFeature = {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, unknown>;
};

type YerevanPoi = {
  names: string[];
  lat: number;
  lng: number;
  subtitle: string;
};

// Built-in Yerevan landmark/district index. Keeps mall, square, street and
// district searches instant and reliable even when the geocoding providers
// are slow or unreachable on cellular data.
const YEREVAN_POIS: YerevanPoi[] = [
  { names: ["erebuni mall", "mall erebuni", "erebuni shopping"], lat: 40.1597, lng: 44.4583, subtitle: "Erebuni, Yerevan" },
  { names: ["dalma garden mall", "dalma garden", "dalma mall"], lat: 40.1897, lng: 44.4867, subtitle: "Arabkir, Yerevan" },
  { names: ["yerevan mall", "city center yerevan", "yerevan city mall"], lat: 40.1792, lng: 44.5151, subtitle: "Kentron, Yerevan" },
  { names: ["republic square", "main square yerevan", "central square"], lat: 40.1872, lng: 44.5152, subtitle: "Kentron, Yerevan" },
  { names: ["opera house", "yerevan opera", "opera square"], lat: 40.1925, lng: 44.5143, subtitle: "Kentron, Yerevan" },
  { names: ["cascades", "the cascade", "yerevan cascade"], lat: 40.1911, lng: 44.5016, subtitle: "Kentron, Yerevan" },
  { names: ["northern avenue", "north avenue yerevan"], lat: 40.1867, lng: 44.5083, subtitle: "Kentron, Yerevan" },
  { names: ["abovyan street", "abovyan st", "abovyan ave"], lat: 40.1875, lng: 44.5100, subtitle: "Kentron, Yerevan" },
  { names: ["mashtots avenue", "mashtots ave", "mashtots st"], lat: 40.1830, lng: 44.5130, subtitle: "Kentron, Yerevan" },
  { names: ["komitas avenue", "komitas ave", "komitas st"], lat: 40.1860, lng: 44.5190, subtitle: "Kentron, Yerevan" },
  { names: ["tigran mets street", "tigran mets", "tigran metz"], lat: 40.1815, lng: 44.5135, subtitle: "Kentron, Yerevan" },
  { names: ["amiryan street", "amiryan st"], lat: 40.1818, lng: 44.5105, subtitle: "Kentron, Yerevan" },
  { names: ["saryan street", "saryan st"], lat: 40.1868, lng: 44.5160, subtitle: "Kentron, Yerevan" },
  { names: ["pushkin street", "pushkin st"], lat: 40.1835, lng: 44.5110, subtitle: "Kentron, Yerevan" },
  { names: ["tumanyan street", "tumanyan st"], lat: 40.1845, lng: 44.5170, subtitle: "Kentron, Yerevan" },
  { names: ["baghramyan street", "baghramyan ave", "baghramyan st"], lat: 40.1900, lng: 44.5120, subtitle: "Kentron, Yerevan" },
  { names: ["isakov avenue", "isakov ave"], lat: 40.1915, lng: 44.5060, subtitle: "Kentron, Yerevan" },
  { names: ["kievyan street", "kievyan st"], lat: 40.1880, lng: 44.5200, subtitle: "Kentron, Yerevan" },
  { names: ["nalbandyan street", "nalbandyan st"], lat: 40.1830, lng: 44.5080, subtitle: "Kentron, Yerevan" },
  { names: ["charents street", "charents ave", "charents st"], lat: 40.1950, lng: 44.5050, subtitle: "Kentron, Yerevan" },
  { names: ["sayat nova street", "sayat nova", "sayat-nova st"], lat: 40.1850, lng: 44.5060, subtitle: "Kentron, Yerevan" },
  { names: ["moscow street", "moscow st", "moskovyan st"], lat: 40.1840, lng: 44.5080, subtitle: "Kentron, Yerevan" },
  { names: ["paronyan street", "paronyan st"], lat: 40.1842, lng: 44.5102, subtitle: "Kentron, Yerevan" },
  { names: ["teryan street", "teryan st"], lat: 40.1825, lng: 44.5145, subtitle: "Kentron, Yerevan" },
  { names: ["spandarjan street", "spandarjan st"], lat: 40.1838, lng: 44.5128, subtitle: "Kentron, Yerevan" },
  { names: ["zeytunyan street", "zeytunyan st"], lat: 40.1820, lng: 44.5118, subtitle: "Kentron, Yerevan" },
  { names: ["kentron", "kentron district", "centre district"], lat: 40.1850, lng: 44.5150, subtitle: "District, Yerevan" },
  { names: ["arabkir", "arabkir district"], lat: 40.1900, lng: 44.4850, subtitle: "District, Yerevan" },
  { names: ["erebuni district", "erebuni", "erebuni area"], lat: 40.1600, lng: 44.4550, subtitle: "District, Yerevan" },
  { names: ["erebuni street", "erebuni st"], lat: 40.1635, lng: 44.4620, subtitle: "Erebuni, Yerevan" },
  { names: ["malatia-sebastia", "malatia", "malatia sebastia"], lat: 40.1600, lng: 44.4750, subtitle: "District, Yerevan" },
  { names: ["nor nork", "nor-nork", "nornork"], lat: 40.1450, lng: 44.4900, subtitle: "District, Yerevan" },
  { names: ["avan", "avan district"], lat: 40.2050, lng: 44.5250, subtitle: "District, Yerevan" },
  { names: ["shengavit", "shengavit district"], lat: 40.1550, lng: 44.4800, subtitle: "District, Yerevan" },
  { names: ["komitas district", "komitas area"], lat: 40.1800, lng: 44.4700, subtitle: "District, Yerevan" },
  { names: ["zvartnots airport", "zvartnots", "zvartnots intl"], lat: 40.1472, lng: 44.3959, subtitle: "Zvartnots, Yerevan" },
  { names: ["hrazdan gorge", "hrazdan", "hrazdan river"], lat: 40.1950, lng: 44.4900, subtitle: "Yerevan" },
  { names: ["lake yerevan", "yerevan lake"], lat: 40.1350, lng: 44.5200, subtitle: "Yerevan" },
  { names: ["kakavaberd", "kakavaberd hill"], lat: 40.1750, lng: 44.4700, subtitle: "Yerevan" },
  { names: ["verin nork", "verin-nork"], lat: 40.1400, lng: 44.4800, subtitle: "Yerevan" },
  { names: ["nork-marash", "nork marash"], lat: 40.1500, lng: 44.4700, subtitle: "Yerevan" },
  { names: ["surengavan", "surenavan"], lat: 40.1750, lng: 44.4950, subtitle: "Yerevan" },
  { names: ["silikian", "silikyan street"], lat: 40.2050, lng: 44.4900, subtitle: "Yerevan" },
  { names: ["kanaker-zeytun", "kanaker zeytun"], lat: 40.2150, lng: 44.5400, subtitle: "Yerevan" },
  { names: ["nor-kharberd", "nor kharberd"], lat: 40.2300, lng: 44.5500, subtitle: "Yerevan" },
  { names: ["arevaban", "arevaban district"], lat: 40.2000, lng: 44.5100, subtitle: "Yerevan" },
  { names: ["dzorogh", "dzorogh district"], lat: 40.2050, lng: 44.5200, subtitle: "Yerevan" },
  { names: ["vardanants street", "vardanants st"], lat: 40.1950, lng: 44.5050, subtitle: "Yerevan" },
  { names: ["maysoryan street", "maysoryan st"], lat: 40.1880, lng: 44.5020, subtitle: "Yerevan" },
  { names: ["alaverdyan street", "alaverdyan st"], lat: 40.1800, lng: 44.5050, subtitle: "Yerevan" },
  { names: ["pioneer street", "pioneer st", "pioner"], lat: 40.1780, lng: 44.4880, subtitle: "Yerevan" },
];

// Armenian and Russian queries cannot match the Latin POI index directly.
// Transliterate both scripts to Latin so "Էրեբունի" / "Эребуни" hit the same
// entries as "erebuni" without needing duplicate name tables.
const ARMENIAN_LATIN: Record<string, string> = {
  "ա": "a", "բ": "b", "գ": "g", "դ": "d", "ե": "e", "զ": "z", "է": "e",
  "ը": "e", "թ": "t", "ժ": "zh", "ի": "i", "լ": "l", "խ": "kh", "ծ": "c",
  "կ": "k", "հ": "h", "ձ": "j", "ղ": "gh", "ճ": "ch", "մ": "m", "յ": "y",
  "ն": "n", "շ": "sh", "ո": "o", "չ": "ch", "պ": "p", "ջ": "j", "ռ": "r",
  "ս": "s", "վ": "v", "տ": "t", "ր": "r", "ց": "c", "ւ": "w", "փ": "p",
  "ք": "q", "օ": "o", "ֆ": "f",
};
const CYRILLIC_LATIN: Record<string, string> = {
  "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
  "ж": "zh", "з": "z", "и": "i", "й": "i", "к": "k", "л": "l", "м": "m",
  "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
  "ф": "f", "х": "kh", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sh",
  "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
};

function transliterateQuery(value: string): string {
  // "ու" is a single vowel sound (u), not ւ(w)+ու — collapse it first so
  // "էրեբունի" transliterates to "erebuni", not "erebwuni".
  const prepared = value.toLocaleLowerCase().replace(/ու/g, "u");
  let out = "";
  for (const char of prepared) {
    out += ARMENIAN_LATIN[char] ?? CYRILLIC_LATIN[char] ?? char;
  }
  return out.replace(/\s+/g, " ").trim();
}

function normalizePoiText(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchYerevanPois(input: string): PlaceSearchSuggestion[] {
  const rawQuery = normalizePoiText(input);
  if (rawQuery.length < 3) return [];
  // Latin form plus transliterated Armenian/Russian forms, deduped.
  const variants = [...new Set(
    [rawQuery, transliterateQuery(rawQuery)].filter((v) => v.length >= 3),
  )];
  const scored: { poi: YerevanPoi; score: number; name: string }[] = [];
  for (const poi of YEREVAN_POIS) {
    for (const rawName of poi.names) {
      const name = normalizePoiText(rawName);
      if (!name) continue;
      let score = 0;
      for (const variant of variants) {
        const variantTokens = variant.split(" ");
        let variantScore = 0;
        if (name === variant) variantScore = 100;
        else if (name.startsWith(variant) || variant.startsWith(name)) variantScore = 80;
        else if (name.includes(variant) || variant.includes(name)) variantScore = 60;
        else {
          const nameTokens = name.split(" ");
          const overlap = variantTokens.filter((token) =>
            nameTokens.some((part) => part === token || part.startsWith(token)),
          ).length;
          if (overlap >= Math.min(2, variantTokens.length) && overlap === variantTokens.length) {
            variantScore = 40 + overlap * 5;
          } else if (overlap > 0 && variantTokens.length <= 2) {
            variantScore = 30 + overlap * 5;
          }
        }
        score = Math.max(score, variantScore);
      }
      if (score > 0) {
        scored.push({ poi, score, name });
        break;
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const results: PlaceSearchSuggestion[] = [];
  for (const { poi, name } of scored) {
    const key = `${poi.lat},${poi.lng}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const title = name
      .split(" ")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
    const category = inferPlaceCategory(name, poi.subtitle);
    results.push({
      placeId: `yerevan-poi:${key}`,
      label: title,
      subtitle: withCategoryPrefix(poi.subtitle, category),
      location: { lat: poi.lat, lng: poi.lng },
      title,
      category,
    });
    if (results.length >= 4) break;
  }
  return results;
}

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

const CATEGORY_DISPLAY: Record<PlaceCategory, string> = {
  hospital: "Hospital",
  pharmacy: "Pharmacy",
  school: "School",
  airport: "Airport",
  mall: "Mall",
  supermarket: "Supermarket",
  restaurant: "Restaurant",
  cafe: "Cafe",
  park: "Park",
  street: "Street",
  saved: "Saved",
  other: "Place",
};

/**
 * Infer the normalized POI category from OSM/Nominatim class tokens and name
 * keywords. Order matters: specific classes win over generic ones.
 */
export function inferPlaceCategory(...sources: Array<string | undefined>): PlaceCategory {
  const haystack = sources
    .filter((v): v is string => Boolean(v))
    .join(" ")
    .toLocaleLowerCase();
  if (!haystack) return "other";
  if (/hospital|clinic|polyclinic|doctor|medical|health_?care|medical_?centre/.test(haystack)) return "hospital";
  if (/pharmacy|chemist|drug_?store/.test(haystack)) return "pharmacy";
  if (/school|university|college|kindergarten|academy/.test(haystack)) return "school";
  if (/airport|aerodrome|aeroway/.test(haystack)) return "airport";
  if (/mall|shopping_?centre|shopping_?center/.test(haystack)) return "mall";
  if (/supermarket|grocery|greengrocer|convenience/.test(haystack)) return "supermarket";
  if (/restaurant|fast_?food|food_?court|cafe|coffee|bakery|bar$|pub$/.test(haystack)) {
    return /cafe|coffee/.test(haystack) ? "cafe" : "restaurant";
  }
  if (/park|garden|playground|recreation|pitch/.test(haystack)) return "park";
  if (/street|road|avenue|lane|boulevard|highway|square$/.test(haystack)) return "street";
  return "other";
}

/** Prefix the subtitle with the category label for non-street POIs. */
function withCategoryPrefix(subtitle: string, category: PlaceCategory): string {
  if (category === "street" || category === "other" || category === "saved") {
    return subtitle;
  }
  const prefix = CATEGORY_DISPLAY[category];
  return subtitle ? `${prefix} · ${subtitle}` : prefix;
}

function formatDescription(address: NominatimAddress | undefined): string | null {
  if (!address) return null;
  const road = text(address.road) ?? text(address.pedestrian) ?? text(address.footway);
  const houseNumber = text(address.house_number);
  // OSM often lacks house numbers in Yerevan: fall back to the bare street
  // name so the primary label stays clean ("Abovyan Ave", never "Near …").
  const street = houseNumber
    ? [houseNumber, road].filter(Boolean).join(" ")
    : road ?? "";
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

type OsrmNearestResponse = {
  code?: unknown;
  waypoints?: { location?: unknown; name?: unknown; distance?: unknown }[];
};

/**
 * Snap a coordinate to the nearest drivable road via the self-hosted OSRM
 * /nearest service — the magnetic pin lands on the pickup curb instead of an
 * arbitrary rooftop. ~5-15 ms on the local router; failures return null.
 */
async function fetchRoadSnap(
  lat: number,
  lng: number,
): Promise<{ lat: number; lng: number; street?: string; distanceM?: number } | null> {
  try {
    const url = new URL(
      `/nearest/v1/driving/${lng},${lat}`,
      `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
    );
    url.searchParams.set("number", "1");
    url.searchParams.set("radiuses", "75");
    const response = await fetch(url, {
      signal: AbortSignal.timeout(2_500),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as OsrmNearestResponse;
    const waypoint = Array.isArray(body.waypoints) ? body.waypoints[0] : null;
    const location = waypoint?.location;
    if (
      body.code !== "Ok" ||
      !Array.isArray(location) ||
      location.length < 2 ||
      typeof location[0] !== "number" ||
      typeof location[1] !== "number"
    ) {
      return null;
    }
    return {
      lng: location[0],
      lat: location[1],
      ...(typeof waypoint?.name === "string" && waypoint.name
        ? { street: waypoint.name }
        : {}),
      ...(typeof waypoint?.distance === "number"
        ? { distanceM: Math.round(waypoint.distance) }
        : {}),
    };
  } catch {
    return null;
  }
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

function searchCacheKey(key: string): string {
  return `places:search:${key}`;
}

async function searchCacheGet(key: string): Promise<PlaceSearchSuggestion[] | null> {
  const local = searchCacheGetLocal(key);
  if (local) return local;
  try {
    const raw = await redis.get(searchCacheKey(key));
    if (raw) {
      const parsed = JSON.parse(raw) as PlaceSearchSuggestion[];
      if (Array.isArray(parsed) && parsed.length) {
        searchCacheSetLocal(key, parsed);
        return parsed;
      }
    }
  } catch {
    // Redis unavailable — memory cache still serves
  }
  return null;
}

function searchCacheGetLocal(key: string): PlaceSearchSuggestion[] | null {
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

function searchCacheSetLocal(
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

async function searchCacheSet(
  key: string,
  suggestions: PlaceSearchSuggestion[],
): Promise<void> {
  searchCacheSetLocal(key, suggestions);
  try {
    await redis.set(
      searchCacheKey(key),
      JSON.stringify(suggestions),
      "EX",
      REDIS_TTL_S,
    );
  } catch {
    // Redis write failure is non-fatal; memory cache still serves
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
    const cachedSuggestions = await searchCacheGet(cacheKey);
    if (cachedSuggestions) return { suggestions: cachedSuggestions };

    // Built-in Yerevan index first: landmark/district hits are instant and
    // keep working even when both providers are unreachable.
    const poiSuggestions = matchYerevanPois(input);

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
        "Primary address search provider failed; trying Nominatim fallback.",
      );
      // Photon unreachable (common on flaky cellular): fall back to Nominatim
      // search directly instead of failing the whole autocomplete.
      try {
        const fallbackUrl = new URL(env.NOMINATIM_SEARCH_URL);
        fallbackUrl.searchParams.set("q", input);
        fallbackUrl.searchParams.set("format", "jsonv2");
        fallbackUrl.searchParams.set("addressdetails", "1");
        fallbackUrl.searchParams.set("countrycodes", "am");
        fallbackUrl.searchParams.set("limit", "6");
        // Yerevan viewbox bias (left,top,right,bottom): prefer in-city hits
        // without excluding country-wide matches.
        fallbackUrl.searchParams.set("viewbox", "44.36,40.28,44.62,40.06");
        fallbackUrl.searchParams.set("accept-language", languageCode);
        const fallbackResult = await fetchGeocoder(fallbackUrl);
        if (Array.isArray(fallbackResult)) {
          const nominatimMatches = (fallbackResult as NominatimSearchResult[])
            .map(nominatimSuggestion)
            .filter((item): item is PlaceSearchSuggestion => item !== null);
          if (nominatimMatches.length || poiSuggestions.length) {
            const seen = new Set(poiSuggestions.map((p) => p.placeId.toLowerCase()));
            const merged = [...poiSuggestions];
            for (const suggestion of nominatimMatches) {
              const key = suggestion.placeId.toLowerCase();
              if (seen.has(key)) continue;
              seen.add(key);
              merged.push(suggestion);
              if (merged.length >= 6) break;
            }
            await searchCacheSet(cacheKey, merged);
            return { suggestions: merged };
          }
        }
      } catch (fallbackCause) {
        request.log.warn(
          { errorName: fallbackCause instanceof Error ? fallbackCause.name : "UnknownError" },
          "Nominatim fallback also failed.",
        );
      }
      if (poiSuggestions.length) {
        await searchCacheSet(cacheKey, poiSuggestions);
        return { suggestions: poiSuggestions };
      }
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
      const category = inferPlaceCategory(
        text(properties.osm_key),
        text(properties.osm_value),
        text(properties.type),
        text(properties.name),
        street,
      );
      const title = label.slice(0, 120);
      return [{
        placeId,
        label: title,
        subtitle: withCategoryPrefix(subtitle, category).slice(0, 160),
        location: { lng: coordinates[0], lat: coordinates[1] },
        title,
        category,
      }];
    });

    // POI index hits rank first (instant landmark matches), provider results
    // fill the rest; dedupe by placeId keeps rows unique for client keys.
    const seenPoiIds = new Set<string>();
    const merged: PlaceSearchSuggestion[] = [];
    for (const suggestion of [...poiSuggestions, ...suggestions]) {
      const key = suggestion.placeId.toLowerCase();
      if (seenPoiIds.has(key)) continue;
      seenPoiIds.add(key);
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
        fallbackUrl.searchParams.set("viewbox", "44.36,40.28,44.62,40.06");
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

    await searchCacheSet(cacheKey, merged);
    return { suggestions: merged };
  });

  app.get("/reverse", async (request) => {
    const { lat, lng, languageCode, snap } = reverseQuerySchema.parse(
      request.query,
    );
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

    const geocoded =
      typeof result === "object" && result !== null
        ? (result as NominatimResult)
        : {};
    const address = geocoded.address;
    const description = formatDescription(address);
    if (!description) {
      throw new ApiError(
        404,
        "ADDRESS_NOT_FOUND",
        "No readable address was found for this location.",
      );
    }

    // Structured place card: clean title (never a bare "Near …" string),
    // category-prefixed subtitle and normalized POI class for client icons.
    const road =
      text(address?.road) ??
      text(address?.pedestrian) ??
      text(address?.footway);
    const houseNumber = text(address?.house_number);
    const streetTitle = houseNumber
      ? [houseNumber, road].filter(Boolean).join(" ")
      : road ?? "";
    const locality =
      text(address?.neighbourhood) ??
      text(address?.suburb) ??
      text(address?.city_district);
    const city =
      text(address?.city) ??
      text(address?.town) ??
      text(address?.village) ??
      text(address?.municipality);
    const poiName = text(geocoded.name);
    const category = inferPlaceCategory(
      geocoded.category,
      geocoded.type,
      poiName,
      road,
    );
    const title = (poiName ?? streetTitle).slice(0, 120);
    const subtitle = withCategoryPrefix(
      uniqueParts([
        streetTitle && streetTitle !== title ? streetTitle : undefined,
        locality,
        city,
        "Armenia",
      ]).join(", "),
      category,
    ).slice(0, 160);
    const place = {
      title: title || description.slice(0, 120),
      subtitle: subtitle || description.slice(0, 160),
      category,
      entrances: [] as PlaceEntrance[],
    };

    const roadSnap =
      snap === "1" ? await fetchRoadSnap(lat, lng) : null;
    cacheSet(cacheKey, description);
    return {
      location: { lat, lng },
      description,
      place,
      ...(roadSnap ? { roadSnap } : {}),
    };
  });
}
