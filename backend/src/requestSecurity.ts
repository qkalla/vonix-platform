import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "./config.js";
import { ApiError } from "./errors.js";
import { getInstallIdFromRequest } from "./installIdentity.js";
import {
  isMobileClientRequest,
  verifyDeviceAttestation,
} from "./deviceAttestation.js";
import { siteverifyTurnstile, turnstileConfigured } from "./turnstile.js";
import { redis } from "./redis.js";
import { rateLimitHit } from "./security/rateLimiter.js";

const BURST_WINDOW_SECONDS = 10;
const BLOCK_TTL_SECONDS = 15 * 60;
const NONCE_TTL_SECONDS = 10 * 60;
const SIGNATURE_SKEW_SECONDS = 60;

const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Mutating requests on sensitive consumer/merchant API surfaces require an
 * HMAC-SHA256 signature (X-Vonix-Timestamp / X-Vonix-Nonce / X-Vonix-Signature)
 * bound to the install id, with Redis-backed single-use nonces. Admin/OPS
 * cookie sessions are covered by CSRF + Cloudflare Access + staff TOTP instead.
 */
const SIGNED_PATH =
  /^\/(?:api\/)?v1\/(?:orders|food|merchants|media|verification|identity|loyalty|addresses|places|devices|requests|campaigns|security)(?:\/|$)/;
const POW_PATH = /^\/(?:api\/)?v1\/(?:auth\/(?:login|otp\/request|otp\/send|partner\/login)|partner\/auth)/;
const CHALLENGE_PATH = /^\/(?:api\/)?v1\/security\/challenge(?:\/|$)/;
const HEALTH_PATH = /^\/(?:api\/)?(?:v1\/)?health(?:\/|z(?:\/|$)|$)/;
const LOW_COST_READ_PATH =
  /^\/(?:api\/)?v1\/(?:fleet(?:\/|$)|orders\/?$|admin(?:\/|$)|dispatch\/admin(?:\/|$))/;
const STATIC_PATH =
  /^\/(?:admin(?:\/|$)|admin-web(?:\/|$)|assets\/|static\/|favicon\.ico$|robots\.txt$)/;
const NEGATIVE_BLOCK_CACHE_TTL_MS = 15_000;
const MAX_NEGATIVE_BLOCK_CACHE_ENTRIES = 10_000;
const negativeBlockedIpCache = new Map<string, number>();

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().split("%")[0] ?? "";
  const ipv4Mapped = normalized.startsWith("::ffff:")
    ? normalized.slice("::ffff:".length)
    : normalized;
  const parts = ipv4Mapped.split(".").map(Number);
  if (
    parts.length === 4 &&
    parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)
  ) {
    const [first, second] = parts;
    return first === 10 ||
      first === 127 ||
      (first === 172 && second !== undefined && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254);
  }
  return normalized === "::1" ||
    normalized === "0:0:0:0:0:0:0:1" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:");
}

function isLowCostRead(request: FastifyRequest): boolean {
  return request.method === "GET" &&
    LOW_COST_READ_PATH.test(request.url.split("?")[0] ?? "");
}

function skipsRedisSecurityMiddleware(request: FastifyRequest): boolean {
  const path = request.url.split("?")[0] ?? "/";
  return request.method === "OPTIONS" ||
    (request.method === "HEAD" && path === "/") ||
    (["GET", "HEAD"].includes(request.method) &&
      (HEALTH_PATH.test(path) || STATIC_PATH.test(path))) ||
    isPrivateOrLoopbackIp(request.ip);
}

export function invalidateBlockedIpCache(ip: string): void {
  negativeBlockedIpCache.delete(ip);
}

function cacheNegativeBlockedIp(ip: string, now: number): void {
  if (negativeBlockedIpCache.size >= MAX_NEGATIVE_BLOCK_CACHE_ENTRIES) {
    const oldestIp = negativeBlockedIpCache.keys().next().value;
    if (oldestIp) negativeBlockedIpCache.delete(oldestIp);
  }
  negativeBlockedIpCache.set(ip, now + NEGATIVE_BLOCK_CACHE_TTL_MS);
}

export function isSignedPath(method: string, url: string): boolean {
  return method !== "GET" && method !== "HEAD" && SIGNED_PATH.test(url.split("?")[0] ?? "");
}

