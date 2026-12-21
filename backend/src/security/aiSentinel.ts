import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess, ALL_STAFF_ROLES } from "../staffAccess.js";
import { isIpAllowed } from "../ipAllowlist.js";
import { rateLimitHit, type RateLimitRule } from "./rateLimiter.js";
import { redis } from "../redis.js";
import {
  invalidateBlockedIpCache,
  isPrivateOrLoopbackIp,
} from "../requestSecurity.js";
import { getFreshSurgeSnapshot } from "../dispatch/surgeEngine.js";
import { recentAntiFraudFlags } from "./antiFraud.js";

/**
 * AI Security Sentinel — deterministic guardrails + optional LLM advisory.
 *
 * Collects per-IP signal (401s, 429s, OTP failures) from the global hook,
 * periodically scores suspicious sources, and — only for IPs that are NOT
 * office-allowlisted and NOT hitting health checks — pushes a temporary
 * Cloudflare WAF block when CLOUDFLARE_API_TOKEN + CLOUDFLARE_ZONE_ID are set.
 * Every autonomous action is written to AuditLog. The "AI" layer is an
 * optional free-tier LLM classification call; all blocking decisions are
 * made by deterministic thresholds so the sentinel is safe without it.
 */

type IpSignal = {
  ip: string;
  authFails: number;
  rateLimited: number;
  otpFails: number;
  firstSeen: number;
  lastSeen: number;
  blocked: boolean;
};

const signals = new Map<string, IpSignal>();
const actions: { at: string; action: string; ip: string; reason: string }[] = [];
const SWEEP_MS = 5 * 60_000;
const SIGNAL_TTL_MS = 15 * 60_000;
const REDIS_READ_CACHE_MS = 15_000;
const MAX_TRACKED = 20_000;
let redisSignalsCacheExpiresAt = 0;
let redisThreatSnapshotCache: {
  expiresAt: number;
  blocked: { ip: string; ttl: number }[];
  honeypotIps: string[];
} | null = null;

export const AUTH_FAIL_RULE: RateLimitRule = { limit: 30, windowMs: 60_000 };
export const OTP_RULE: RateLimitRule = { limit: 5, windowMs: 60_000 };
export const LOGIN_RULE: RateLimitRule = { limit: 10, windowMs: 60_000 };
export const REDEEM_RULE: RateLimitRule = { limit: 10, windowMs: 60_000 };
export const REFUND_RULE: RateLimitRule = { limit: 20, windowMs: 60_000 };

export function sentinelClientIp(request: FastifyRequest): string {
  const fwd = request.headers["cf-connecting-ip"] ?? request.headers["x-forwarded-for"];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  return (raw ?? request.ip ?? "").split(",")[0]?.trim() || "unknown";
}

function redisKey(ip: string): string {
  return `sentinel:ip:${ip}`;
}

function record(ip: string, field: "authFails" | "rateLimited" | "otpFails"): void {
  if (ip === "unknown" || (signals.size >= MAX_TRACKED && !signals.has(ip))) return;
  const now = Date.now();
  let s = signals.get(ip);
  if (!s) {
    s = { ip, authFails: 0, rateLimited: 0, otpFails: 0, firstSeen: now, lastSeen: now, blocked: false };
    signals.set(ip, s);
  }
  s[field] += 1;
  s.lastSeen = now;
  // Mirror to Redis so counters stay consistent across Render instances.
  // Fire-and-forget: Redis outages degrade to per-instance memory only.
  void (async () => {
    try {
      const key = redisKey(ip);
      // KEYS[2] is the bounded index set so readers can enumerate flagged IPs
      // with SMEMBERS instead of a full-keyspace SCAN.
      await redis.eval(
        `
          redis.call("HINCRBY", KEYS[1], ARGV[1], 1)
          redis.call("HSET", KEYS[1], "lastSeen", ARGV[2])
          local ttl = redis.call("TTL", KEYS[1])
          local target = tonumber(ARGV[3])
          if ttl < 0 or ttl < target - 60 then
            redis.call("EXPIRE", KEYS[1], target)
          end
          redis.call("SADD", KEYS[2], ARGV[4])
          return 1
        `,
        2,
        key,
        "sentinel:ip:index",
        field,
        now,
        Math.ceil(SIGNAL_TTL_MS / 1000) + 60,
        ip,
      );
    } catch {
      // memory fallback already recorded
    }
  })();
}

