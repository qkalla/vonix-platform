import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

const EDGE_HEADER = "x-vonix-edge-secret";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Cloudflare edge lock: when VONIX_EDGE_SECRET is configured, every request
 * hitting public /v1/* routes must carry the matching X-Vonix-Edge-Secret
 * header injected by the Cloudflare Worker/Transform Rule. Direct-to-origin
 * traffic without the header is rejected before reaching handlers.
 * Admin, health, and websocket upgrade paths are exempt (admin already sits
 * behind staff auth + IP allowlist).
 */
export const EDGE_SECRET_ENV = "VONIX_EDGE_SECRET";

let cachedSecret: string | null | undefined;

function edgeSecret(): string | null {
  if (cachedSecret === undefined) {
    cachedSecret = process.env[EDGE_SECRET_ENV]?.trim() || null;
  }
  return cachedSecret;
}

/** Test hook: clear the cached env read. */
export function resetEdgeSecretCache(): void {
  cachedSecret = undefined;
}

/**
 * Cloudflare edge lock: when VONIX_EDGE_SECRET is configured, every request
 * hitting public /v1/* routes must carry the matching X-Vonix-Edge-Secret
 * header injected by the Cloudflare Worker/Transform Rule. Direct-to-origin
 * traffic without the header is rejected before reaching handlers.
 * Admin, health, and websocket upgrade paths are exempt (admin already sits
 * behind staff auth + IP allowlist).
 *
 * Add at ROOT scope via app.addHook("onRequest", edgeSecretOnRequest) —
 * register() would encapsulate the hook to an empty route set.
 */
export async function edgeSecretOnRequest(
  request: { url: string; headers: Record<string, unknown>; headersDistinct?: never },
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
): Promise<unknown> {
  const secret = edgeSecret();
  if (!secret) return undefined;
  const url = request.url.split("?")[0] ?? "";
  if (!url.startsWith("/v1/")) return undefined;
  if (url.startsWith("/v1/admin")) return undefined;
  const headers = request.headers as Record<string, string | string[] | undefined>;
  if (headers.upgrade === "websocket") return undefined;
  const provided = headers[EDGE_HEADER];
  const value = Array.isArray(provided) ? provided[0] : provided;
  if (!value || !safeEqual(value, secret)) {
    return reply.code(403).send({ error: "EDGE_REQUIRED" });
  }
  return undefined;
}

export async function edgeSecretGuard(app: FastifyInstance): Promise<void> {
  app.addHook("onRequest", edgeSecretOnRequest as never);
}
