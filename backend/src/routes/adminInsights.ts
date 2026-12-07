import { OrderStatus, Role, SettlementParty } from "@prisma/client";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { monitorEventLoopDelay } from "node:perf_hooks";
import os from "node:os";
import { Pool } from "pg";
import { Redis } from "ioredis";
import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { prisma, prismaFor, type DatabaseScope } from "../db.js";
import { recordAdminAudit } from "../audit.js";
import { env } from "../config.js";
import { ApiError } from "../errors.js";
import { redis } from "../redis.js";
import { pingObjectStorage } from "../media/r2.js";
import { activeFleetStreamClients } from "./fleetStream.js";
import { assertStaffAccess } from "../staffAccess.js";

const STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.IN_OFFICE_VERIFIER,
  Role.FINANCE_MANAGER,
  Role.FINANCE_OPS,
  Role.SUPPORT_AGENT,
  Role.GROWTH_PRICING,
] as const;

function requireStaff(request: { user?: { roles?: Role[] } }): void {
  if (!request.user?.roles?.some((r) => (STAFF_ROLES as readonly Role[]).includes(r))) {
    throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
  }
}

function requireSuperAdmin(request: { user?: { roles?: Role[] } }): void {
  if (!request.user?.roles?.includes(Role.SUPER_ADMIN)) {
    throw new ApiError(403, "FORBIDDEN", "SUPER_ADMIN access is required.");
  }
}

function isPublicIp(address: string): boolean {
  if (isIP(address) === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    if (a === undefined || b === undefined) return false;
    return !(
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0)
    );
  }
  return isIP(address) === 6 &&
    /^[23]/i.test(address) &&
    !address.toLowerCase().startsWith("2001:db8:");
}

async function assertPublicHost(hostname: string): Promise<string> {
  if (isIP(hostname)) {
    if (!isPublicIp(hostname)) {
      throw new ApiError(422, "INVALID_ENDPOINT", "Private and reserved network endpoints are not allowed.");
    }
    return hostname;
  }
  const resolved = await lookup(hostname, { all: true, verbatim: true });
  if (!resolved.length || resolved.some(({ address }) => !isPublicIp(address))) {
    throw new ApiError(422, "INVALID_ENDPOINT", "Endpoint must resolve only to public IP addresses.");
  }
  return resolved[0]!.address;
}

const connectionProbeSchema = z.object({
  slot: z.enum(["CORE_MOBILITY_DB", "COMMERCE_STORE_DB", "AUDIT_ANALYTICS_DB", "REALTIME_REDIS", "MEDIA_OBJECT_STORE"]),
  connectionString: z.string().max(4096).optional(),
  endpoint: z.string().url().max(512).optional(),
  bucket: z.string().trim().min(3).max(128).optional(),
  accessKeyId: z.string().max(256).optional(),
  secretAccessKey: z.string().max(512).optional(),
}).strict();

/* Armenian regional tax zones — placeholder statutory estimates; finance
   must replace with approved regional rates before production use. */
const GEO_TAX_ZONES = [
  { zone: "YEREVAN", lat: 40.1792, lng: 44.5151, radiusKm: 18, rate: 0.18 },
  { zone: "GYUMRI", lat: 40.1872, lng: 43.8478, radiusKm: 15, rate: 0.15 },
  { zone: "VANADZOR", lat: 40.8106, lng: 44.4917, radiusKm: 15, rate: 0.15 },
  { zone: "KAPAN", lat: 39.2157, lng: 46.4074, radiusKm: 20, rate: 0.12 },
] as const;
const DEFAULT_TAX_RATE = 0.1;
const PL_DAYS = 14;