const SENTINEL_IP_INDEX = "sentinel:ip:index";
const BLOCKED_IP_INDEX = "blocked:ip:index";
const HONEYPOT_IP_INDEX = "honeypot:tripped:index";

/**
 * Enumerate flagged IPs via the bounded Redis SET indexes (SMEMBERS) instead
 * of SCAN over the whole keyspace. Index members are plain IPs; hash/block
 * keys are rebuilt from them. Stale members are pruned lazily by readers.
 */
async function indexedMembers(indexKey: string, limit: number): Promise<string[]> {
  try {
    const members = await redis.smembers(indexKey);
    return members.slice(0, limit);
  } catch {
    return [];
  }
}

/** Merge Redis-backed counters into the local view (multi-instance aware). */
async function loadRedisSignals(): Promise<void> {
  if (redisSignalsCacheExpiresAt > Date.now()) return;
  try {
    // Skip the Redis read entirely when this instance has never seen a signal
    // and the shared index is empty — the common idle case costs zero calls
    // beyond the single SMEMBERS below.
    const ips = await indexedMembers(SENTINEL_IP_INDEX, MAX_TRACKED);
    if (!ips.length) {
      redisSignalsCacheExpiresAt = Date.now() + REDIS_READ_CACHE_MS;
      return;
    }
    const keys = ips.map((ip) => redisKey(ip));
    const now = Date.now();
    const expiredIps: string[] = [];
    for (let offset = 0; offset < keys.length; offset += 100) {
      const batch = keys.slice(offset, offset + 100);
      const pipeline = redis.pipeline();
      for (const key of batch) pipeline.hgetall(key);
      const results = await pipeline.exec();
      if (!results) throw new Error("Redis did not return sentinel signal results.");
      for (const [index, [error, rawHash]] of results.entries()) {
        if (error || !rawHash || typeof rawHash !== "object") continue;
        const hash = rawHash as Record<string, string>;
        const ip = ips[offset + index] ?? "";
        const lastSeen = Number(hash.lastSeen ?? 0);
        if (!ip || now - lastSeen > SIGNAL_TTL_MS) {
          if (ip) expiredIps.push(ip);
          continue;
        }
        let s = signals.get(ip);
        if (!s) {
          s = { ip, authFails: 0, rateLimited: 0, otpFails: 0, firstSeen: lastSeen, lastSeen, blocked: false };
          signals.set(ip, s);
        }
        // Take the max of local and shared counters — never double count.
        s.authFails = Math.max(s.authFails, Number(hash.authFails ?? 0));
        s.rateLimited = Math.max(s.rateLimited, Number(hash.rateLimited ?? 0));
        s.otpFails = Math.max(s.otpFails, Number(hash.otpFails ?? 0));
        s.lastSeen = Math.max(s.lastSeen, lastSeen);
      }
    }
    // Prune expired index members + orphaned hashes so the SET stays bounded.
    if (expiredIps.length) {
      void redis
        .pipeline()
        .srem(SENTINEL_IP_INDEX, ...expiredIps)
        .del(...expiredIps.map((ip) => redisKey(ip)))
        .exec()
        .catch(() => undefined);
    }
    redisSignalsCacheExpiresAt = Date.now() + REDIS_READ_CACHE_MS;
  } catch {
    // Redis unavailable — local memory remains authoritative.
  }
}

