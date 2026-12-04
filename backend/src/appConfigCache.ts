import { createHash } from "node:crypto";

const CONFIG_CACHE_TTL_MS = 30_000;
const MAX_ENTRIES = 32;

const cache = new Map<
  string,
  { body: unknown; etag: string; expiresAt: number }
>();

export function buildConfigEtag(body: unknown): string {
  return `"${createHash("sha1").update(JSON.stringify(body)).digest("hex")}"`;
}

export function getCachedAppConfig(
  key: string,
): { body: unknown; etag: string } | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  // Refresh LRU position.
  cache.delete(key);
  cache.set(key, entry);
  return { body: entry.body, etag: entry.etag };
}

export function setCachedAppConfig(
  key: string,
  body: unknown,
  etag: string,
): void {
  cache.delete(key);
  cache.set(key, { body, etag, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS });
  if (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
}

/** Drop all cached /config responses — call after config/banner writes. */
export function invalidateAppConfigCache(): void {
  cache.clear();
}
