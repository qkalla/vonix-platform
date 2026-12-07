import { Redis } from "ioredis";
import { env } from "./config.js";

const baseRedisOptions = {
  maxRetriesPerRequest: 2,
  enableReadyCheck: true,
  lazyConnect: true,
  retryStrategy: (attempt: number) => Math.min(attempt * 100, 2_000),
} as const;

const sentinelHosts = env.REDIS_SENTINEL_HOSTS
  ?.split(",")
  .map((entry) => entry.trim())
  .filter(Boolean)
  .map((entry) => {
    const [host, port] = entry.split(":");
    return { host: host ?? "localhost", port: Number(port) || 26379 };
  });

export const redis = sentinelHosts?.length
  ? new Redis({
      sentinels: sentinelHosts,
      name: env.REDIS_SENTINEL_NAME,
      ...(env.REDIS_PASSWORD ? { password: env.REDIS_PASSWORD } : {}),
      ...(env.REDIS_SENTINEL_PASSWORD
        ? { sentinelPassword: env.REDIS_SENTINEL_PASSWORD }
        : {}),
      ...baseRedisOptions,
    })
  : new Redis(env.REALTIME_REDIS ?? env.REDIS_URL, baseRedisOptions);

export const redisSubscriber = redis.duplicate();
export const DRIVER_DISPATCH_CHANNEL = "dispatch:orders";
export const DRIVER_LOCATION_UPDATES_CHANNEL = "driver:location:updates";
export const ORDER_STATUS_EVENTS_CHANNEL = "order:status:events";
export const SUPPORT_EVENTS_CHANNEL = "support:events";
export const DRIVER_LOCATION_GEO_KEY = "drivers:locations";
export const DISPATCH_OFFER_TTL_SECONDS = 30;
export const DISPATCH_ATTEMPT_TTL_SECONDS = 60;
export const MOPED_OFFER_TTL_SECONDS = 90;
const MOPED_OFFER_STATE_TTL_SECONDS = 24 * 60 * 60;

export const dispatchOfferKey = (orderId: string) =>
  `dispatch:offer-target:${orderId}`;
export const dispatchAttemptedDriversKey = (orderId: string) =>
  `dispatch:offer-attempted:${orderId}`;
export const dispatchSearchStartedAtKey = (orderId: string) =>
  `dispatch:search-started-at:${orderId}`;
const mopedOfferKey = (orderId: string) =>
  `dispatch:moped:offer-target:${orderId}`;
const mopedOfferStartedAtKey = (orderId: string) =>
  `dispatch:moped:offer-started-at:${orderId}`;
const mopedOfferLastTargetKey = (orderId: string) =>
  `dispatch:moped:offer-last-target:${orderId}`;

export type MopedDispatchOfferState = {
  targetDriverId: string | null;
  startedAtMs: number | null;
  expiresAt: string | null;
};

function parseMopedOfferState(value: unknown[]): MopedDispatchOfferState {
  const targetDriverId =
    typeof value[0] === "string" && value[0] ? value[0] : null;
  const startedAtMs = Number(value[1]);
  const validStartedAt = Number.isFinite(startedAtMs) && startedAtMs > 0
    ? startedAtMs
    : null;
  return {
    targetDriverId,
    startedAtMs: validStartedAt,
    expiresAt:
      targetDriverId && validStartedAt
        ? new Date(
            validStartedAt + MOPED_OFFER_TTL_SECONDS * 1_000,
          ).toISOString()
        : null,
  };
}

export async function getMopedDispatchOffer(
  orderId: string,
): Promise<MopedDispatchOfferState> {
  const result = await redis.eval(
    `
      local target = redis.call("GET", KEYS[1])
      local startedAt = redis.call("GET", KEYS[2])
      local lastTarget = redis.call("GET", KEYS[3])
      local now = tonumber(ARGV[1])
      local ttl = tonumber(ARGV[2]) * 1000
      local stateTtl = tonumber(ARGV[3])

      if target and startedAt and now - tonumber(startedAt) < ttl then
        return { target, startedAt }
      end

      if lastTarget and startedAt and now - tonumber(startedAt) >= ttl then
        local rejectedKey = ARGV[4] .. lastTarget
        redis.call("SADD", rejectedKey, ARGV[5])
        redis.call("EXPIRE", rejectedKey, stateTtl)
      end

      redis.call("DEL", KEYS[1], KEYS[2], KEYS[3])
      return { "", "" }
    `,
    3,
    mopedOfferKey(orderId),
    mopedOfferStartedAtKey(orderId),
    mopedOfferLastTargetKey(orderId),
    Date.now(),
    MOPED_OFFER_TTL_SECONDS,
    MOPED_OFFER_STATE_TTL_SECONDS,
    "driver:rejected:",
    orderId,
  );
  if (!Array.isArray(result)) {
    throw new Error("Redis returned an invalid moped offer assignment.");
  }
  return parseMopedOfferState(result);
}