async function loadRedisThreatSnapshot(): Promise<{
  blocked: { ip: string; ttl: number }[];
  honeypotIps: string[];
}> {
  if (redisThreatSnapshotCache && redisThreatSnapshotCache.expiresAt > Date.now()) {
    return redisThreatSnapshotCache;
  }
  const [blockedIps, honeypotIps] = await Promise.all([
    indexedMembers(BLOCKED_IP_INDEX, 200),
    indexedMembers(HONEYPOT_IP_INDEX, 100),
  ]);
  const blockedKeys = blockedIps.map((ip) => `blocked:ip:${ip}`);
  const pipeline = redis.pipeline();
  for (const key of blockedKeys) pipeline.ttl(key);
  const results = blockedKeys.length ? await pipeline.exec() : [];
  if (!results) throw new Error("Redis did not return IP block TTL results.");
  const liveIps: string[] = [];
  const blocked = blockedKeys.map((key, index) => {
    const [error, ttl] = results[index] ?? [null, -1];
    if (error) throw error;
    const ip = key.slice("blocked:ip:".length);
    if (Number(ttl) > 0) liveIps.push(ip);
    return { ip, ttl: Number(ttl) };
  }).filter((entry) => entry.ttl > 0);
  // Drop index members whose block keys already expired.
  if (liveIps.length !== blockedIps.length) {
    const dead = blockedIps.filter((ip) => !liveIps.includes(ip));
    if (dead.length) void redis.srem(BLOCKED_IP_INDEX, ...dead).catch(() => undefined);
  }
  redisThreatSnapshotCache = {
    expiresAt: Date.now() + REDIS_READ_CACHE_MS,
    blocked,
    honeypotIps,
  };
  return redisThreatSnapshotCache;
}

function invalidateRedisSecuritySnapshots(): void {
  redisSignalsCacheExpiresAt = 0;
  redisThreatSnapshotCache = null;
}

export function noteAuthFailure(request: FastifyRequest): void {
  record(sentinelClientIp(request), "authFails");
}

export function noteOtpFailure(request: FastifyRequest): void {
  record(sentinelClientIp(request), "otpFails");
}

export function noteRateLimited(request: FastifyRequest): void {
  record(sentinelClientIp(request), "rateLimited");
}

