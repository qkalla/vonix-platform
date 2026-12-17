import type { AppLanguage } from "@/services/language";

/** Armenia-wide bounding box used for client-side geocoding fallbacks so
 *  autocomplete and reverse geocoding cover all Armenian cities, streets, and
 *  villages (strictly within Armenia bounds) when the Vonix backend is
 *  unavailable. Format: west,south,east,north. */
const ARMENIA_BBOX = "43.45,38.8,46.65,41.3";

export type GeoPlace = {
  id: string;
  label: string;
  subtitle: string;
  location: { lat: number; lng: number };
  source: "vonix" | "photon" | "nominatim";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function asNumber(value: unknown): number | null {
  return num(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/** Vonix-hosted places autocomplete. Returns empty when the backend is down. */
async function fetchVonixPlaces(
  input: string,
  language: AppLanguage,
  signal: AbortSignal | undefined,
): Promise<GeoPlace[]> {
  const { API_BASE_URL } = await import("@/config");
  if (!API_BASE_URL) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  const forward = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", forward, { once: true });
  }
  try {
    const response = await fetch(
      `${API_BASE_URL.replace(/\/+$/, "")}/v1/places/autocomplete`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input, languageCode: language }),
        signal: controller.signal,
      },
    );
    if (!response.ok) return [];
    const body = await response.json();
    if (!isRecord(body) || !Array.isArray(body.suggestions)) return [];
    const results: GeoPlace[] = [];
    for (const item of body.suggestions) {
      if (!isRecord(item)) continue;
      const id = asString(item.placeId ?? item.id);
      const label = asString(item.label ?? item.name ?? item.title);
      const subtitle =
        asString(item.subtitle ?? item.address ?? "") ?? "";
      const location = item.location;
      const lat = isRecord(location) ? asNumber(location.lat) : null;
      const lng = isRecord(location) ? asNumber(location.lng) : null;
      if (!id || !label || lat === null || lng === null) continue;
      results.push({
        id,
        label,
        subtitle,
        location: { lat, lng },
        source: "vonix",
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}

/** Photon geocoding bounded to Yerevan. */
async function fetchPhotonPlaces(
  input: string,
  signal: AbortSignal | undefined,
): Promise<GeoPlace[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  const forward = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", forward, { once: true });
  }
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
      input,
    )}&bbox=${ARMENIA_BBOX}&limit=8`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return [];
    const body = await response.json();
    if (!isRecord(body) || !Array.isArray(body.features)) return [];
    const results: GeoPlace[] = [];
    for (const feature of body.features) {
      if (!isRecord(feature)) continue;
      const props = feature.properties;
      if (!isRecord(props)) continue;
      const geometry = feature.geometry;
      if (!isRecord(geometry) || !Array.isArray(geometry.coordinates)) continue;
      const coords = geometry.coordinates;
      const lng = asNumber(coords[0]);
      const lat = asNumber(coords[1]);
      if (lat === null || lng === null) continue;
      const name =
        asString(props.name) ||
        asString(props.street) ||
        input;
      const parts = [
        props.housenumber,
        props.street,
        props.city,
        props.district,
        props.region,
        props.country,
      ].filter((p): p is string => typeof p === "string" && p.trim().length > 0);
      const subtitle = parts.join(", ") || "Yerevan, Armenia";
      results.push({
        id: `photon-${asString(props.osm_id ?? props.name ?? input) ?? input}`,
        label: name,
        subtitle,
        location: { lat, lng },
        source: "photon",
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}

/** Nominatim geocoding bounded to Yerevan. */
async function fetchNominatimPlaces(
  input: string,
  signal: AbortSignal | undefined,
): Promise<GeoPlace[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  const forward = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", forward, { once: true });
  }
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      input,
    )}&viewbox=${ARMENIA_BBOX}&bounded=1&limit=8&countrycodes=am&accept-language=hy,ru,en`;
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "Accept-Language": "hy,ru,en",
        "User-Agent": "VonixApp/1.0 (geocoding fallback)",
      },
    });
    if (!response.ok) return [];
    const body = await response.json();
    if (!Array.isArray(body)) return [];
    const results: GeoPlace[] = [];
    for (const item of body) {
      if (!isRecord(item)) continue;
      const lat = asNumber(item.lat);
      const lng = asNumber(item.lon);
      if (lat === null || lng === null) continue;
      const displayName = asString(item.display_name) ?? "";
      const parts = displayName.split(",");
      const name = parts[0]?.trim() || input;
      const subtitle = parts.slice(1).join(",").trim() || "Yerevan, Armenia";
      results.push({
        id: `nominatim-${asString(item.place_id ?? item.osm_id ?? input) ?? input}`,
        label: name,
        subtitle,
        location: { lat, lng },
        source: "nominatim",
      });
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forward);
  }
}

/**
 * Live Yerevan-bounded place search. Queries the Vonix backend places endpoint
 * first; if it returns empty or fails, falls back to Photon then Nominatim,
 * both bounded to Yerevan (40.06–40.28, 44.36–44.62).
 */
export async function searchLivePlaces(
  input: string,
  signal?: AbortSignal,
  language: AppLanguage = "en",
): Promise<GeoPlace[]> {
  const query = input.trim();
  if (query.length < 2) return [];
  const controller = new AbortController();
  if (signal) {
    signal.addEventListener(
      "abort",
      () => controller.abort(signal.reason),
      { once: true },
    );
  }
  // 1. Vonix backend first.
  const vonix = await fetchVonixPlaces(query, language, controller.signal);
  if (vonix.length > 0) return vonix;
  // 2. Photon fallback.
  const photon = await fetchPhotonPlaces(query, controller.signal);
  if (photon.length > 0) return photon;
  // 3. Nominatim fallback.
  return fetchNominatimPlaces(query, controller.signal);
}