export async function claimMopedDispatchOffer(
  orderId: string,
  driverId: string,
): Promise<MopedDispatchOfferState> {
  const result = await redis.eval(
    `
      local target = redis.call("GET", KEYS[1])
      local startedAt = redis.call("GET", KEYS[2])
      local lastTarget = redis.call("GET", KEYS[3])
      local now = tonumber(ARGV[1])
      local ttl = tonumber(ARGV[2]) * 1000
      local stateTtl = tonumber(ARGV[3])

      if target and startedAt and now - tonumber(startedAt) < ttl then
        return { target, startedAt }
      end

      if lastTarget and startedAt and now - tonumber(startedAt) >= ttl then
        local rejectedKey = ARGV[4] .. lastTarget
        redis.call("SADD", rejectedKey, ARGV[5])
        redis.call("EXPIRE", rejectedKey, stateTtl)
        redis.call("DEL", KEYS[1], KEYS[2], KEYS[3])
        return { "", "" }
      end

      redis.call("SET", KEYS[1], ARGV[6], "EX", ARGV[2])
      redis.call("SET", KEYS[2], ARGV[1], "EX", stateTtl)
      redis.call("SET", KEYS[3], ARGV[6], "EX", stateTtl)
      return { ARGV[6], ARGV[1] }
    `,
    3,
    mopedOfferKey(orderId),
    mopedOfferStartedAtKey(orderId),
    mopedOfferLastTargetKey(orderId),
    Date.now(),
    MOPED_OFFER_TTL_SECONDS,
    MOPED_OFFER_STATE_TTL_SECONDS,
    "driver:rejected:",
    orderId,
    driverId,
  );
  if (!Array.isArray(result)) {
    throw new Error("Redis returned an invalid moped offer assignment.");
  }
  return parseMopedOfferState(result);
}

export async function releaseMopedDispatchOffer(orderId: string): Promise<void> {
  await redis.del(
    mopedOfferKey(orderId),
    mopedOfferStartedAtKey(orderId),
    mopedOfferLastTargetKey(orderId),
  );
}

export async function rejectMopedDispatchOffer(
  orderId: string,
  driverId: string,
): Promise<void> {
  await redis.eval(
    `
      local target = redis.call("GET", KEYS[1])
      if target == ARGV[1] then
        local rejectedKey = ARGV[2] .. target
        redis.call("SADD", rejectedKey, ARGV[3])
        redis.call("EXPIRE", rejectedKey, ARGV[4])
        redis.call("DEL", KEYS[1], KEYS[2], KEYS[3])
        return 1
      end
      return 0
    `,
    3,
    mopedOfferKey(orderId),
    mopedOfferStartedAtKey(orderId),
    mopedOfferLastTargetKey(orderId),
    driverId,
    "driver:rejected:",
    orderId,
    MOPED_OFFER_STATE_TTL_SECONDS,
  );
}

export type NearbyDriver = {
  driverId: string;
  distanceMeters: number;
};

function parseGeoSearchResult(value: unknown): NearbyDriver[] {
  if (!Array.isArray(value)) {
    throw new Error("Redis GEOSEARCH returned an invalid result.");
  }
  const result: NearbyDriver[] = [];
  const entries = value.every(Array.isArray)
    ? value
    : Array.from({ length: Math.ceil(value.length / 2) }, (_, index) =>
        value.slice(index * 2, index * 2 + 2),
      );
  for (const entry of entries) {
    const [driverId, rawDistance] = entry;
    const distance = Number(rawDistance);
    if (
      typeof driverId !== "string" ||
      !Number.isFinite(distance) ||
      distance < 0
    ) {
      throw new Error("Redis GEOSEARCH returned an invalid driver entry.");
    }
    result.push({ driverId, distanceMeters: distance });
  }
  return result;
}

export async function searchNearbyDrivers(input: {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  limit?: number;
}): Promise<NearbyDriver[]> {
  if (
    !Number.isFinite(input.latitude) ||
    input.latitude < -90 ||
    input.latitude > 90 ||
    !Number.isFinite(input.longitude) ||
    input.longitude < -180 ||
    input.longitude > 180 ||
    !Number.isFinite(input.radiusMeters) ||
    input.radiusMeters <= 0 ||
    input.radiusMeters > 50_000
  ) {
    throw new Error("Invalid coordinates or radius for Redis driver search.");
  }
  const limit = input.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1_000) {
    throw new Error("Redis driver search limit must be between 1 and 1000.");
  }
  const args = [
    DRIVER_LOCATION_GEO_KEY,
    "FROMLONLAT",
    String(input.longitude),
    String(input.latitude),
    "BYRADIUS",
    String(input.radiusMeters),
    "m",
    "ASC",
    "COUNT",
    String(limit),
    "WITHDIST",
  ];
  try {
    const result: unknown = await redis.call("GEOSEARCH", ...args);
    return parseGeoSearchResult(result);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/unknown command|syntax error/i.test(error.message)
    ) {
      throw error;
    }
    const result: unknown = await redis.call(
      "GEORADIUS",
      DRIVER_LOCATION_GEO_KEY,
      String(input.longitude),
      String(input.latitude),
      String(input.radiusMeters),
      "m",
      "ASC",
      "COUNT",
      String(limit),
      "WITHDIST",
    );
    return parseGeoSearchResult(result);
  }
}

