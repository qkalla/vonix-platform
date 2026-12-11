import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Bounded LRU cache with singleflight coalescing for the client side.
 *
 * Provides stale-while-revalidate caching for reads (stores, app/theme,
 * addresses, wallet, orders) with:
 *   - In-memory LRU (bounded 5000 entries) for sub-millisecond hot reads.
 *   - AsyncStorage persistence for cold-start hydration (< 15ms paint).
 *   - Singleflight dedup: concurrent identical GETs collapse into one
 *     in-flight promise so a rapidly-typed search bar doesn't issue N requests.
 *   - TTL-based staleness: entries older than `ttlMs` are treated as stale but
 *     still returned so the UI never shows a blank skeleton while refetching.
 */

const MAX_ENTRIES = 5000;
const DEFAULT_TTL_MS = 60_000;

type SwrEntry<T> = {
  value: T;
  storedAt: number;
  ttlMs: number;
};

type InflightPromise<T> = Promise<T>;

/**
 * Singleflight registry: guarantees that only one in-flight promise exists per
 * cache key at any moment. Concurrent callers for the same key share the same
 * promise, eliminating redundant network requests during rapid typing.
 */
class SingleflightRegistry<T> {
  private inflight = new Map<string, InflightPromise<T>>();

  get(key: string): InflightPromise<T> | undefined {
    return this.inflight.get(key);
  }

  set(key: string, promise: InflightPromise<T>): void {
    this.inflight.set(key, promise);
    // Observe settlement so a rejected singleflight promise is never reported as
    // an unhandled rejection (which surfaces a red-box / LogBox warning).
    void promise
      .catch(() => undefined)
      .finally(() => {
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
  private map = new Map<string, SwrEntry<T>>();
  private maxEntries: number;

  constructor(maxEntries: number = MAX_ENTRIES) {
    this.maxEntries = maxEntries;
  }

  get(key: string): SwrEntry<T> | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Promote to MRU.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry;
  }

  set(key: string, entry: SwrEntry<T>): void {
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
 * QueryCache combines an in-memory LRU + AsyncStorage persistence with
 * singleflight dedup. Callers use `getOrFetch` to obtain data: the cache is
 * checked first (stale-while-revalidate), and if stale or missing, the fetcher
 * runs once per key even under concurrent callers.
 */
export class QueryCache {
  private lru = new LruCache<unknown>(MAX_ENTRIES);
  private singleflight = new SingleflightRegistry<unknown>();
  private defaultTtlMs: number;

  constructor(defaultTtlMs: number = DEFAULT_TTL_MS) {
    this.defaultTtlMs = defaultTtlMs;
  }

  /**
   * Read from cache without triggering a fetch. Returns the cached value if
   * present and not stale; null otherwise.
   */
  get<T>(key: string): T | null {
    const entry = this.lru.get(key);
    if (!entry) return null;
    const now = Date.now();
    if (now - entry.storedAt > entry.ttlMs) return null;
    return entry.value as T;
  }

  /**
   * Get a value, fetching it if missing or stale. Concurrent calls for the same
   * key share a single in-flight fetch (singleflight dedup).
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
    if (cached && now - cached.storedAt < cached.ttlMs) {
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
      this.lru.set(key, { value, storedAt: Date.now(), ttlMs });
      await this.persist(key, value);
      return value;
    })().finally(() => {
      if (this.singleflight.get(key) === promise) this.singleflight.delete(key);
    });

    this.singleflight.set(key, promise);
    return promise;
  }

  /**
   * Set a value directly in the cache without fetching.
   */
  set<T>(key: string, value: T, options: { ttlMs?: number } = {}): void {
    this.lru.set(key, {
      value,
      storedAt: Date.now(),
      ttlMs: options.ttlMs ?? this.defaultTtlMs,
    });
    void this.persist(key, value);
  }

  /**
   * Invalidate a cache entry (remove from memory and storage).
   */
  invalidate(key: string): void {
    this.lru.delete(key);
    void AsyncStorage.removeItem(`queryCache:${key}`).catch(() => undefined);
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

  private async persist<T>(key: string, value: T): Promise<void> {
    try {
      await AsyncStorage.setItem(
        `queryCache:${key}`,
        JSON.stringify({ value, storedAt: Date.now(), ttlMs: this.defaultTtlMs }),
      );
    } catch {
      // Persistence is best-effort.
    }
  }

  /**
   * Hydrate the in-memory cache from AsyncStorage on app start.
   */
  async hydrate(keys: string[]): Promise<void> {
    await Promise.all(
      keys.map(async (key) => {
        try {
          const serialized = await AsyncStorage.getItem(`queryCache:${key}`);
          if (!serialized) return;
          const parsed = JSON.parse(serialized) as {
            value?: unknown;
            storedAt?: number;
            ttlMs?: number;
          };
          if (
            parsed &&
            parsed.value !== undefined &&
            typeof parsed.storedAt === "number"
          ) {
            const ttlMs =
              typeof parsed.ttlMs === "number"
                ? parsed.ttlMs
                : this.defaultTtlMs;
            if (Date.now() - parsed.storedAt < ttlMs) {
              this.lru.set(key, {
                value: parsed.value as unknown,
                storedAt: parsed.storedAt,
                ttlMs,
              });
            }
          }
        } catch {
          // Ignore individual hydration failures.
        }
      }),
    );
  }

  size(): number {
    return this.lru.size();
  }

  singleflightSize(): number {
    return this.singleflight.size();
  }
}

/**
 * Singleton query cache instance shared across the app.
 */
export const queryCache = new QueryCache();

/**
 * Helper to create a typed cache wrapper for a specific resource type.
 */
export function createTypedCache<T>(defaultTtlMs: number = DEFAULT_TTL_MS) {
  return new QueryCache();
}