export function isPowPath(method: string, url: string): boolean {
  return method === "POST" && POW_PATH.test(url.split("?")[0] ?? "");
}

export function isChallengePath(url: string): boolean {
  return CHALLENGE_PATH.test(url.split("?")[0] ?? "");
}

/* ---------- Behavioral burst detection & IP blacklist ---------- */

export async function assertNotBlocked(request: FastifyRequest): Promise<void> {
  const path = request.url.split("?")[0] ?? "/";
  if (
    STAFF_PATH.test(path) ||
    CHALLENGE_PATH.test(path) ||
    skipsRedisSecurityMiddleware(request) ||
    isLowCostRead(request)
  ) return;
  const now = Date.now();
  const cachedUntil = negativeBlockedIpCache.get(request.ip);
  if (cachedUntil !== undefined && cachedUntil > now) return;
  if (cachedUntil !== undefined) negativeBlockedIpCache.delete(request.ip);
  const blocked = await redis.get(`blocked:ip:${request.ip}`);
  if (blocked) {
    throw new ApiError(429, "IP_BLOCKED", "Too many suspicious requests. Try again later.");
  }
  cacheNegativeBlockedIp(request.ip, now);
}

const STAFF_PATH = /^\/(?:api\/)?(?:v1\/)?(?:admin|ops|partner)(?:\/|$)/;