export async function acquireOrderOfferLock(
  orderId: string,
  driverId: string,
  token: string,
  ttlSeconds = 15,
): Promise<boolean> {
  const result = await redis.set(
    `dispatch:offer-lock:${orderId}`,
    `${driverId}:${token}`,
    "EX",
    ttlSeconds,
    "NX",
  );
  return result === "OK";
}

export async function releaseOrderOfferLock(
  orderId: string,
  driverId: string,
  token: string,
): Promise<void> {
  await redis.eval(
    'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end',
    1,
    `dispatch:offer-lock:${orderId}`,
    `${driverId}:${token}`,
  );
}

export async function getDispatchOfferTarget(orderId: string): Promise<string | null> {
  return redis.get(dispatchOfferKey(orderId));
}

export async function claimDispatchOfferTarget(
  orderId: string,
  driverId: string,
): Promise<string> {
  const targetKey = dispatchOfferKey(orderId);
  const attemptedKey = dispatchAttemptedDriversKey(orderId);
  const result: unknown = await redis.eval(
    `
      local target = redis.call("GET", KEYS[1])
      if target then return target end
      redis.call("SET", KEYS[1], ARGV[1], "EX", ARGV[2])
      redis.call("SADD", KEYS[2], ARGV[1])
      redis.call("EXPIRE", KEYS[2], ARGV[3])
      return ARGV[1]
    `,
    2,
    targetKey,
    attemptedKey,
    driverId,
    DISPATCH_OFFER_TTL_SECONDS,
    DISPATCH_ATTEMPT_TTL_SECONDS,
  );
  if (typeof result !== "string" || result.length === 0) {
    throw new Error("Redis returned an invalid dispatch offer target.");
  }
  return result;
}

export async function releaseDispatchOfferTarget(
  orderId: string,
  driverId: string,
): Promise<void> {
  await redis.eval(
    `
      if redis.call("GET", KEYS[1]) == ARGV[1] then
        return redis.call("DEL", KEYS[1])
      end
      return 0
    `,
    1,
    dispatchOfferKey(orderId),
    driverId,
  );
}

export async function acquireIdempotencyKey(input: {
  userId: string;
  scope: string;
  key: string | undefined;
  fingerprint: string;
  ttlSeconds?: number;
}): Promise<void> {
  if (
    !input.key ||
    input.key.length < 16 ||
    input.key.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(input.key)
  ) {
    throw new Error("A valid X-Idempotency-Key header is required.");
  }
  const redisKey = `idempotency:v1:${input.userId}:${input.scope}:${input.key}`;
  const result = await redis.set(
    redisKey,
    input.fingerprint,
    "EX",
    input.ttlSeconds ?? 24 * 60 * 60,
    "NX",
  );
  if (result === "OK") return;
  const previousFingerprint = await redis.get(redisKey);
  if (previousFingerprint && previousFingerprint !== input.fingerprint) {
    throw new Error("This idempotency key was already used for a different request.");
  }
  throw new Error("This request has already been submitted.");
}

export async function publishDriverOrderCreated(orderId: string): Promise<void> {
  await redis.publish(DRIVER_DISPATCH_CHANNEL, JSON.stringify({ orderId }));
}

export async function publishDriverLocationUpdate(input: {
  driverId: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  isOnline?: boolean;
  serviceTier?: string | undefined;
  vehicleType?: string | undefined;
}): Promise<void> {
  const results = await redis
    .pipeline()
    .geoadd(
      DRIVER_LOCATION_GEO_KEY,
      input.longitude,
      input.latitude,
      input.driverId,
    )
    .publish(
      DRIVER_LOCATION_UPDATES_CHANNEL,
      JSON.stringify({
        driverId: input.driverId,
        latitude: input.latitude,
        longitude: input.longitude,
        recordedAt: input.recordedAt,
        ...(input.isOnline === undefined ? {} : { online: input.isOnline }),
        ...(input.serviceTier ? { serviceTier: input.serviceTier } : {}),
        ...(input.vehicleType ? { vehicleType: input.vehicleType } : {}),
      }),
    )
    .exec();
  if (!results) {
    throw new Error("Redis did not return driver location update results.");
  }
  for (const [error] of results) {
    if (error) throw error;
  }
}

export async function publishSupportEvent(payload: Record<string, unknown>): Promise<void> {
  await redis.publish(SUPPORT_EVENTS_CHANNEL, JSON.stringify(payload)).catch(() => {});
}

export async function publishDriverPresenceUpdate(input: {
  driverId: string;
  isOnline: boolean;
  serviceTier?: string | undefined;
  vehicleType?: string | undefined;
}): Promise<void> {
  await redis.publish(
    DRIVER_LOCATION_UPDATES_CHANNEL,
    JSON.stringify({
      driverId: input.driverId,
      online: input.isOnline,
      ...(input.serviceTier ? { serviceTier: input.serviceTier } : {}),
      ...(input.vehicleType ? { vehicleType: input.vehicleType } : {}),
      recordedAt: new Date().toISOString(),
    }),
  );
}
