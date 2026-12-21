import type { FastifyRequest } from "fastify";
import { prisma } from "./db.js";
import { redis } from "./redis.js";

/**
 * Persistent session metadata + device tracking for RefreshSession.
 *
 * Single owner for: normalising device headers into columns, the Redis
 * hard-revocation marker (`revoked_session:<id>`) that the auth guard checks,
 * and the sliding-window renewal. Login paths (auth.ts, partnerAuth.ts,
 * driverAuth.ts) call `sessionMetadataFromRequest` so every session records the
 * same device fields.
 */

export type SessionMetadata = {
  deviceName: string | null;
  deviceModel: string | null;
  platform: string | null;
  osVersion: string | null;
  appVersion: string | null;
  ipAddress: string | null;
  locationLabel: string | null;
};

/** Redis key for a session that was explicitly revoked (fast guard check). */
export const revokedSessionKey = (sessionId: string) =>
  `revoked_session:${sessionId}`;

function header(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function normalizePlatform(raw: string | null): string {
  const value = (raw ?? "").toLowerCase();
  if (value.includes("ios") || value.includes("iphone") || value.includes("ipad")) {
    return "ios";
  }
  if (value.includes("android")) return "android";
  return "web";
}

/** Derive device metadata from the client's X-Device-* headers + IP. */
export function sessionMetadataFromRequest(request: FastifyRequest): SessionMetadata {
  const platformHeader = header(request.headers["x-device-os"]);
  const userAgent = header(request.headers["user-agent"], 200) ?? "";
  const platform = normalizePlatform(platformHeader ?? userAgent);
  return {
    deviceName: header(request.headers["x-device-name"]),
    deviceModel: header(request.headers["x-device-model"]),
    platform,
    osVersion: platformHeader,
    appVersion: header(request.headers["x-app-version"]),
    ipAddress: typeof request.ip === "string" ? request.ip.slice(0, 64) : null,
    // Location is a coarse label resolved from IP at the edge/proxy when
    // available; never fabricated here.
    locationLabel: header(request.headers["x-device-location"]),
  };
}

/**
 * Mark a session revoked in both Postgres and Redis. The Redis marker makes
 * the auth guard reject the very next request with SESSION_REVOKED without a
 * database round-trip; the TTL matches the token lifetime so it self-expires.
 */
export async function revokeSession(
  sessionId: string,
  ttlSeconds: number,
): Promise<void> {
  const now = new Date();
  await prisma.refreshSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now },
  });
  // Mirror the revocation into the local cache immediately so the very next
  // request in this process is rejected without a Redis round-trip, and drop
  // any stale negative entry.
  revocationCacheSet(sessionId, true);
  try {
    await redis.set(
      revokedSessionKey(sessionId),
      String(now.getTime()),
      "EX",
      Math.max(60, ttlSeconds),
    );
  } catch {
    // Redis is best-effort; the Postgres `revokedAt` remains authoritative.
  }
}

/**
 * Bounded in-memory cache for the Redis revocation EXISTS check. Every
 * authenticated request runs this lookup, so caching both outcomes for 30s
 * removes the overwhelming majority of Upstash EXISTS commands. A revoke in
 * this process writes the marker into the cache immediately; revokes from
 * other instances propagate within the TTL.
 */
const REVOCATION_CACHE_TTL_MS = 30_000;
const REVOCATION_CACHE_MAX = 10_000;
const revocationCache = new Map<string, { revoked: boolean; expiresAt: number }>();

function revocationCacheGet(sessionId: string): boolean | null {
  const entry = revocationCache.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    revocationCache.delete(sessionId);
    return null;
  }
  return entry.revoked;
}

function revocationCacheSet(sessionId: string, revoked: boolean): void {
  if (revocationCache.size >= REVOCATION_CACHE_MAX && !revocationCache.has(sessionId)) {
    const oldest = revocationCache.keys().next().value;
    if (oldest !== undefined) revocationCache.delete(oldest);
  }
  revocationCache.set(sessionId, {
    revoked,
    expiresAt: Date.now() + REVOCATION_CACHE_TTL_MS,
  });
}

/** True when Redis has an explicit revocation marker for the session. */
export async function isSessionRevokedInRedis(
  sessionId: string,
): Promise<boolean> {
  const cached = revocationCacheGet(sessionId);
  if (cached !== null) return cached;
  let revoked = false;
  try {
    revoked = (await redis.exists(revokedSessionKey(sessionId))) === 1;
  } catch {
    return false;
  }
  revocationCacheSet(sessionId, revoked);
  return revoked;
}

/** Sliding-window renewal: extend expiry and bump lastActiveAt. */
export async function touchSession(
  sessionId: string,
  ttlSeconds: number,
): Promise<void> {
  const now = new Date();
  await prisma.refreshSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: {
      lastActiveAt: now,
      expiresAt: new Date(now.getTime() + ttlSeconds * 1000),
    },
  });
}

export type SessionView = {
  id: string;
  isCurrent: boolean;
  deviceName: string | null;
  deviceModel: string | null;
  platform: string | null;
  osVersion: string | null;
  appVersion: string | null;
  ipAddress: string | null;
  locationLabel: string | null;
  createdAt: string;
  lastActiveAt: string;
};

export async function listActiveSessions(
  userId: string,
  currentSessionId: string,
): Promise<SessionView[]> {
  const rows = await prisma.refreshSession.findMany({
    where: {
      userId,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { lastActiveAt: "desc" },
    select: {
      id: true,
      deviceName: true,
      deviceModel: true,
      platform: true,
      osVersion: true,
      appVersion: true,
      ipAddress: true,
      locationLabel: true,
      createdAt: true,
      lastActiveAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    isCurrent: row.id === currentSessionId,
    deviceName: row.deviceName,
    deviceModel: row.deviceModel,
    platform: row.platform,
    osVersion: row.osVersion,
    appVersion: row.appVersion,
    ipAddress: row.ipAddress,
    locationLabel: row.locationLabel,
    createdAt: row.createdAt.toISOString(),
    lastActiveAt: row.lastActiveAt.toISOString(),
  }));
}