export async function recordRequestVelocity(request: FastifyRequest): Promise<void> {
  const path = request.url.split("?")[0] ?? "/";
  // The self-unlock challenge and health probes must always get through so a
  // blocked client can prove humanity and the platform can recover.
  if (isChallengePath(path) || skipsRedisSecurityMiddleware(request)) return;
  if (isLowCostRead(request)) {
    const result = rateLimitHit(
      `ops-read:${request.ip}`,
      { limit: env.STAFF_BURST_LIMIT_PER_10S, windowMs: BURST_WINDOW_SECONDS * 1_000 },
    );
    if (!result.allowed) {
      throw new ApiError(
        429,
        "REQUEST_RATE_LIMITED",
        "Too many requests. Try again later.",
      );
    }
    return;
  }
  const isStaffPath = STAFF_PATH.test(path);
  const limit = isStaffPath ? env.STAFF_BURST_LIMIT_PER_10S : env.BURST_LIMIT_PER_10S;
  const key = `burst:ip:${isStaffPath ? "staff:" : ""}${request.ip}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, BURST_WINDOW_SECONDS);
  if (count > limit) {
    if (!isPrivateOrLoopbackIp(request.ip)) {
      await redis.set(`blocked:ip:${request.ip}`, "1", "EX", BLOCK_TTL_SECONDS);
      await redis.sadd("blocked:ip:index", request.ip).catch(() => undefined);
      invalidateBlockedIpCache(request.ip);
    }
    await redis.del(key);
    throw new ApiError(429, "IP_BLOCKED", "Too many suspicious requests. Try again later.");
  }
}

/* ---------- HMAC request signatures & replay defense ---------- */

function signingKey(installId: string | null): Buffer {
  return createHash("sha256")
    .update(`vonix-req-sig:v1:${installId ?? "anonymous"}`)
    .digest();
}

function expectedSignature(
  request: FastifyRequest,
  installId: string | null,
): string {
  const timestamp = request.headers["x-vonix-timestamp"] as string;
  const nonce = request.headers["x-vonix-nonce"] as string;
  const path = request.url.split("?")[0] ?? "/";
  const bodyHash = sha256Hex(
    request.body === undefined ? "" : JSON.stringify(request.body),
  );
  const payload = `${timestamp}.${nonce}.${request.method.toUpperCase()}.${path}.${bodyHash}`;
  return createHmac("sha256", signingKey(installId)).update(payload).digest("hex");
}

export async function verifyRequestSignature(request: FastifyRequest): Promise<void> {
  const timestampRaw = request.headers["x-vonix-timestamp"];
  const nonce = request.headers["x-vonix-nonce"];
  const signature = request.headers["x-vonix-signature"];
  if (
    typeof timestampRaw !== "string" ||
    typeof nonce !== "string" ||
    typeof signature !== "string"
  ) {
    throw new ApiError(401, "SIGNATURE_REQUIRED", "A valid request signature is required.");
  }
  const timestamp = Number(timestampRaw);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > SIGNATURE_SKEW_SECONDS) {
    throw new ApiError(401, "SIGNATURE_EXPIRED", "The request signature has expired.");
  }
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)) {
    throw new ApiError(400, "INVALID_NONCE", "The request nonce is invalid.");
  }
  const installId = (() => {
    try {
      return getInstallIdFromRequest(request);
    } catch {
      return null;
    }
  })();
  const expected = expectedSignature(request, installId);
  const provided = Buffer.from(signature, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (provided.length !== expectedBuf.length || !timingSafeEqual(provided, expectedBuf)) {
    await recordSecurityStrike(request.ip);
    throw new ApiError(401, "INVALID_SIGNATURE", "The request signature is invalid.");
  }
  const nonceKey = `sig:nonce:${sha256Hex(`${installId ?? "anon"}:${nonce}`)}`;
  const fresh = await redis.set(nonceKey, "1", "EX", NONCE_TTL_SECONDS, "NX");
  if (!fresh) {
    await recordSecurityStrike(request.ip);
    throw new ApiError(409, "REPLAY_DETECTED", "This request has already been processed.");
  }
  (request as FastifyRequest & { signatureVerified?: boolean }).signatureVerified = true;
}

/* ---------- Honey-pot strike tracking ---------- */

const STRIKE_WINDOW_SECONDS = 10 * 60;
const STRIKE_TRIP_THRESHOLD = 3;

export class HoneypotDecoy extends Error {
  constructor() {
    super("Honeypot decoy response served.");
    this.name = "HoneypotDecoy";
  }
}

export async function isHoneypotTripped(ip: string): Promise<boolean> {
  return Boolean(await redis.get(`honeypot:tripped:${ip}`));
}

export async function recordSecurityStrike(ip: string): Promise<void> {
  const strikesKey = `honeypot:strikes:${ip}`;
  const strikes = await redis.incr(strikesKey);
  if (strikes === 1) await redis.expire(strikesKey, STRIKE_WINDOW_SECONDS);
  if (strikes >= STRIKE_TRIP_THRESHOLD) {
    await redis.set(`honeypot:tripped:${ip}`, "1", "EX", STRIKE_WINDOW_SECONDS);
    await redis.sadd("honeypot:tripped:index", ip).catch(() => undefined);
  }
}

export function randomDecoyPayload(): Record<string, unknown> {
  const fields = ["session", "route", "token", "nonce", "vector", "seed"];
  const pick = () => fields[Math.floor(Math.random() * fields.length)] ?? "data";
  const out: Record<string, unknown> = {};
  out[pick()] = randomBytes(24).toString("base64");
  out[pick()] = Math.random().toString(36).slice(2);
  out[pick()] = Date.now() + Math.floor(Math.random() * 1e6);
  return out;
}

/* ---------- Proof-of-Work challenge ---------- */

const powChallengeSchema = z.object({
  challengeId: z.string().min(8).max(64),
  prefix: z.string().min(8).max(64),
  difficulty: z.number().int().min(1).max(8),
});

/* ---------- Self-unlock challenge (biometric / Turnstile) ---------- */

const challengeVerifySchema = z
  .object({
    method: z.enum(["biometric", "turnstile"]),
    installId: z.string().uuid().optional(),
    turnstileToken: z.string().min(10).max(8192).optional(),
  })
  .strict();

function challengeClientIp(request: FastifyRequest): string {
  const fwd = request.headers["cf-connecting-ip"] ?? request.headers["x-forwarded-for"];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  return (raw ?? request.ip ?? "").split(",")[0]?.trim() || request.ip;
}

async function signatureWasVerified(request: FastifyRequest): Promise<boolean> {
  if ((request as FastifyRequest & { signatureVerified?: boolean }).signatureVerified) {
    return true;
  }
  // REQUEST_SIGNING_REQUIRED may be off in dev — verify the HMAC proof inline
  // so sandbox/TestFlight builds can still prove install identity.
  try {
    await verifyRequestSignature(request);
    return true;
  } catch {
    return false;
  }
}

export async function securityRoutes(app: FastifyInstance): Promise<void> {
  app.get("/pow-challenge", async () => {
    const challengeId = randomUUID();
    const prefix = randomBytes(16).toString("hex");
    const payload = { challengeId, prefix, difficulty: env.POW_DIFFICULTY };
    await redis.set(`pow:${challengeId}`, JSON.stringify(payload), "EX", 300);
    return payload;
  });

  app.get("/challenge/config", async () => ({
    turnstileSiteKey: env.CLOUDFLARE_TURNSTILE_SITE_KEY || null,
    turnstileEnabled: turnstileConfigured(),
    biometricSupported: true,
  }));

  app.post("/challenge/verify", async (request) => {
    // Dedicated per-IP throttle so the unlock path itself can't be abused.
    const throttleKey = `challenge:ip:${request.ip}`;
    const hits = await redis.incr(throttleKey);
    if (hits === 1) await redis.expire(throttleKey, 60);
    if (hits > 12) {
      throw new ApiError(429, "CHALLENGE_RATE_LIMITED", "Too many verification attempts. Try again shortly.");
    }

    const body = challengeVerifySchema.parse(request.body ?? {});
    let verified = false;

    if (body.method === "biometric") {
      if (isMobileClientRequest(request) && (await verifyDeviceAttestation(request))) {
        verified = true;
      } else if (env.APP_ATTEST_ALLOW_SANDBOX && body.installId) {
        // Xcode/TestFlight dev builds: verified install id + HMAC request
        // signature is sufficient proof of a genuine app install.
        const requestInstallId = getInstallIdFromRequest(request);
        if (requestInstallId === body.installId.toLowerCase()) {
          verified = await signatureWasVerified(request);
        }
      }
    } else if (body.turnstileToken && env.CLOUDFLARE_TURNSTILE_SECRET_KEY) {
      try {
        const result = await siteverifyTurnstile(
          body.turnstileToken,
          challengeClientIp(request),
        );
        verified = result.success === true;
      } catch {
        verified = false;
      }
    }

    if (!verified) {
      await recordSecurityStrike(request.ip);
      throw new ApiError(403, "CHALLENGE_FAILED", "Security verification failed. Try again.");
    }

    // Clear every flag that can produce the "Too many suspicious requests"
    // dead-end for this client IP (burst block, honeypot trip, sentinel hash).
    const ips = new Set(
      [request.ip, challengeClientIp(request)].filter((ip): ip is string => Boolean(ip)),
    );
    for (const ip of ips) {
      await redis.del(
        `blocked:ip:${ip}`,
        `honeypot:tripped:${ip}`,
        `honeypot:strikes:${ip}`,
        `burst:ip:${ip}`,
        `burst:ip:staff:${ip}`,
        `sentinel:ip:${ip}`,
      );
      await redis
        .pipeline()
        .srem("blocked:ip:index", ip)
        .srem("honeypot:tripped:index", ip)
        .srem("sentinel:ip:index", ip)
        .exec()
        .catch(() => undefined);
      invalidateBlockedIpCache(ip);
    }
    return { unlocked: true, method: body.method };
  });
}

export async function verifyPowHeader(request: FastifyRequest): Promise<void> {
  const header = request.headers["x-vonix-pow"];
  if (typeof header !== "string") {
    throw new ApiError(403, "POW_REQUIRED", "A proof-of-work solution is required.");
  }
  const [challengeId, solution, extra] = header.split(".");
  if (!challengeId || !solution || extra || !/^[0-9a-z]{1,32}$/i.test(solution)) {
    throw new ApiError(400, "INVALID_POW", "The proof-of-work header is malformed.");
  }
  const raw = await redis.getdel(`pow:${challengeId}`);
  if (!raw) {
    throw new ApiError(403, "POW_EXPIRED", "The proof-of-work challenge is invalid or expired.");
  }
  const challenge = powChallengeSchema.parse(JSON.parse(raw));
  const hash = sha256Hex(`${challenge.prefix}${solution.toLowerCase()}`);
  if (!hash.startsWith("0".repeat(challenge.difficulty))) {
    throw new ApiError(403, "POW_INVALID", "The proof-of-work solution is incorrect.");
  }
}
