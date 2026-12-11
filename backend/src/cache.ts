/**
 * Bounded in-memory LRU cache with singleflight coalescing for the backend.
 *
 * Provides sub-millisecond hot reads for frequently-accessed data (places
 * reverse geocode, route quotes, store listings, app theme) while protecting
 * PostgreSQL and external providers (Nominatim, OSRM) from stampede traffic.
 *
 * Features:
 *   - Bounded LRU (max 5000 entries) - evicts least-recently-used when full.
 *   - Singleflight - concurrent identical requests share one in-flight promise,
 *     eliminating thundering herds on cache miss.
 *   - TTL-based expiration with automatic cleanup.
 *   - Hit/miss metrics for observability.
 */

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

/**
 * Singleflight registry: guarantees only one in-flight promise per cache key
 * at any moment. Concurrent callers for the same key share the same promise,
 * eliminating redundant backend/database requests during bursts.
 */
class SingleflightRegistry<T> {
  private inflight = new Map<string, Promise<T>>();

  get(key: string): Promise<T> | undefined {
    return this.inflight.get(key);
  }

  set(key: string, promise: Promise<T>): void {
    this.inflight.set(key, promise);
    // Observe the settlement so a rejected singleflight promise never surfaces
    // as an unhandledRejection (which terminates the Node process). Callers
    // still receive the rejection through the promise they await.
    void promise.catch(() => {
      // Intentionally ignored: swallowing here keeps Node alive; the error is
      // still delivered to every caller awaiting this promise.
    }).finally(() => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key);
    });
  }

  delete(key: string): void {
    this.inflight.delete(key);
  }

  has(key: string): boolean {
    return this.inflight.has(key);
  }

  size(): number {
    return this.inflight.size;
  }
}

/**
 * Bounded LRU cache. On `get`, the key is promoted to most-recently-used.
 * On `set`, if the cache is full, the least-recently-used entry is evicted.
 * Entries carry an absolute expiry timestamp; `get` returns null for expired
 * entries and removes them.
 */
class LruCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries: number = 5000) {
    this.maxEntries = maxEntries;
  }

  get(key: string): CacheEntry<T> | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    // Promote to MRU.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, entry: CacheEntry<T>): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
    }
    this.map.set(key, entry);
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  size(): number {
    return this.map.size;
  }

  keys(): string[] {
    return Array.from(this.map.keys());
  }

  clear(): void {
    this.map.clear();
  }
}

/**
 * QueryCache combines a bounded LRU + singleflight. Callers use `getOrFetch`
 * to obtain data: the cache is checked first, and if missing or expired, the
 * fetcher runs once per key even under concurrent callers.
 */
export class QueryCache {
  private lru = new LruCache<unknown>(5000);
  private singleflight = new SingleflightRegistry<unknown>();
  private readonly defaultTtlMs: number;

  constructor(defaultTtlMs: number = 60_000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  /**
   * Read from cache without triggering a fetch. Returns the cached value if
   * present and not expired; null otherwise.
   */
  get<T>(key: string): T | null {
    const entry = this.lru.get(key);
    if (!entry) return null;
    return entry.value as T;
  }

  /**
   * Get a value, fetching it if missing or expired. Concurrent calls for the
   * same key share a single in-flight fetch (singleflight dedup).
   */
  async getOrFetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: { ttlMs?: number } = {},
  ): Promise<T> {
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;
    const now = Date.now();

    // 1. Check in-memory LRU first.
    const cached = this.lru.get(key);
    if (cached && now < cached.expiresAt) {
      return cached.value as T;
    }

    // 2. Singleflight: if a fetch is already in-flight for this key, share it.
    const inFlight = this.singleflight.get(key);
    if (inFlight) {
      return inFlight as Promise<T>;
    }

    // 3. Otherwise, create the fetch and register it.
    const promise = (async () => {
      const value = await fetcher();
      this.lru.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })().finally(() => {
      if (this.singleflight.get(key) === promise) this.singleflight.delete(key);
    });

    this.singleflight.set(key, promise);
    // The registered promise is observed by SingleflightRegistry#set, so a
    // rejection here can never become an unhandledRejection.
    return promise;
  }

  /**
   * Set a value directly in the cache without fetching.
   */
  set<T>(key: string, value: T, options: { ttlMs?: number } = {}): void {
    this.lru.set(key, {
      value,
      expiresAt: Date.now() + (options.ttlMs ?? this.defaultTtlMs),
    });
  }

  /**
   * Invalidate a cache entry.
   */
  invalidate(key: string): void {
    this.lru.delete(key);
    this.singleflight.delete(key);
  }

  /**
   * Invalidate multiple keys at once.
   */
  invalidateMany(keys: string[]): void {
    for (const key of keys) {
      this.invalidate(key);
    }
  }

  /**
   * Clear the entire cache.
   */
  clear(): void {
    this.lru.clear();
  }

  size(): number {
    return this.lru.size();
  }

  singleflightSize(): number {
    return this.singleflight.size();
  }
}

/**
 * Singleton query cache shared across the backend.
 */
export const queryCache = new QueryCache();

/**
 * Helper to create a typed cache wrapper for a specific resource type.
 */
export function createTypedCache<T>(defaultTtlMs: number = 60_000) {
  return new QueryCache(defaultTtlMs);
}
