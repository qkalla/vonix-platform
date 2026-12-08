import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { isDispatchAdminPath } from "./dispatchAdminPath.js";

const EDGE_HEADER = "x-vonix-edge-secret";
const ADMIN_EDGE_HEADERS = [
  "x-vonix-admin-secret",
  "x-vonix-admin-edge-secret",
];

/** Admin API is mounted under both versioned prefixes (see server.ts). */
const ADMIN_PATH_PREFIXES = ["/v1/admin", "/api/v1/admin"];
/** Public API surface — /api/* compat aliases must not bypass the edge lock. */
const PUBLIC_API_PREFIXES = ["/v1/", "/api/v1/", "/api/"];

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const provided = headers[name];
  return Array.isArray(provided) ? provided[0] : provided;
}

/**
 * Cloudflare edge lock: when VONIX_EDGE_SECRET is configured, every request
 * hitting the public API (/v1/*, /api/v1/*, /api/* compat aliases) must carry
 * the matching X-Vonix-Edge-Secret header injected by the Cloudflare
 * Worker/Transform Rule. Direct-to-origin traffic without the header is
 * rejected with a plain 404 (never 403) so probes cannot distinguish
 * protected routes from missing ones.
 *
 * Admin APIs and administrative dispatch aliases are guarded separately by
 * VONIX_ADMIN_EDGE_SECRET (injected only on the ops hostname) via
 * X-Vonix-Admin-Secret; missing or invalid credentials also return 404.
 * When the admin secret is not configured, those routes fall back to staff
 * auth + IP allowlist enforcement.
 *
 * Add at ROOT scope via app.addHook("onRequest", edgeSecretOnRequest) —
 * register() would encapsulate the hook to an empty route set.
 */
export const EDGE_SECRET_ENV = "VONIX_EDGE_SECRET";
export const ADMIN_EDGE_SECRET_ENV = "VONIX_ADMIN_EDGE_SECRET";

let cachedSecret: string | null | undefined;
let cachedAdminSecret: string | null | undefined;

function edgeSecret(): string | null {
  if (cachedSecret === undefined) {
    cachedSecret = process.env[EDGE_SECRET_ENV]?.trim() || null;
  }
  return cachedSecret;
}

function adminEdgeSecret(): string | null {
  if (cachedAdminSecret === undefined) {
    cachedAdminSecret = process.env[ADMIN_EDGE_SECRET_ENV]?.trim() || null;
  }
  return cachedAdminSecret;
}

/** Test hook: clear the cached env reads. */
export function resetEdgeSecretCache(): void {
  cachedSecret = undefined;
  cachedAdminSecret = undefined;
}

const NOT_FOUND = { error: "Not Found" };

export function isAdminEdgePath(url: string): boolean {
  return (
    ADMIN_PATH_PREFIXES.some(
      (prefix) => url === prefix || url.startsWith(`${prefix}/`),
    ) || isDispatchAdminPath(url)
  );
}

export async function edgeSecretOnRequest(
  request: { url: string; headers: Record<string, unknown>; headersDistinct?: never },
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
): Promise<unknown> {
  const url = request.url.split("?")[0] ?? "";
  if (!url) return undefined;
  const headers = request.headers as Record<string, string | string[] | undefined>;

  if (isAdminEdgePath(url)) {
    const adminSecret = adminEdgeSecret();
    if (!adminSecret) return undefined;
    const value = ADMIN_EDGE_HEADERS.map((name) =>
      headerValue(headers, name),
    ).find((candidate) => candidate !== undefined);
    if (!value || !safeEqual(value, adminSecret)) {
      return reply.code(404).send(NOT_FOUND);
    }
    return undefined;
  }

  if (!PUBLIC_API_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    return undefined;
  }
  if (headers.upgrade === "websocket") return undefined;
  const secret = edgeSecret();
  const adminSecret = adminEdgeSecret();
  if (!secret && !adminSecret) return undefined;
  // Public API paths accept EITHER edge credential: the public
  // X-Vonix-Edge-Secret, or the admin secret injected only on the ops
  // hostname — ops-host traffic legitimately calls shared endpoints like
  // /v1/auth/login that are not under /v1/admin/*.
  const edgeValue = headerValue(headers, EDGE_HEADER);
  const edgeOk =
    secret !== null && edgeValue !== undefined && safeEqual(edgeValue, secret);
  const adminValue = ADMIN_EDGE_HEADERS.map((name) =>
    headerValue(headers, name),
  ).find((candidate) => candidate !== undefined);
  const adminOk =
    adminSecret !== null &&
    adminValue !== undefined &&
    safeEqual(adminValue, adminSecret);
  if (!edgeOk && !adminOk) {
    return reply.code(404).send(NOT_FOUND);
  }
  return undefined;
}

export async function edgeSecretGuard(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", edgeSecretOnRequest as never);
}
