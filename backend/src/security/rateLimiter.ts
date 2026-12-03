/**
 * Dependency-free sliding-window rate limiter keyed by client IP + bucket.
 * In-memory (single instance); swap for Redis if the deployment scales out.
 */

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
const MAX_KEYS = 50_000;

function sweep(now: number): void {
  if (buckets.size < MAX_KEYS) return;
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((t) => now - t < 60_000);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}

export type RateLimitRule = {
  /** Requests allowed per window. */
  limit: number;
  /** Window size in milliseconds. */
  windowMs: number;
};

export function rateLimitHit(
  key: string,
  rule: RateLimitRule,
  now = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  const mapKey = `${key}:${rule.limit}:${rule.windowMs}`;
  let bucket = buckets.get(mapKey);
  if (!bucket) {
    sweep(now);
    bucket = { hits: [] };
    buckets.set(mapKey, bucket);
  }
  bucket.hits = bucket.hits.filter((t) => now - t < rule.windowMs);
  if (bucket.hits.length >= rule.limit) {
    const oldest = bucket.hits[0] ?? now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000)),
    };
  }
  bucket.hits.push(now);
  return { allowed: true, retryAfterSec: 0 };
}

/** Reset all buckets — used by tests. */
export function resetRateLimits(): void {
  buckets.clear();
}