function zoneFor(latitude: number | null, longitude: number | null): string {
  if (latitude == null || longitude == null) return "UNKNOWN";
  const toRad = (d: number) => (d * Math.PI) / 180;
  for (const z of GEO_TAX_ZONES) {
    const dLat = toRad(Number(latitude) - z.lat);
    const dLng = toRad(Number(longitude) - z.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(z.lat)) * Math.cos(toRad(Number(latitude))) * Math.sin(dLng / 2) ** 2;
    const km = 2 * 6371 * Math.asin(Math.sqrt(h));
    if (km <= z.radiusKm) return z.zone;
  }
  return "OTHER";
}

function taxRateFor(zone: string): number {
  return GEO_TAX_ZONES.find((z) => z.zone === zone)?.rate ?? DEFAULT_TAX_RATE;
}

export async function adminInsightsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    if (queryToken && !request.headers.authorization) {
      request.headers.authorization = `Bearer ${queryToken}`;
    }
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.post("/system/connections/test", async (request) => {
    requireSuperAdmin(request);
    const input = connectionProbeSchema.parse(request.body ?? {});
    const startedAt = Date.now();
    let ok = false;
    try {
      if (input.slot === "CORE_MOBILITY_DB" ||
          input.slot === "COMMERCE_STORE_DB" ||
          input.slot === "AUDIT_ANALYTICS_DB") {
        const raw = input.connectionString;
        if (!raw) throw new ApiError(400, "CONNECTION_REQUIRED", "Enter a PostgreSQL connection URI.");
        const url = new URL(raw);
        if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
          throw new ApiError(422, "INVALID_CONNECTION", "PostgreSQL URI is required.");
        }
        const resolvedIp = await assertPublicHost(url.hostname);
        const pool = new Pool({
          host: resolvedIp,
          port: Number(url.port) || 5432,
          user: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
          database: decodeURIComponent(url.pathname.slice(1)),
          ssl: { rejectUnauthorized: true, servername: url.hostname },
          max: 1,
          connectionTimeoutMillis: 5_000,
        });
        try {
          await pool.query("SELECT 1");
          ok = true;
        } finally {
          await pool.end();
        }
      } else if (input.slot === "REALTIME_REDIS") {
        const raw = input.connectionString;
        if (!raw) throw new ApiError(400, "CONNECTION_REQUIRED", "Enter a secure Redis URL.");
        const url = new URL(raw);
        if (url.protocol !== "rediss:") {
          throw new ApiError(422, "INVALID_CONNECTION", "Use a rediss:// URL for a secure Redis connection.");
        }
        const resolvedIp = await assertPublicHost(url.hostname);
        const candidate = new Redis({
          host: resolvedIp,
          port: Number(url.port) || 6380,
          username: decodeURIComponent(url.username) || undefined,
          password: decodeURIComponent(url.password) || undefined,
          db: Number(url.pathname.slice(1)) || 0,
          tls: { servername: url.hostname },
          lazyConnect: true,
          connectTimeout: 5_000,
          maxRetriesPerRequest: 1,
          retryStrategy: () => null,
        });
        try {
          await candidate.connect();
          await candidate.ping();
          ok = true;
        } finally {
          candidate.disconnect();
        }
      } else {
        const endpoint = input.endpoint ? new URL(input.endpoint) : null;
        if (
          !endpoint ||
          endpoint.protocol !== "https:" ||
          !endpoint.hostname.endsWith(".r2.cloudflarestorage.com") ||
          !input.bucket ||
          !input.accessKeyId ||
          !input.secretAccessKey
        ) {
          throw new ApiError(
            422,
            "INVALID_OBJECT_STORE",
            "Provide an HTTPS Cloudflare R2 endpoint, bucket, and access credentials.",
          );
        }
        const candidate = new S3Client({
          region: "auto",
          endpoint: endpoint.toString(),
          forcePathStyle: true,
          maxAttempts: 1,
          credentials: {
            accessKeyId: input.accessKeyId,
            secretAccessKey: input.secretAccessKey,
          },
        });
        const abortController = new AbortController();
        const timeout = setTimeout(() => abortController.abort(), 5_000);
        try {
          await candidate.send(
            new HeadBucketCommand({ Bucket: input.bucket }),
            { abortSignal: abortController.signal },
          );
          ok = true;
        } finally {
          clearTimeout(timeout);
          candidate.destroy();
        }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      ok = false;
    }
    const latencyMs = Date.now() - startedAt;
    await recordAdminAudit(request, {
      action: "system.connection.test",
      entityType: "InfrastructureConnection",
      entityId: input.slot,
      metadata: { ok, latencyMs },
    });
    return { slot: input.slot, ok, latencyMs, checkedAt: new Date().toISOString() };
  });

  /* ---------- P&L, commission split, geo-tax ---------- */

  app.get("/finance/pl", async (request) => {
    requireStaff(request);
    const since = new Date(Date.now() - PL_DAYS * 24 * 60 * 60 * 1000);

    const [orders, ledger, settlementsDriver, settlementsMerchant] = await Promise.all([
      prisma.order.findMany({
        where: {
          status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] },
          completedAt: { gte: since },
        },
        select: {
          fareAmd: true, driverTipAmd: true, pickupLatitude: true, pickupLongitude: true,
          completedAt: true, type: true,
        },
        orderBy: { completedAt: "asc" },
        take: 20_000,
      }),
      prisma.orderLedgerEntry.groupBy({
        by: ["party", "entryType"],
        where: { createdAt: { gte: since } },
        _sum: { grossAmd: true, commissionAmd: true, payoutAmd: true },
      }),
      prisma.driverWeeklySettlement.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { transferAmountAmd: true },
      }),
      prisma.merchantWeeklySettlement.groupBy({
        by: ["status"],
        _count: { _all: true },
        _sum: { payoutAmountAmd: true },
      }),
    ]);

    // Daily inflow/outflow series
    const days: Record<string, { inflowAmd: number; outflowAmd: number; orders: number }> = {};
    for (let i = PL_DAYS - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      days[d] = { inflowAmd: 0, outflowAmd: 0, orders: 0 };
    }
    let grossAmd = 0;
    let tipsAmd = 0;
    const zoneAgg: Record<string, { orders: number; grossAmd: number; estimatedTaxAmd: number }> = {};
    for (const o of orders) {
      const day = (o.completedAt ?? new Date()).toISOString().slice(0, 10);
      const bucket = days[day] ?? (days[day] = { inflowAmd: 0, outflowAmd: 0, orders: 0 });
      const fare = Number(o.fareAmd ?? 0);
      const tip = Number(o.driverTipAmd ?? 0);
      bucket.inflowAmd += fare;
      bucket.orders += 1;
      grossAmd += fare;
      tipsAmd += tip;
      const zone = zoneFor(
        o.pickupLatitude == null ? null : Number(o.pickupLatitude),
        o.pickupLongitude == null ? null : Number(o.pickupLongitude),
      );
      const z = (zoneAgg[zone] ??= { orders: 0, grossAmd: 0, estimatedTaxAmd: 0 });
      z.orders += 1;
      z.grossAmd += fare;
      z.estimatedTaxAmd += Math.round(fare * taxRateFor(zone));
    }
    const partyTotals = ledger.reduce(
      (acc, e) => {
        const key = `${e.party}:${e.entryType}`;
        acc[key] = {
          grossAmd: (acc[key]?.grossAmd ?? 0) + (e._sum.grossAmd ?? 0),
          commissionAmd: (acc[key]?.commissionAmd ?? 0) + (e._sum.commissionAmd ?? 0),
          payoutAmd: (acc[key]?.payoutAmd ?? 0) + (e._sum.payoutAmd ?? 0),
        };
        return acc;
      },
      {} as Record<string, { grossAmd: number; commissionAmd: number; payoutAmd: number }>,
    );

    const driverPayout = partyTotals[`${SettlementParty.DRIVER}:SETTLEMENT`]?.payoutAmd ?? 0;
    const merchantPayout = partyTotals[`${SettlementParty.MERCHANT}:SETTLEMENT`]?.payoutAmd ?? 0;
    const platformCommission = Object.values(partyTotals).reduce(
      (s, p) => s + p.commissionAmd, 0,
    );
    const refunds = ledger
      .filter((e) => e.entryType === "REFUND")
      .reduce((s, e) => s + (e._sum.payoutAmd ?? 0), 0);
    const estimatedTaxAmd = Object.values(zoneAgg).reduce((s, z) => s + z.estimatedTaxAmd, 0);

    return {
      periodDays: PL_DAYS,
      generatedAt: new Date().toISOString(),
      inflow: {
        grossAmd,
        tipsAmd,
        orderCount: orders.length,
        daily: Object.entries(days).map(([date, v]) => ({ date, ...v })),
      },
      outflow: {
        driverPayoutAmd: driverPayout,
        merchantPayoutAmd: merchantPayout,
        refundsAmd: refunds,
        estimatedTaxAmd,
        netAmd: grossAmd + tipsAmd - driverPayout - merchantPayout - refunds - estimatedTaxAmd,
      },
      commission: {
        platformCommissionAmd: platformCommission,
        commissionRate: grossAmd > 0 ? platformCommission / grossAmd : 0,
        splits: partyTotals,
      },
      geoTax: {
        disclaimer: "Estimated regional deductions — placeholder rates pending finance-approved statutory table.",
        zones: Object.entries(zoneAgg).map(([zone, v]) => ({
          zone, ...v, rate: taxRateFor(zone),
        })),
      },
      settlements: {
        drivers: settlementsDriver.map((s) => ({
          status: s.status, count: s._count._all, amountAmd: s._sum.transferAmountAmd ?? 0,
        })),
        merchants: settlementsMerchant.map((s) => ({
          status: s.status, count: s._count._all, amountAmd: s._sum.payoutAmountAmd ?? 0,
        })),
      },
    };
  });

  app.get("/finance/settlements", async (request) => {
    requireStaff(request);
    const [drivers, merchants] = await Promise.all([
      prisma.driverWeeklySettlement.findMany({
        include: {
          driver: { select: { user: { select: { firstName: true, lastName: true } } } },
        },
        orderBy: { periodEnd: "desc" },
        take: 100,
      }),
      prisma.merchantWeeklySettlement.findMany({
        include: { merchant: { select: { businessName: true } } },
        orderBy: { periodEnd: "desc" },
        take: 100,
      }),
    ]);
    return {
      drivers: drivers.map((s) => ({
        id: s.id,
        driver: `${s.driver.user.firstName} ${s.driver.user.lastName}`.trim(),
        periodStart: s.periodStart, periodEnd: s.periodEnd,
        tripCount: s.tripCount, grossEarningsAmd: s.grossEarningsAmd,
        cashDebtAmd: s.cashDebtAmd, transferAmountAmd: s.transferAmountAmd,
        status: s.status, paidAt: s.paidAt,
      })),
      merchants: merchants.map((s) => ({
        id: s.id,
        merchant: s.merchant.businessName,
        periodStart: s.periodStart, periodEnd: s.periodEnd,
        orderCount: s.orderCount, grossSalesAmd: s.grossSalesAmd,
        commissionAmd: s.commissionAmd, payoutAmountAmd: s.payoutAmountAmd,
        status: s.status, paidAt: s.paidAt,
      })),
    };
  });

  /* ---------- Infrastructure health ---------- */

  app.get("/system/health", async (request) => {
    requireStaff(request);
    const started = Date.now();
    // Event-loop lag sampled over the health-check window.
    const loopMonitor = monitorEventLoopDelay({ resolution: 20 });
    loopMonitor.enable();
    const pingDatabase = async (
      scope: DatabaseScope,
      configuredUrl: string | undefined,
    ) => {
      const startedAt = Date.now();
      try {
        await prismaFor(scope).$queryRaw`SELECT 1`;
        return {
          ok: true,
          latencyMs: Date.now() - startedAt,
          provider: configuredUrl ? "Dedicated PostgreSQL" : "DATABASE_URL fallback",
          fallback: !configuredUrl,
        };
      } catch {
        return {
          ok: false,
          latencyMs: Date.now() - startedAt,
          provider: configuredUrl ? "Dedicated PostgreSQL" : "DATABASE_URL fallback",
          fallback: !configuredUrl,
        };
      }
    };
    const [db, redisPing, redisInfo, coreMobility, commerce, audit, objectStorage] = await Promise.all([
      prisma.$queryRaw`SELECT 1`.then(() => ({ ok: true, ms: Date.now() - started })).catch((e) => ({
        ok: false, ms: Date.now() - started, error: e instanceof Error ? e.name : "DB_ERROR",
      })),
      (() => {
        const t0 = Date.now();
        return redis.ping().then(() => ({ ok: true, latencyMs: Date.now() - t0 })).catch(() => ({ ok: false, latencyMs: null }));
      })(),
      redis.info("memory").then((info) => {
        const used = /used_memory:(\d+)/.exec(info)?.[1];
        return { ok: true, usedMemoryMb: used ? Math.round(Number(used) / 1024 / 1024) : null };
      }).catch(() => ({ ok: false, usedMemoryMb: null })),
      pingDatabase("rides", env.CORE_MOBILITY_DB ?? env.RIDES_DATABASE_URL),
      pingDatabase("commerce", env.COMMERCE_STORE_DB ?? env.COMMERCE_DATABASE_URL),
      pingDatabase("audit", env.AUDIT_ANALYTICS_DB),
      pingObjectStorage(),
    ]);
    await new Promise((r) => setTimeout(r, 50));
    loopMonitor.disable();
    const loopLagMs = Math.round(loopMonitor.mean / 1e6);
    loopMonitor.reset();
    const mem = process.memoryUsage();
    const totalMemMb = Math.round(os.totalmem() / 1024 / 1024);
    return {
      status: db.ok && redisPing.ok ? "ok" : "degraded",
      uptimeSeconds: Math.floor(process.uptime()),
      checkedAt: new Date().toISOString(),
      components: {
        api: { ok: true, latencyMs: Date.now() - started },
        database: db,
        redis: { ...redisPing, ...redisInfo },
        connections: {
          coreMobility: coreMobility,
          commerceStores: commerce,
          auditAnalytics: audit,
          realtimeRedis: {
            ...redisPing,
            provider: env.REDIS_SENTINEL_HOSTS
              ? "Redis Sentinel"
              : env.REALTIME_REDIS
                ? "Dedicated Redis"
                : "REDIS_URL fallback",
            fallback: !env.REALTIME_REDIS && !env.REDIS_SENTINEL_HOSTS,
          },
          mediaObjectStore: objectStorage,
        },
        eventStreams: { activeSseClients: activeFleetStreamClients() },
      },
      resources: {
        cpuLoad: os.loadavg().map((v) => Math.round(v * 100) / 100),
        cpuCount: os.cpus().length,
        ramUsedMb: Math.round(mem.rss / 1024 / 1024),
        ramTotalMb: totalMemMb,
        ramPct: Math.round((mem.rss / os.totalmem()) * 100),
        heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
        eventLoopLagMs: loopLagMs,
        node: process.version,
      },
      failSafe: {
        mode: "monitoring",
        note: "Critical dependency failures degrade gracefully per-route; no automatic container isolation in this deployment profile.",
      },
    };
  });

  /* ---------- Map provider config ---------- */

  app.get("/map/config", async (request) => {
    const roles = request.user?.roles ?? [];
    const allowed =
      roles.some((r) => (STAFF_ROLES as readonly Role[]).includes(r)) ||
      roles.includes(Role.FLEET_PARTNER_ADMIN);
    if (!allowed) {
      throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
    }
    return {
      // Optional external live-traffic raster tile template ({z}/{x}/{y}).
      // e.g. TomTom/HERE traffic overlay URL. Null = fleet-derived layers only.
      trafficTileUrl: process.env.VONIX_TRAFFIC_TILE_URL ?? null,
    };
  });

  /* ---------- Live order density for pricing ---------- */

  app.get("/pricing/density", async (request) => {
    requireStaff(request);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activeStatuses = [
      OrderStatus.REQUESTED, OrderStatus.ACCEPTED, OrderStatus.DRIVER_EN_ROUTE,
      OrderStatus.ARRIVED_AT_PICKUP, OrderStatus.PREPARING, OrderStatus.READY_FOR_PICKUP,
      OrderStatus.READY_FOR_DELIVERY, OrderStatus.PICKED_UP, OrderStatus.IN_TRANSIT,
    ];
    const [cells, zones] = await Promise.all([
      prisma.$queryRaw<
        { lat: number; lng: number; active: bigint; recent: bigint; fare: unknown }[]
      >`
        SELECT
          ROUND("pickupLatitude"::numeric, 3) AS lat,
          ROUND("pickupLongitude"::numeric, 3) AS lng,
          COUNT(*) FILTER (WHERE status::text = ANY(${activeStatuses.map(String)})) AS active,
          COUNT(*) FILTER (WHERE "createdAt" >= ${since}) AS recent,
          COALESCE(SUM("fareAmd") FILTER (WHERE "createdAt" >= ${since}), 0) AS fare
        FROM "Order"
        WHERE "pickupLatitude" IS NOT NULL AND "pickupLongitude" IS NOT NULL
          AND "createdAt" >= ${new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)}
        GROUP BY 1, 2
        ORDER BY recent DESC
        LIMIT 200
      `,
      prisma.pricingZone.findMany({
        where: { isActive: true },
        select: { id: true, name: true, latitude: true, longitude: true, radiusMeters: true, baseMultiplier: true },
      }),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      windowHours: 24,
      cells: cells.map((c) => ({
        lat: Number(c.lat),
        lng: Number(c.lng),
        active: Number(c.active),
        orders24h: Number(c.recent),
        fareAmd24h: Number(c.fare),
      })),
      zones: zones.map((z) => ({
        id: z.id, name: z.name,
        lat: Number(z.latitude), lng: Number(z.longitude),
        radiusMeters: z.radiusMeters, baseMultiplier: Number(z.baseMultiplier),
      })),
    };
  });

  /* ---------- Security posture ---------- */

  app.get("/security/posture", async (request) => {
    requireStaff(request);
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [staffUsers, auditEvents24h, chatMessages24h, openTickets] = await Promise.all([
      prisma.user.findMany({
        where: { roles: { hasSome: [...STAFF_ROLES] } },
        select: { roles: true },
        take: 500,
      }),
      prisma.dispatchAdminAudit.count({ where: { createdAt: { gte: since24h } } }),
      prisma.supportChatMessage.count({ where: { createdAt: { gte: since24h } } }),
      prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
    ]);
    const roleCounts = new Map<string, number>();
    for (const u of staffUsers) {
      for (const r of u.roles) {
        if ((STAFF_ROLES as readonly Role[]).includes(r)) {
          roleCounts.set(r, (roleCounts.get(r) ?? 0) + 1);
        }
      }
    }
    return {
      generatedAt: new Date().toISOString(),
      controls: {
        rbacStaffAccounts: staffUsers.length,
        staffRoleDistribution: [...roleCounts.entries()].map(([role, count]) => ({ role, count })),
        adminAuditEvents24h: auditEvents24h,
        supportChatMessages24h: chatMessages24h,
        openSupportTickets: openTickets,
        deviceAttestation: "HMAC-SHA256 signed install-bound tokens (mobile)",
        botProtection: "Cloudflare Turnstile (web portals) + PoW/rate-limit/blacklist",
        secrets: "Environment-injected; no secrets in source control",
        payments: "Tokenized gateway references only — no raw PAN storage",
        ledgerIntegrity: "AES-256-at-rest database volume; append-only settlement entries",
      },
    };
  });
}
