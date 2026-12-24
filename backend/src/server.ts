import { readFile } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import compress from "@fastify/compress";
import jwt from "@fastify/jwt";
import websocket from "@fastify/websocket";
import multipart from "@fastify/multipart";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { env } from "./config.js";
import { disconnectAllPools, prisma } from "./db.js";
import { dispatchDueMerchantOrders } from "./courierDispatchScheduler.js";
import { recoverStalePickupDrivers } from "./driverRecoveryScheduler.js";
import { expireUnacceptedRideRequests } from "./rideSearchTimeout.js";
import { reserveDispatchScheduler } from "./services/reserveDispatch.js";
import { ApiError, unauthorized } from "./errors.js";
import { validateAccessClaims } from "./accessControl.js";
import { redis, redisSubscriber } from "./redis.js";
import { throttleCriticalRequest } from "./requestThrottle.js";
import {
  assertNotBlocked,
  HoneypotDecoy,
  isChallengePath,
  isHoneypotTripped,
  isPowPath,
  isSignedPath,
  randomDecoyPayload,
  recordRequestVelocity,
  securityRoutes,
  verifyPowHeader,
  verifyRequestSignature,
} from "./requestSecurity.js";
import { isTurnstilePath, verifyTurnstile } from "./turnstile.js";
import { registerCfAccessGuard } from "./cfAccess.js";
import { expireStaleSupportTickets } from "./routes/supportChat.js";
import {
  decryptPayload,
  encryptPayload,
  payloadKeyFor,
  requestInstallId,
  sendEncryptedJson,
  wantsEncryptedResponse,
} from "./payloadCrypto.js";

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_VECTORS = /<\/?script|javascript:|vbscript:|data:text\/html|on(?:error|load|click|focus|mouseover|submit)\s*=/gi;
const SQL_INJECTION = /\b(?:union\s+select|drop\s+table|insert\s+into|delete\s+from|truncate\s+table|exec(?:ute)?\s*\(|xp_cmdshell)\b|;\s*--|\/\*.*\*\//i;

const ROOT_DECOY_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Vonix — Ride &amp; Delivery</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #0b1020; color: #e8ecf8; padding: 2rem;
  }
  main { max-width: 34rem; text-align: center; }
  .mark {
    width: 3.5rem; height: 3.5rem; margin: 0 auto 1.25rem; border-radius: 1rem;
    background: linear-gradient(135deg, #4f7cff, #22d3ee); display: grid; place-items: center;
    font-weight: 800; font-size: 1.5rem; color: #fff;
  }
  h1 { font-size: 1.9rem; letter-spacing: -0.02em; margin-bottom: 0.75rem; }
  p { color: #9aa6c4; line-height: 1.6; font-size: 1rem; }
  .foot { margin-top: 2rem; font-size: 0.8rem; color: #5b6785; }
</style>
</head>
<body>
<main>
  <div class="mark">V</div>
  <h1>Vonix</h1>
  <p>Ride, deliver and shop — fast, local and on demand. Download the app to get started.</p>
  <p class="foot">&copy; Vonix. All rights reserved.</p>
</main>
</body>
</html>`;

function assertSafeText(value: string): void {
  if (CONTROL_CHARS.test(value)) {
    throw new ApiError(400, "INVALID_INPUT", "Request contains disallowed control characters.");
  }
  if (SQL_INJECTION.test(value)) {
    throw new ApiError(400, "INVALID_INPUT", "Request contains a disallowed pattern.");
  }
}

function sanitizePayload(value: unknown, depth: number): void {
  if (depth > 12 || value === null || value === undefined) return;
  if (typeof value === "string") {
    assertSafeText(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) sanitizePayload(item, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key.length > 200) {
        throw new ApiError(400, "INVALID_INPUT", "Request contains an oversized field name.");
      }
      sanitizePayload(child, depth + 1);
    }
  }
}

function sanitizeUntrustedText(value: string): string {
  return value.replace(SCRIPT_VECTORS, "");
}

function neutralizeScriptVectors(value: unknown, depth: number): void {
  if (depth > 12 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      if (typeof value[i] === "string") value[i] = sanitizeUntrustedText(value[i]);
      else neutralizeScriptVectors(value[i], depth + 1);
    }
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (typeof child === "string") {
      (value as Record<string, unknown>)[key] = sanitizeUntrustedText(child);
    } else {
      neutralizeScriptVectors(child, depth + 1);
    }
  }
}

function scanQueryParams(query: unknown, depth = 0): void {
  if (depth > 6 || query === null || query === undefined) return;
  if (typeof query === "string") {
    assertSafeText(query);
    return;
  }
  if (Array.isArray(query)) {
    for (const item of query) scanQueryParams(item, depth + 1);
    return;
  }
  if (typeof query === "object") {
    for (const child of Object.values(query as Record<string, unknown>)) {
      scanQueryParams(child, depth + 1);
    }
  }
}
import { authRoutes } from "./routes/auth.js";
import { ACCESS_COOKIE_NAME, ACCESS_CSRF_HEADER } from "./auth.js";
import { partnerAuthRoutes } from "./routes/partnerAuth.js";
import {
  driverAppRoutes,
  mopedLocationCompatibilityRoutes,
} from "./routes/driverApp.js";
import { driverRoutes } from "./routes/drivers.js";
import { identityRoutes } from "./routes/identity.js";
import { mopedCourierRoutes } from "./routes/mopedCourier.js";
import { dispatchRoutes } from "./routes/dispatch.js";
import { foodOrderRoutes } from "./routes/foodOrders.js";
import { merchantRoutes } from "./routes/merchants.js";
import { merchantGraphqlRoutes } from "./routes/merchantGraphql.js";
import { nearbyMerchantRoutes } from "./routes/nearbyMerchants.js";
import { orderRoutes } from "./routes/orders.js";
import { tripChatRoutes } from "./routes/tripChat.js";
import { requireAdminView } from "./staffRbac.js";
import { loyaltyRoutes } from "./routes/loyalty.js";
import { placesRoutes } from "./routes/places.js";
import { requestRoutes } from "./routes/requests.js";
import { routeRoutes } from "./routes/routes.js";
import { reservationsRoutes } from "./routes/reservations.js";
import { trackingRoutes } from "./routes/tracking.js";
import { storefrontRoutes } from "./routes/storefront.js";
import { campaignRoutes } from "./routes/campaigns.js";
import {
  announcementPublicRoutes,
  appConfigRoutes,
  promotionRoutes,
  promosRoutes,
} from "./routes/appPublic.js";
import {
  driverSuiteRoutes,
  merchantSuiteRoutes,
  partnerSupportRoutes,
  partnerBenchmarksRoutes,
} from "./routes/partnerSuite.js";
import {
  driverAuthRoutes,
  driverOnboardingRoutes,
} from "./routes/driverAuth.js";
import { aiConciergeRoutes } from "./routes/aiConciergeController.js";
import { adminPortalRoutes } from "./routes/adminPortal.js";
import { partnerPortalRoutes } from "./routes/partnerPortal.js";
import {
  fleetDriverRoutes,
  fleetPortalRoutes,
  merchantDeliveryRoutes,
  merchantExternalDeliveryRoutes,
  driverPodRoutes,
  publicTrackingRoutes,
} from "./routes/fleetVehicles.js";
import { partnerWebRoutes } from "./routes/partnerWeb.js";
import { adminPartnerRoutes, adminStaffRoutes } from "./routes/adminPartners.js";
import { adminEnterpriseRoutes, adminEventsRoutes } from "./routes/adminEnterprise.js";
import { geoConditionsRoutes } from "./routes/geoConditions.js";
import { navigationTtsRoutes } from "./routes/navigationTts.js";
import { catalogRoutes } from "./routes/catalog.js";
import { searchRoutes } from "./routes/search.js";
import { adminFleetStreamRoutes, partnerFleetStreamRoutes } from "./routes/fleetStream.js";
import { adminInsightsRoutes } from "./routes/adminInsights.js";
import { adminRemoteConfigRoutes } from "./routes/adminRemoteConfig.js";
import { adminEnterpriseOpsRoutes } from "./routes/adminEnterpriseOps.js";
import { adminPromotionUploadRoutes } from "./routes/adminPromotionUploads.js";
import { adminFinanceRoutes, financeRoutes } from "./routes/finance.js";
import { mediaRoutes } from "./routes/media.js";
import {
  deviceRoutes,
  kycScanAdminRoutes,
  kycScanPublicRoutes,
  publicDirectoryRoutes,
} from "./routes/kycBridge.js";
import { edgeSecretOnRequest } from "./security/edgeGuard.js";
import { hostLockOnRequest } from "./security/hostLock.js";
import {
  aiSentinelRoutes,
  sentinelMetricsHook,
  startAiSentinel,
  stopAiSentinel,
} from "./security/aiSentinel.js";
import { idleScanFlags } from "./scanFlags.js";
import { detectRiderDriverCollusion } from "./security/antiFraud.js";
import { supportChatRoutes, guestSupportRoutes } from "./routes/supportChat.js";
import { savedAddressesRoutes } from "./routes/savedAddresses.js";
import {
  ballerineDocumentRoutes,
  ballerineWebhookRoutes,
} from "./ballerine.js";
import {
  adminVerificationRoutes,
  verificationRoutes,
} from "./routes/verification.js";
import {
  flushTrackingBuffers,
  registerTrackingWebsocket,
} from "./websocket/tracking.js";
import { aggregateDailySettlements } from "./dailySettlementAggregation.js";
import { generateWeeklyDriverSettlements } from "./driverWeeklySettlement.js";
import { generateWeeklyMerchantSettlements } from "./merchantWeeklySettlement.js";
import { expireMaturedVonixCoinsForAllUsers } from "./vonixCoins.js";
import { startMerchantAcceptanceSweeper } from "./merchantAcceptance.js";
import "./types.js";
import { pathToFileURL } from "node:url";

const PUBLIC_API_PATTERNS: readonly RegExp[] = [
  /^\/api\/auth\//,
  /^\/api\/v1\/auth\//,
  /^\/v1\/auth\//,
  /^\/api\/v1\/vonix\/auth\//,
  /^\/api\/partner\/auth\//,
  /^\/api\/v1\/partner\/auth\//,
  /^\/v1\/partner\/auth\//,
  /^\/v1\/catalog\//,
  /^\/v1\/category-icons\//,
  /^\/v1\/search\/?$/,
  /^\/v1\/navigation\//,
  /^\/v1\/security\//,
  /^\/(?:api|api\/v1|v1)\/places\//,
  /^\/(?:api|api\/v1|v1)\/geo\//,
  /^\/(?:api|api\/v1|v1)\/merchants\/nearby\/?$/,
  /^\/(?:api|api\/v1|v1)\/food\/restaurants/,
  /^\/(?:api|api\/v1|v1)\/app\/config\/?$/,
  /^\/(?:api|api\/v1|v1)\/app\/theme\/?$/,
  /^\/(?:api|api\/v1|v1)\/app\/announcements\/?$/,
  /^\/(?:api|api\/v1|v1)\/announcements\/[^/]+\/(?:impression|click)\/?$/,
  /^\/(?:api|api\/v1|v1)\/promotions\/active\/?$/,
  /^\/(?:api|api\/v1|v1)\/promos\/active\/?$/,
  /^\/(?:api|api\/v1|v1)\/public\//,
  /^\/(?:api|api\/v1|v1)\/campaigns\/active\/?$/,
  /^\/(?:api|api\/v1|v1)\/partner\/benchmarks\/?$/,
];

export function isProtectedApiPath(method: string, url: string): boolean {
  if (method === "OPTIONS") return false;
  const path = url.split("?")[0] ?? "";
  return /^\/(?:api|v1)(?:\/|$)/.test(path);
}

export function isPublicApiPath(method: string, url: string): boolean {
  const path = url.split("?")[0] ?? "";
  if (path.includes("/webhook")) return true;
  if (method === "POST" && /^\/(?:api|api\/v1|v1)\/routes\/quote\/?$/.test(path)) {
    return true;
  }
  return PUBLIC_API_PATTERNS.some((pattern) => pattern.test(path));
}

export function buildServer() {
  let dispatchScheduleTimer: NodeJS.Timeout | undefined;
  let rideSearchTimeoutTimer: NodeJS.Timeout | undefined;
  let dispatchScheduleRunning = false;
  let settlementAggregationTimer: NodeJS.Timeout | undefined;
  let settlementAggregationRunning = false;
  let driverRecoveryTimer: NodeJS.Timeout | undefined;
  let driverRecoveryRunning = false;
  let weeklySettlementTimer: NodeJS.Timeout | undefined;
  let weeklySettlementRunning = false;
  let coinExpiryTimer: NodeJS.Timeout | undefined;
  let coinExpiryRunning = false;
  let supportExpiryTimer: NodeJS.Timeout | undefined;
  let collusionTimer: NodeJS.Timeout | undefined;
  let supportExpiryRunning = false;
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === "development" ? "info" : "warn",
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "req.url",
          "res.headers.set-cookie",
          "*.password",
          "*.passwordHash",
          "*.token",
          "*.tokenHash",
          "*.otp",
          "*.code",
          "*.cardNumber",
          "*.cvv",
          "req.body.password",
          "req.body.refreshToken",
          "req.body.code",
          "req.body.otp",
          "req.body.cardNumber",
          "req.body.cvv",
        ],
        censor: "[REDACTED]",
      },
      serializers: {
        req: (request) => ({ method: request.method }),
      },
    },
    // 15 MB body limit to accommodate KYC image, signature, and receipt
    // multipart uploads (multipart's own fileSize limit is 10 MB).
    bodyLimit: 15 * 1024 * 1024,
    trustProxy: env.TRUST_PROXY,
  });
  // No-store cache headers for all admin routes to prevent stale admin data
  app.addHook("onResponse", (request, reply) => {
    const url = request.raw.url || "";
    if (url.startsWith("/admin") || url.startsWith("/v1/admin")) {
      reply.header("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      reply.header("Pragma", "no-cache");
      reply.header("Expires", "0");
    }
  });
  const onRedisError = (error: Error) => {
    app.log.warn(
      { errorName: error.name },
      "Redis connection error; health checks will report the dependency status.",
    );
  };
  redis.on("error", onRedisError);
  redisSubscriber.on("error", onRedisError);

  app.register(cookie);
  app.register(compress, {
    threshold: 1024,
  });
  // Ed25519 (EdDSA) access tokens when JWT_ACCESS_PRIVATE_KEY is configured;
  // falls back to HS256 JWT_ACCESS_SECRET otherwise. Tokens live 15 minutes.
  const jwtAccessKey = env.JWT_ACCESS_PRIVATE_KEY;
  app.register(jwt, jwtAccessKey
    ? {
        secret: jwtAccessKey,
        sign: {
          expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
          algorithm: "EdDSA",
        },
        verify: {
          algorithms: ["EdDSA"],
          cache: 1_000,
          cacheTTL: env.ACCESS_TOKEN_TTL_SECONDS * 1_000,
        },
      }
    : {
        secret: env.JWT_ACCESS_SECRET,
        sign: { expiresIn: env.ACCESS_TOKEN_TTL_SECONDS },
        verify: {
          cache: 1_000,
          cacheTTL: env.ACCESS_TOKEN_TTL_SECONDS * 1_000,
        },
      });
  app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  registerCfAccessGuard(app);
  app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 4, fields: 8, parts: 12 },
  });

  // Ensure local upload directories exist before the server accepts requests.
  // Render's ephemeral filesystem starts empty; mkdir -p equivalent prevents
  // ENOENT on KYC scans, merchant/courier documents, and receipts.
  ;(async () => {
    const uploadRoot = join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "..",
      "private-uploads",
    );
    for (const dir of ["kyc-scan", "merchant-documents", "courier-documents"]) {
      await mkdir(join(uploadRoot, dir), { recursive: true }).catch(() => {
        // Directory may already exist or be read-only; uploads fall back to R2.
      });
    }
  })();

  const routeTable: { method: string; url: string }[] = [];
  app.decorate("routeTable", routeTable);
  app.addHook("onRoute", (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      routeTable.push({ method, url: route.url });
    }
  });

  app.decorate("authenticate", async (request) => {
    if (request.authenticatedByHook) return;
    const authHeader = request.headers.authorization;
    let cookieAuthed = false;
    if (authHeader?.startsWith("Bearer ")) {
      try {
        await request.jwtVerify();
      } catch {
        throw unauthorized();
      }
    } else {
      // Admin portal path: HttpOnly cookie session. Cookie-authenticated
      // mutations must carry the custom CSRF header (SameSite=Strict already
      // blocks cross-site sends; the header defeats same-site subdomain XSS
      // and forged form posts).
      const cookieToken = request.cookies?.[ACCESS_COOKIE_NAME];
      if (!cookieToken) throw unauthorized();
      // CSRF header is only enforceable against browser clients: browsers
      // always send Origin/Referer/Sec-Fetch-* on mutations, while native
      // apps (which persist the cookie jar across requests) send none.
      const looksLikeBrowser =
        request.headers.origin !== undefined ||
        request.headers.referer !== undefined ||
        request.headers["sec-fetch-site"] !== undefined;
      if (
        looksLikeBrowser &&
        !["GET", "HEAD", "OPTIONS"].includes(request.method)
      ) {
        const csrf = request.headers[ACCESS_CSRF_HEADER.toLowerCase()];
        if (csrf !== "1") {
          throw new ApiError(403, "CSRF_REQUIRED", "Missing CSRF header.");
        }
      }
      try {
        request.user = (await app.jwt.verify(cookieToken)) as typeof request.user;
      } catch {
        throw unauthorized();
      }
      cookieAuthed = true;
    }
    request.user = await validateAccessClaims(request.user);
    request.authenticatedByHook = true;
    void cookieAuthed;
  });

  app.decorate("requireRegisteredUser", async (request) => {
    await app.authenticate(request);
    if (request.user.isGuest) {
      throw new ApiError(
        401,
        "AUTH_REQUIRED",
        "Create an account or sign in to place orders.",
      );
    }
  });

  if (env.PAYLOAD_ENCRYPTION) {
    app.addContentTypeParser(
      "application/vonix+json",
      { parseAs: "string", bodyLimit: 512 * 1024 },
      (request, body, done) => {
        try {
          const key = payloadKeyFor(requestInstallId(request));
          const plaintext = decryptPayload(body as string, key);
          done(null, JSON.parse(plaintext));
        } catch (error) {
          done(error as Error);
        }
      },
    );
  }

  const allowedOrigins = new Set(env.CORS_ORIGINS);
  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      reply
        .header("Access-Control-Allow-Origin", origin)
        .header("Access-Control-Allow-Credentials", "true")
        .header("Vary", "Origin");
    }
    if (request.method === "OPTIONS") {
      if (origin && !allowedOrigins.has(origin)) {
        throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This request origin is not allowed.");
      }
      return reply
        .header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
        .header("Access-Control-Allow-Headers", "Authorization,Content-Type,X-Idempotency-Key,X-Vonix-Install-Id")
        .header("Access-Control-Max-Age", "600")
        .code(204)
        .send();
    }
    await assertNotBlocked(request);
    await recordRequestVelocity(request);
    if (
      env.REQUEST_SIGNING_REQUIRED &&
      isSignedPath(request.method, request.url) &&
      !isChallengePath(request.url) &&
      (await isHoneypotTripped(request.ip))
    ) {
      throw new HoneypotDecoy();
    }
    await throttleCriticalRequest(request, app.authenticate);
  });

  app.addHook("preHandler", async (request) => {
    if (request.authenticatedByHook) return;
    if (!isProtectedApiPath(request.method, request.url)) return;
    if (isPublicApiPath(request.method, request.url)) return;
    await app.authenticate(request);
    request.authenticatedByHook = true;
  });

  // Strict per-view RBAC for the VONIX OPS surface — runs after auth so
  // request.user.roles is populated for both Bearer and cookie sessions.
  app.addHook("preHandler", async (request) => {
    requireAdminView(request);
  });

  app.addHook("preValidation", async (request) => {
    if (isTurnstilePath(request.method, request.url)) {
      await verifyTurnstile(request);
    }
    if (isSignedPath(request.method, request.url) && env.REQUEST_SIGNING_REQUIRED) {
      await verifyRequestSignature(request);
    }
    if (isPowPath(request.method, request.url) && env.POW_REQUIRED) {
      await verifyPowHeader(request);
    }
    scanQueryParams(request.query);
    scanQueryParams(request.params);
    if (!request.body || typeof request.body !== "object") return;
    const json = JSON.stringify(request.body);
    if (json.length > 200_000) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", "Request payload is too large.");
    }
    sanitizePayload(request.body, 0);
    neutralizeScriptVectors(request.body, 0);
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply
      .removeHeader("x-powered-by")
      .removeHeader("server")
      .header("x-content-type-options", "nosniff")
      .header("x-frame-options", "DENY")
      .header("referrer-policy", "no-referrer")
      .header("cross-origin-resource-policy", "same-site");
    if (
      env.PAYLOAD_ENCRYPTION &&
      wantsEncryptedResponse(request) &&
      typeof payload === "string" &&
      payload.startsWith("{")
    ) {
      const key = payloadKeyFor(requestInstallId(request));
      return encryptPayload(payload, key);
    }
    return payload;
  });

  app.get("/health/live", async () => ({ status: "ok" }));

  // Render/edge load-balancer probe: single cheap SELECT, no Redis or heavy
  // work. Lives outside /v1/* and /api/* so the edge-secret guard never
  // applies. Render's health check is configured for GET /healthz.
  app.get("/healthz", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  // Root decoy: never redirect to /admin. Browser/probe hits get a static,
  // self-contained landing page; flagged honeypot clients get a random payload.
  app.get("/", async (request, reply) => {
    if (await isHoneypotTripped(request.ip)) {
      return reply.code(200).send(randomDecoyPayload());
    }
    return reply
      .header("Cache-Control", "no-store")
      .type("text/html; charset=utf-8")
      .send(ROOT_DECOY_HTML);
  });

  // Liveness probe: pure 200 with no DB/Redis work so uptime checks can never
  // wake Neon or burn Upstash commands. Render Health Check Path = /health.
  app.get("/health", async () => ({ status: "ok" }));

  // Readiness is cached for 60s: external probes share one DB+Redis check per
  // minute instead of waking Neon on every hit.
  let readinessCache: { at: number; body: Record<string, unknown>; code: number } | null = null;
  app.get("/health/ready", async (request, reply) => {
    const now = Date.now();
    if (readinessCache && now - readinessCache.at < 60_000) {
      return reply.code(readinessCache.code).send(readinessCache.body);
    }
    const checks = await Promise.all([
      prisma.$queryRaw`SELECT 1`.then(
        () => "ok" as const,
        (error: unknown) => {
          request.log.error({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Readiness check: PostgreSQL unavailable.");
          return "unavailable" as const;
        },
      ),
      redis.ping().then(
        () => "ok" as const,
        (error: unknown) => {
          request.log.error({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Readiness check: Redis unavailable.");
          return "unavailable" as const;
        },
      ),
    ]);
    const healthy = checks.every((check) => check === "ok");
    const body = {
      status: healthy ? "ok" : "unhealthy",
      checks: { postgres: checks[0], redis: checks[1] },
    };
    readinessCache = { at: now, body, code: healthy ? 200 : 503 };
    return reply.code(readinessCache.code).send(body);
  });

  const routeGroups = [
    { suffix: "auth", plugin: authRoutes },
    { suffix: "verification", plugin: verificationRoutes },
    { suffix: "driver", plugin: driverAppRoutes },
    { suffix: "driver", plugin: driverSuiteRoutes },
    { suffix: "driver/auth", plugin: driverAuthRoutes },
    { suffix: "driver", plugin: driverOnboardingRoutes },
    { suffix: "driver", plugin: fleetDriverRoutes },
    { suffix: "driver", plugin: driverPodRoutes },
    { suffix: "courier/moped", plugin: mopedCourierRoutes },
    { suffix: "identity", plugin: identityRoutes },
    { suffix: "drivers", plugin: driverRoutes },
    { suffix: "dispatch", plugin: dispatchRoutes },
    { suffix: "merchants", plugin: merchantRoutes },
    { suffix: "merchants", plugin: merchantSuiteRoutes },
    { suffix: "merchants", plugin: nearbyMerchantRoutes },
    { suffix: "food", plugin: storefrontRoutes },
    { suffix: "food", plugin: foodOrderRoutes },
    { suffix: "orders", plugin: orderRoutes },
    { suffix: "loyalty", plugin: loyaltyRoutes },
    { suffix: "campaigns", plugin: campaignRoutes },
    { suffix: "places", plugin: placesRoutes },
    { suffix: "addresses", plugin: savedAddressesRoutes },
    { suffix: "requests", plugin: requestRoutes },
    { suffix: "routes", plugin: routeRoutes },
    { suffix: "reservations", plugin: reservationsRoutes },
    { suffix: "geo", plugin: geoConditionsRoutes },
    { suffix: "tracking", plugin: trackingRoutes },
    { suffix: "concierge", plugin: aiConciergeRoutes },
    { suffix: "assistant", plugin: aiConciergeRoutes },
    { suffix: "finance", plugin: financeRoutes },
    { suffix: "media", plugin: mediaRoutes },
    { suffix: "devices", plugin: deviceRoutes },
    { suffix: "public", plugin: publicDirectoryRoutes },
  ] as const;
  for (const routeGroup of routeGroups) {
    app.register(routeGroup.plugin, { prefix: `/api/${routeGroup.suffix}` });
    app.register(routeGroup.plugin, { prefix: `/api/v1/${routeGroup.suffix}` });
    app.register(routeGroup.plugin, { prefix: `/v1/${routeGroup.suffix}` });
  }
  for (const prefix of ["/api/app", "/api/v1/app", "/v1/app"]) {
    app.register(appConfigRoutes, { prefix });
  }
  for (const prefix of ["/api/promotions", "/api/v1/promotions", "/v1/promotions"]) {
    app.register(promotionRoutes, { prefix });
  }
  // Signed-in promo endpoints (`/promos/active`, `/promos/redeem`) — a DISTINCT
  // prefix so `GET /promotions/active` (public feed) and `GET /promos/active`
  // never collide on the same method+path (the "already declared" boot crash).
  for (const prefix of ["/api/promos", "/api/v1/promos", "/v1/promos"]) {
    app.register(promosRoutes, { prefix });
  }
  for (const prefix of ["/api/announcements", "/api/v1/announcements", "/v1/announcements"]) {
    app.register(announcementPublicRoutes, { prefix });
  }
  for (const prefix of ["/api/partner", "/api/v1/partner", "/v1/partner"]) {
    app.register(partnerBenchmarksRoutes, { prefix });
    app.register(partnerSupportRoutes, { prefix });
  }
  app.register(authRoutes, { prefix: "/api/v1/vonix/auth" });
  for (const prefix of ["/api/moped", "/api/v1/moped", "/v1/moped"]) {
    app.register(mopedLocationCompatibilityRoutes, { prefix });
  }
  for (const prefix of [
    "/api/partner/auth",
    "/api/v1/partner/auth",
    "/v1/partner/auth",
  ]) {
    app.register(partnerAuthRoutes, { prefix });
  }
  for (const prefix of ["/api/merchants", "/api/v1/merchants", "/v1/merchants"]) {
    app.register(merchantGraphqlRoutes, { prefix });
  }
  for (const prefix of ["/api/v1/admin", "/v1/admin"]) {
    app.register(adminVerificationRoutes, { prefix });
  }
  app.register(adminPortalRoutes, { prefix: "/admin" });
  app.register(partnerPortalRoutes, { prefix: "/v1/partner" });
  app.register(fleetPortalRoutes, { prefix: "/v1/partner/fleet" });
  app.register(merchantDeliveryRoutes, { prefix: "/v1/merchant" });
  app.register(merchantDeliveryRoutes, { prefix: "/api/v1/merchant" });
  app.register(merchantExternalDeliveryRoutes, { prefix: "/v1/merchant" });
  app.register(merchantExternalDeliveryRoutes, { prefix: "/api/v1/merchant" });
  app.register(publicTrackingRoutes);
  app.register(partnerFleetStreamRoutes, { prefix: "/v1/partner" });
  app.register(supportChatRoutes, { prefix: "/v1/support" });
  app.register(guestSupportRoutes, { prefix: "/v1/support" });
  for (const prefix of ["/api/trip", "/api/v1/trip", "/v1/trip"]) {
    app.register(tripChatRoutes, { prefix });
  }
  app.register(partnerWebRoutes, { prefix: "/partner" });
  app.register(securityRoutes, { prefix: "/v1/security" });
  app.register(navigationTtsRoutes, { prefix: "/v1/navigation" });
  app.register(catalogRoutes, { prefix: "/v1" });
  app.register(searchRoutes, { prefix: "/v1/search" });
  for (const prefix of ["/api/v1/admin", "/v1/admin"]) {
    app.register(adminPartnerRoutes, { prefix });
    app.register(adminStaffRoutes, { prefix });
    app.register(adminEnterpriseRoutes, { prefix });
    app.register(adminEventsRoutes, { prefix });
    app.register(adminFleetStreamRoutes, { prefix });
    app.register(adminInsightsRoutes, { prefix });
    app.register(adminRemoteConfigRoutes, { prefix });
    app.register(adminEnterpriseOpsRoutes, { prefix });
    app.register(adminFinanceRoutes, { prefix: `${prefix}/finance` });
    app.register(kycScanAdminRoutes, { prefix });
    app.register(aiSentinelRoutes, { prefix });
  }
  for (const prefix of ["/api/v1/ops", "/v1/ops"]) {
    app.register(adminPromotionUploadRoutes, { prefix });
  }
  app.register(kycScanPublicRoutes);
  // Zero-trust firewall: VONIX OPS host lockout + Cloudflare Access assertion
  // + ORIGIN_SECRET. Runs on every request before the edge-secret and auth
  // hooks; a request rejected here never reaches route handlers.
  app.addHook("onRequest", hostLockOnRequest as never);
  app.addHook("onRequest", edgeSecretOnRequest as never);
  app.addHook("onResponse", sentinelMetricsHook as never);
  for (const prefix of ["/api/v1/verification", "/v1/verification"]) {
    app.register(ballerineWebhookRoutes, { prefix });
    app.register(ballerineDocumentRoutes, { prefix });
  }
  for (const prefix of ["/api/tracking", "/api/v1/tracking", "/v1/tracking"]) {
    app.register(registerTrackingWebsocket, { prefix });
  }

  app.setNotFoundHandler((request, reply) => {
    request.log.warn(
      {
        method: request.method,
        url: request.url.split("?")[0],
      },
      "[404 Mismatch]",
    );
    return reply.code(404).send({
      error: { code: "NOT_FOUND", message: "Route not found." },
    });
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HoneypotDecoy) {
      request.log.warn({ ip: request.ip }, "Honey-pot decoy served to flagged client.");
      return reply.code(200).send(randomDecoyPayload());
    }
    if (error instanceof ZodError) {
      const validationIssues = error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: issue.code,
        message: issue.message,
      }));
      // For union rejections (e.g. deliveryDetails matching neither moped nor cargo),
      // prefer the branch with the fewest inner errors so the client sees
      // "deliveryDetails.vehicleClass" instead of just "deliveryDetails".
      // Zod v4 exposes union sub-errors via issue.errors on issues with
      // code === "invalid_union" (error.unionErrors does not exist in Zod v4).
      // issue.errors is $ZodIssue[][]: one array per union branch.
      // Sub-issue paths are relative to the union value, so prepend the parent path.
      let bestBranchIssues: typeof validationIssues | null = null;
      for (const issue of error.issues) {
        if (issue.code === "invalid_union") {
          const parentPath = issue.path.map(String).join(".");
          for (const branchErrors of issue.errors) {
            const branchIssues = branchErrors.map((sub) => ({
              path: parentPath ? `${parentPath}.${sub.path.map(String).join(".")}` : sub.path.map(String).join("."),
              code: sub.code,
              message: sub.message,
            }));
            if (
              bestBranchIssues === null ||
              branchIssues.length < bestBranchIssues.length
            ) {
              bestBranchIssues = branchIssues;
            }
          }
        }
      }
      const finalIssues = bestBranchIssues ?? validationIssues;
      // Deduplicate paths so "deliveryDetails, deliveryDetails" becomes just
      // "deliveryDetails". Preserve nested paths like "deliveryDetails.vehicleClass".
      const seen = new Set<string>();
      const uniqueFields = finalIssues
        .map((issue) => issue.path)
        .filter((path) => {
          const key = path;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      request.log.info(
        { validationIssues: finalIssues },
        "Request rejected by input validation.",
      );
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          fields: uniqueFields,
          issues: finalIssues,
        },
      });
    }
    if (error instanceof ApiError) {
      if (error.statusCode === 401 || error.statusCode === 403) {
        request.log.warn(
          {
            requestId: request.id,
            method: request.method,
            route: request.routeOptions.url ?? request.url.split("?")[0],
            statusCode: error.statusCode,
            code: error.code,
          },
          "Request rejected by authentication or authorization.",
        );
      }
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ?? {}),
        },
      });
    }
    if (
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number" &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      return reply.code(error.statusCode).send({
        error: {
          code: "BAD_REQUEST",
          message: "The request could not be processed.",
        },
      });
    }
    if (error instanceof Prisma.PrismaClientInitializationError) {
      request.log.error(
        { code: error.errorCode ?? "DATABASE_UNAVAILABLE" },
        "Database connection could not be established.",
      );
      return reply.code(503).send({
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "The service is temporarily unavailable. Please try again.",
        },
      });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      request.log.error({ code: error.code }, "Database operation failed.");
      return reply.code(500).send({
        error: { code: "INTERNAL_ERROR", message: "An internal error occurred." },
      });
    }
    request.log.error({ err: error }, "Request failed.");
    return reply.code(500).send({
      error: { code: "INTERNAL_ERROR", message: "An internal error occurred." },
    });
  });

  app.addHook("onClose", async () => {
    stopAiSentinel();
    if (collusionTimer) clearInterval(collusionTimer);
    if (dispatchScheduleTimer) clearInterval(dispatchScheduleTimer);
    if (rideSearchTimeoutTimer) clearInterval(rideSearchTimeoutTimer);
    if (settlementAggregationTimer) clearInterval(settlementAggregationTimer);
    if (driverRecoveryTimer) clearInterval(driverRecoveryTimer);
    if (weeklySettlementTimer) clearInterval(weeklySettlementTimer);
    if (coinExpiryTimer) clearInterval(coinExpiryTimer);
    if (supportExpiryTimer) clearInterval(supportExpiryTimer);
    reserveDispatchScheduler.stop();
    try {
      await flushTrackingBuffers().catch((error: unknown) => {
        app.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Could not flush all tracking points during shutdown.",
        );
      });
    } finally {
      try {
        await prisma.$disconnect();
        await disconnectAllPools();
      } finally {
        redis.removeListener("error", onRedisError);
        redisSubscriber.removeListener("error", onRedisError);
        redisSubscriber.disconnect();
        redis.disconnect();
      }
    }
  });
  // Background workers start AFTER the HTTP port is bound (see entrypoint) so
  // Render's port probe and /health* endpoints respond on the first second —
  // a slow Redis/DB connect must never delay listen().
  const startBackgroundWorkers = async (): Promise<void> => {
    startAiSentinel();
    // Collusion sweep every 6 hours — it only reads aggregates, so a slow
    // cadence is sufficient and keeps Neon idle most of the time.
    collusionTimer = setInterval(() => {
      void detectRiderDriverCollusion().catch(() => undefined);
    }, 6 * 60 * 60_000);
    collusionTimer.unref?.();
    void detectRiderDriverCollusion().catch(() => undefined);
    const connections = await Promise.allSettled([
      redis.connect(),
      redisSubscriber.connect(),
    ]);
    for (const connection of connections) {
      if (connection.status === "rejected") {
        app.log.error(
          { errorName: connection.reason instanceof Error ? connection.reason.name : "UnknownError" },
          "A Redis connection could not be established; readiness checks will report unhealthy.",
        );
      }
    }
    const runDispatchScheduler = async () => {
      if (dispatchScheduleRunning || !idleScanFlags.merchantDispatch) return;
      dispatchScheduleRunning = true;
      try {
        const active = await dispatchDueMerchantOrders(app.log);
        // Park only on a successful scan that found zero scheduled orders; a
        // thrown scan leaves the flag armed so work is never silently skipped.
        idleScanFlags.merchantDispatch = active > 0;
      } catch (error) {
        app.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Scheduled merchant dispatch scan failed.",
        );
      } finally {
        dispatchScheduleRunning = false;
      }
    };
    void runDispatchScheduler();
    dispatchScheduleTimer = setInterval(() => {
      void runDispatchScheduler();
    }, 10_000);
    dispatchScheduleTimer.unref();

    let rideSearchTimeoutRunning = false;
    const runRideSearchTimeout = async () => {
      if (rideSearchTimeoutRunning || !idleScanFlags.rideSearchTimeout) return;
      rideSearchTimeoutRunning = true;
      try {
        const result = await expireUnacceptedRideRequests(app.log);
        idleScanFlags.rideSearchTimeout = result.active > 0;
        if (result.expired > 0) {
          app.log.info({ expired: result.expired }, "Expired unaccepted ride requests.");
        }
      } catch (error) {
        app.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Ride search timeout scan failed.",
        );
      } finally {
        rideSearchTimeoutRunning = false;
      }
    };
    void runRideSearchTimeout();
    rideSearchTimeoutTimer = setInterval(() => {
      void runRideSearchTimeout();
    }, 15_000);
    rideSearchTimeoutTimer.unref();

    const runDriverRecovery = async () => {
      if (driverRecoveryRunning || !idleScanFlags.driverRecovery) return;
      driverRecoveryRunning = true;
      try {
        const result = await recoverStalePickupDrivers(app.log);
        idleScanFlags.driverRecovery = result.active > 0;
      } catch (error) {
        app.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Stale pickup driver recovery scan failed.",
        );
      } finally {
        driverRecoveryRunning = false;
      }
    };
    void runDriverRecovery();
    driverRecoveryTimer = setInterval(() => {
      void runDriverRecovery();
    }, 10_000);
    driverRecoveryTimer.unref();

    const runSettlementAggregation = async () => {
      if (settlementAggregationRunning) return;
      settlementAggregationRunning = true;
      try {
        await aggregateDailySettlements(prisma);
        app.log.info("Daily settlement aggregation completed.");
      } catch (error) {
        app.log.error(
          {
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: error instanceof Error ? error.message : "Unknown aggregation error.",
          },
          "Daily settlement aggregation failed.",
        );
      } finally {
        settlementAggregationRunning = false;
      }
    };
    void runSettlementAggregation();
    settlementAggregationTimer = setInterval(() => {
      void runSettlementAggregation();
    }, 24 * 60 * 60 * 1_000);
    settlementAggregationTimer.unref();

    const runWeeklyDriverSettlements = async () => {
      if (weeklySettlementRunning) return;
      weeklySettlementRunning = true;
      try {
        const drivers = await generateWeeklyDriverSettlements();
        const merchants = await generateWeeklyMerchantSettlements();
        app.log.info(
          { drivers, merchants },
          "Weekly driver and merchant settlement statements generated.",
        );
      } catch (error) {
        app.log.error(
          {
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: error instanceof Error ? error.message : "Unknown settlement error.",
          },
          "Weekly driver settlement statement generation failed.",
        );
      } finally {
        weeklySettlementRunning = false;
      }
    };
    void runWeeklyDriverSettlements();
    weeklySettlementTimer = setInterval(() => {
      void runWeeklyDriverSettlements();
    }, 24 * 60 * 60 * 1_000);
    weeklySettlementTimer.unref();

    const runVonixCoinExpiry = async () => {
      if (coinExpiryRunning) return;
      coinExpiryRunning = true;
      try {
        const expiredCoins = await expireMaturedVonixCoinsForAllUsers();
        if (expiredCoins > 0) {
          app.log.info({ expiredCoins }, "Expired matured Vonix Coins.");
        }
      } catch (error) {
        app.log.error(
          {
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: error instanceof Error ? error.message : "Unknown coin expiry error.",
          },
          "Vonix Coin expiry worker failed.",
        );
      } finally {
        coinExpiryRunning = false;
      }
    };
    void runVonixCoinExpiry();
    coinExpiryTimer = setInterval(() => {
      void runVonixCoinExpiry();
    }, 60 * 60 * 1_000);
    coinExpiryTimer.unref();

    const runSupportExpiry = async () => {
      if (supportExpiryRunning) return;
      supportExpiryRunning = true;
      try {
        const expired = await expireStaleSupportTickets();
        if (expired > 0) app.log.info({ expired }, "Expired stale support sessions.");
      } catch (error) {
        app.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Support session expiry sweep failed.",
        );
      } finally {
        supportExpiryRunning = false;
      }
    };
    void runSupportExpiry();
    supportExpiryTimer = setInterval(() => {
      void runSupportExpiry();
    }, 60 * 60 * 1_000);
    supportExpiryTimer.unref();

    const runReserveDispatch = async () => {
      try {
        await reserveDispatchScheduler.tick();
      } catch (error) {
        app.log.error(
          {
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: error instanceof Error ? error.message : "Unknown reserve dispatch error.",
          },
          "Reserve dispatch tick failed.",
        );
      }
    };
    void runReserveDispatch();
    reserveDispatchScheduler.start();

    startMerchantAcceptanceSweeper();
  };
  (
    app as unknown as { startBackgroundWorkers: () => Promise<void> }
  ).startBackgroundWorkers = startBackgroundWorkers;
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Process-level safety nets: a stray rejected promise or thrown error from a
  // background provider (e.g. a geocoding fetch) must never take the API down
  // and trigger a Render restart/crash loop. Handlers log and keep running;
  // request-scoped failures are already mapped to HTTP errors by Fastify.
  process.on("unhandledRejection", (reason: unknown) => {
    const errorName = reason instanceof Error ? reason.name : "UnknownError";
    console.error(
      JSON.stringify({ level: "error", msg: "Unhandled promise rejection (kept process alive).", errorName }),
    );
  });
  process.on("uncaughtException", (error: Error) => {
    console.error(
      JSON.stringify({
        level: "error",
        msg: "Uncaught exception (kept process alive).",
        errorName: error?.name ?? "UnknownError",
        errorMessage: error?.message ?? "Unknown uncaught error.",
      }),
    );
  });
  const app = buildServer();
  try {
    // Bind the port FIRST so Render's "open ports" probe and /health*
    // endpoints are live immediately; background DB/Redis workers start
    // afterwards and can never block startup.
    await app.listen({ host: env.HOST, port: env.PORT });
    const starter = (
      app as unknown as { startBackgroundWorkers?: () => Promise<void> }
    ).startBackgroundWorkers;
    if (starter) {
      void starter().catch((error: unknown) => {
        app.log.error(
          {
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Background workers failed to start; API remains available.",
        );
      });
    }
  } catch (error) {
    app.log.error(
      {
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error ? error.message : "Unknown startup error.",
      },
      "Could not start Vonix API.",
    );
    await app.close();
    process.exitCode = 1;
  }
}