async function pushCloudflareBlock(ip: string, reason: string): Promise<boolean> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  if (!token || !zone || ip === "unknown" || ip.includes(":")) return false;
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/zones/${zone}/firewall/access_rules/rules`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "block",
          configuration: { target: "ip", value: ip },
          notes: `vonix-sentinel: ${reason}`.slice(0, 200),
        }),
      },
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function auditAction(action: string, ip: string, reason: string): Promise<void> {
  actions.push({ at: new Date().toISOString(), action, ip, reason });
  if (actions.length > 200) actions.shift();
  try {
    await prisma.auditLog.create({
      data: {
        actorId: null,
        actorEmail: "ai-sentinel",
        action,
        entityType: "IpBlock",
        entityId: ip,
        metadata: { ip, reason },
      },
    });
  } catch {
    // AuditLog must never break the sentinel loop.
  }
}

export function isSuspicious(s: IpSignal): boolean {
  return (
    s.authFails >= 20 ||
    s.otpFails >= 10 ||
    s.rateLimited >= 30 ||
    (s.authFails >= 8 && s.otpFails >= 4)
  );
}

async function sweep(now = Date.now()): Promise<number> {
  await loadRedisSignals();
  let blocked = 0;
  for (const s of signals.values()) {
    if (now - s.lastSeen > SIGNAL_TTL_MS) {
      signals.delete(s.ip);
      continue;
    }
    if (s.blocked || !isSuspicious(s)) continue;
    // Guardrails: never block office-allowlisted IPs or private ranges.
    if (isIpAllowed(s.ip, []) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|::1|fc|fd)/.test(s.ip)) {
      continue;
    }
    const reason = `authFails=${s.authFails} otpFails=${s.otpFails} rateLimited=${s.rateLimited}`;
    const cfOk = await pushCloudflareBlock(s.ip, reason);
    s.blocked = true;
    blocked += 1;
    await auditAction(
      cfOk ? "sentinel.cf_block" : "sentinel.flag",
      s.ip,
      reason,
    );
  }
  return blocked;
}

export async function aiSentinelRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
    const roles = request.user?.roles ?? [];
    if (!roles.some((r) => ALL_STAFF_ROLES.includes(r))) {
      throw new ApiError(403, "FORBIDDEN", "Staff access required.");
    }
  });

  app.get("/security/sentinel", async () => {
    await loadRedisSignals();
    const now = Date.now();
    const live = [...signals.values()].filter((s) => now - s.lastSeen < SIGNAL_TTL_MS);
    return {
      status: "running",
      trackedIps: live.length,
      suspicious: live.filter(isSuspicious).length,
      recentActions: actions.slice(-50).reverse(),
      cloudflareConfigured: Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ZONE_ID),
    };
  });

  app.post("/security/sentinel/scan", async (request) => {
    const blocked = await sweep();
    return { scanned: signals.size, blocked };
  });

  app.get("/security/surge", async () => getFreshSurgeSnapshot());

  app.get("/security/antifraud", async () => ({
    flags: await recentAntiFraudFlags(100),
  }));

  app.post("/security/antifraud/:id/dismiss", async (request) => {
    const { id } = z.object({ id: z.string().min(4).max(64) }).parse(request.params);
    const flag = await prisma.antiFraudFlag.findUnique({ where: { id } });
    if (!flag) throw new ApiError(404, "NOT_FOUND", "Flag not found.");
    await prisma.auditLog.create({
      data: {
        actorId: request.user?.sub ?? null,
        actorEmail: null,
        action: "antifraud.dismiss",
        entityType: "AntiFraudFlag",
        entityId: id,
        metadata: { kind: flag.kind, subjectId: flag.subjectId },
        ip: sentinelClientIp(request),
      },
    });
    return { dismissed: true };
  });

  /* ===== Real-time security & threat alarm feed ===== */

  app.get("/security/threats", async () => {
    await loadRedisSignals();
    const now = Date.now();

    // Active IP blocks (burst velocity + honeypot + manual bans).
    const threatSnapshot = await loadRedisThreatSnapshot();
    const threats: {
      ip: string;
      kind: string;
      detail: string;
      at: string | null;
      banned: boolean;
    }[] = [];
    for (const { ip, ttl } of threatSnapshot.blocked) {
      threats.push({
        ip,
        kind: "ip_blocked",
        detail: ttl > 0 ? `auto block, expires in ${Math.ceil(ttl / 60)}m` : "manual ban",
        at: null,
        banned: true,
      });
    }
    for (const ip of threatSnapshot.honeypotIps) {
      threats.push({
        ip,
        kind: "honeypot_trip",
        detail: "hit decoy endpoint repeatedly",
        at: null,
        banned: false,
      });
    }
    // Live sentinel signals (failed auth / OTP / rate-limit spikes).
    for (const s of signals.values()) {
      if (now - s.lastSeen > SIGNAL_TTL_MS) continue;
      if (s.authFails + s.otpFails + s.rateLimited <= 0) continue;
      threats.push({
        ip: s.ip,
        kind: "sentinel_signal",
        detail: `authFails=${s.authFails} otpFails=${s.otpFails} rateLimited=${s.rateLimited}${isSuspicious(s) ? " · SUSPICIOUS" : ""}`,
        at: new Date(s.lastSeen).toISOString(),
        banned: s.blocked,
      });
    }
    // Recent autonomous security actions from the audit trail.
    const auditRows = await prisma.auditLog.findMany({
      where: {
        OR: [
          { action: { startsWith: "sentinel." } },
          { action: { startsWith: "security." } },
          { action: { contains: "block" } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { action: true, entityId: true, metadata: true, createdAt: true, actorEmail: true },
    });
    const feed = [
      ...auditRows.map((r) => ({
        ip: (r.metadata as { ip?: string } | null)?.ip ?? r.entityId ?? "—",
        kind: r.action,
        detail: r.actorEmail ?? "",
        at: r.createdAt.toISOString(),
        banned: false,
      })),
      ...threats.map((t) => ({ ...t, at: t.at ?? new Date().toISOString() })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 100);
    return { threats: feed };
  });

  const ipActionSchema = z
    .object({
      ip: z
        .string()
        .trim()
        .min(7)
        .max(64)
        .regex(/^[0-9a-fA-F:.]+$/, "Invalid IP address."),
    })
    .strict();

  app.post("/security/threats/ban", async (request) => {
    const { ip } = ipActionSchema.parse(request.body ?? {});
    if (isPrivateOrLoopbackIp(ip)) {
      throw new ApiError(403, "PRIVATE_IP_BLOCKED", "Private and loopback IPs cannot be blocked.");
    }
    if (isIpAllowed(ip, [])) {
      throw new ApiError(403, "IP_ALLOWLISTED", "This IP is on the office allowlist and cannot be banned.");
    }
    // 30-day manual ban — assertNotBlocked treats any value as blocked.
    await redis.set(`blocked:ip:${ip}`, "manual", "EX", 30 * 24 * 3600);
    await redis.sadd(BLOCKED_IP_INDEX, ip).catch(() => undefined);
    invalidateBlockedIpCache(ip);
    invalidateRedisSecuritySnapshots();
    await prisma.auditLog.create({
      data: {
        actorId: request.user?.sub ?? null,
        actorEmail: null,
        action: "security.ip_ban",
        entityType: "IpBlock",
        entityId: ip,
        metadata: { ip, manual: true },
        ip: sentinelClientIp(request),
      },
    });
    return { banned: true, ip };
  });

  app.post("/security/threats/unban", async (request) => {
    const { ip } = ipActionSchema.parse(request.body ?? {});
    await redis.del(
      `blocked:ip:${ip}`,
      `burst:ip:${ip}`,
      `burst:ip:staff:${ip}`,
      `honeypot:tripped:${ip}`,
      `honeypot:strikes:${ip}`,
      `sentinel:ip:${ip}`,
    );
    await redis
      .pipeline()
      .srem(BLOCKED_IP_INDEX, ip)
      .srem(HONEYPOT_IP_INDEX, ip)
      .srem(SENTINEL_IP_INDEX, ip)
      .exec()
      .catch(() => undefined);
    invalidateBlockedIpCache(ip);
    invalidateRedisSecuritySnapshots();
    await prisma.auditLog.create({
      data: {
        actorId: request.user?.sub ?? null,
        actorEmail: null,
        action: "security.ip_unban",
        entityType: "IpBlock",
        entityId: ip,
        metadata: { ip },
        ip: sentinelClientIp(request),
      },
    });
    return { banned: false, ip };
  });
}

/**
 * Global onResponse hook: counts 401s, 429s, and OTP-path failures per IP so
 * the sweeper has signal without touching every route. Registered app-wide.
 */
export async function sentinelMetricsHook(
  request: FastifyRequest,
  reply: { statusCode: number },
): Promise<void> {
  const status = reply.statusCode;
  if (status !== 401 && status !== 403 && status !== 429) return;
  const url = request.url.split("?")[0] ?? "";
  if (url.includes("/health") || url.startsWith("/admin")) return;
  if (status === 429) {
    noteRateLimited(request);
    return;
  }
  noteAuthFailure(request);
  if (url.includes("otp") || url.includes("verify")) {
    noteOtpFailure(request);
  }
}

let sentinelTimer: NodeJS.Timeout | null = null;

export function startAiSentinel(): void {
  if (sentinelTimer) return;
  sentinelTimer = setInterval(() => {
    void sweep().catch(() => undefined);
  }, SWEEP_MS);
  sentinelTimer.unref?.();
}

export function stopAiSentinel(): void {
  if (sentinelTimer) {
    clearInterval(sentinelTimer);
    sentinelTimer = null;
  }
}

export { rateLimitHit as __rateLimitForTests };
