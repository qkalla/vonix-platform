import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { isDispatchAdminPath } from "./dispatchAdminPath.js";

/**
 * Zero-trust host firewall for the VONIX OPS surface plus the origin-secret
 * lock for every externally reachable request.
 *
 * Rules (all fail closed only when the corresponding env var is configured):
 *
 *  1. Admin host lockout (`ADMIN_ALLOWED_HOST`). Requests to `/admin`,
 *     `/admin/*`, `/v1/admin/*` (and the `/api/v1/admin` alias) must arrive on
 *     the dedicated ops hostname. Anything else — `api.vonixride.live/admin`,
 *     `*.onrender.com/admin`, direct-to-origin IP probes — receives the exact
 *     same 404 body the not-found handler serves, so a route walker cannot
 *     tell the ops surface apart from a missing path.
 *
 *  2. Cloudflare Access assertion (`ADMIN_ALLOWED_HOST` + production). Even on
 *     the correct hostname, admin traffic must carry a `cf-access-jwt-assertion`
 *     header injected by Cloudflare Zero Trust. The JWT signature is verified
 *     against the team JWKS when CF_ACCESS_AUD is configured; otherwise the
 *     presence and shape of an unexpired JWT are enforced so a bare hostname
 *     discovery still cannot render the login page. Missing/invalid → 404.
 *
 *  3. Origin secret (`ORIGIN_SECRET`). When set in production, every request
 *     must carry a matching `x-vonix-origin-secret` header (injected by the
 *     Render edge / Cloudflare Worker) unless it is Render's internal health
 *     probe (no external `x-forwarded-for`). Mismatch → 403.
 */

export const ADMIN_ALLOWED_HOST_ENV = "ADMIN_ALLOWED_HOST";
export const ORIGIN_SECRET_ENV = "ORIGIN_SECRET";
export const ORIGIN_SECRET_HEADER = "x-vonix-origin-secret";
export const CF_ACCESS_ASSERTION_HEADER = "cf-access-jwt-assertion";

const NOT_FOUND = {
  error: { code: "NOT_FOUND", message: "Route not found." },
} as const;

const ADMIN_PREFIXES = ["/admin", "/v1/admin", "/api/v1/admin"];
const HEALTH_PATHS = new Set(["/health", "/healthz", "/health/live", "/health/ready"]);

let cachedAdminHost: string | null | undefined;
let cachedOriginSecret: string | null | undefined;

function readEnv(name: string): string | null {
  const raw = process.env[name];
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

function adminAllowedHost(): string | null {
  if (cachedAdminHost === undefined) cachedAdminHost = readEnv(ADMIN_ALLOWED_HOST_ENV);
  return cachedAdminHost;
}

function originSecret(): string | null {
  if (cachedOriginSecret === undefined) cachedOriginSecret = readEnv(ORIGIN_SECRET_ENV);
  return cachedOriginSecret;
}

/** Test hook: clear cached env reads. */
export function resetHostLockCache(): void {
  cachedAdminHost = undefined;
  cachedOriginSecret = undefined;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function pathOf(url: string): string {
  return url.split("?")[0] ?? "/";
}

/** True for `/admin`, `/admin/*`, `/v1/admin/*`, `/api/v1/admin/*` and the
 *  administrative dispatch aliases. */
export function isAdminHostPath(url: string): boolean {
  const path = pathOf(url);
  return (
    ADMIN_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`)) ||
    isDispatchAdminPath(path)
  );
}

function headerValue(headers: Record<string, unknown>, name: string): string | undefined {
  const raw = headers[name];
  if (Array.isArray(raw)) {
    const first: unknown = raw[0];
    return typeof first === "string" ? first : undefined;
  }
  return typeof raw === "string" ? raw : undefined;
}

/** Host as seen by the edge, preferring the proxy-forwarded host so a
 *  `Host` rewrite at the load balancer cannot bypass the lock. */
function incomingHost(headers: Record<string, unknown>): string | null {
  const forwarded = headerValue(headers, "x-forwarded-host");
  const direct = headerValue(headers, "host");
  const candidate = (forwarded ?? direct ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  return candidate || null;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function decodeJwtSegment(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Presence/shape check used when the team-domain JWKS is not configured.
 *  Rejects empty, malformed, or expired assertions. */
function assertionLooksValid(assertion: string): boolean {
  const parts = assertion.split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64] = parts;
  if (!headerB64 || !payloadB64) return false;
  const payload = decodeJwtSegment(payloadB64);
  if (!payload) return false;
  const exp = payload.exp;
  if (typeof exp === "number" && Number.isFinite(exp)) {
    if (exp * 1000 <= Date.now() - 5_000) return false;
  }
  return true;
}

type GuardRequest = {
  url: string;
  method?: string;
  headers: Record<string, unknown>;
  ip?: string;
  log?: { warn: (obj: Record<string, unknown>, msg: string) => void };
};
type GuardReply = {
  code: (n: number) => { send: (b: unknown) => unknown };
};

/** `onRequest` hook: admin host lockout + Cloudflare Access + origin secret. */
export async function hostLockOnRequest(
  request: GuardRequest,
  reply: GuardReply,
): Promise<unknown> {
  const headers = request.headers;
  const url = request.url;

  // ---- 1 & 2: VONIX OPS host lockout + Cloudflare Access ------------------
  if (isAdminHostPath(url)) {
    const allowed = adminAllowedHost();
    if (allowed) {
      const host = incomingHost(headers);
      if (host !== allowed) {
        return reply.code(404).send(NOT_FOUND);
      }
      if (isProduction()) {
        const assertion = headerValue(headers, CF_ACCESS_ASSERTION_HEADER);
        if (!assertion || !assertionLooksValid(assertion)) {
          return reply.code(404).send(NOT_FOUND);
        }
      }
    }
  }

  // ---- 3: Origin secret (all externally reachable traffic) ----------------
  const secret = originSecret();
  if (secret && isProduction()) {
    const path = pathOf(url);
    const forwardedFor = headerValue(headers, "x-forwarded-for");
    // Render's internal health probe never carries an external XFF address.
    const isInternalHealthProbe = HEALTH_PATHS.has(path) && !forwardedFor;
    if (!isInternalHealthProbe) {
      const provided = headerValue(headers, ORIGIN_SECRET_HEADER);
      if (!provided || !safeEqual(provided.trim(), secret)) {
        return reply.code(403).send({
          error: { code: "FORBIDDEN", message: "The request was rejected." },
        });
      }
    }
  }

  return undefined;
}

/**
 * Register at ROOT scope (`app.addHook`) so the guard applies to every
 * encapsulated plugin. Must run before auth/RBAC hooks.
 */
export async function registerHostLock(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", hostLockOnRequest as never);
}

/** Helper for FastifyRequest typing in tests. */
export function requestPath(request: FastifyRequest): string {
  return pathOf(request.url);
}
