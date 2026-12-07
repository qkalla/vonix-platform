import type { FastifyRequest } from "fastify";
import { env } from "./config.js";
import {
  isMobileClientRequest,
  verifyDeviceAttestation,
} from "./deviceAttestation.js";
import { ApiError } from "./errors.js";
import { recordSecurityStrike } from "./requestSecurity.js";
import { prisma } from "./db.js";
import { noteAuthFailure, sentinelClientIp } from "./security/aiSentinel.js";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Sensitive POST endpoints that require a valid Turnstile token on web
 * clients. Native mobile clients satisfy the same gate via device
 * attestation (X-Vonix-Mobile-Client + X-Vonix-Attestation) instead, so app
 * users are never locked out. Order creation is included: web/storefront
 * checkouts must prove humanity; native orders carry attestation.
 */
const TURNSTILE_PATH =
  /^\/(?:api\/)?v1\/(?:auth\/(?:login|partner\/login)$|auth\/otp\/[^?]*$|partner\/auth\/login$|(?:orders|requests|food\/orders)\/?)$/;

export function turnstileConfigured(): boolean {
  return Boolean(env.CLOUDFLARE_TURNSTILE_SECRET_KEY);
}

export function isTurnstilePath(method: string, url: string): boolean {
  return method === "POST" && TURNSTILE_PATH.test(url.split("?")[0] ?? "");
}

function extractToken(request: FastifyRequest): string | null {
  const header = request.headers["cf-turnstile-response"];
  if (typeof header === "string" && header.length > 0) return header;
  const body = request.body as Record<string, unknown> | undefined;
  const field = body?.cfTurnstileResponse ?? body?.turnstileToken;
  return typeof field === "string" && field.length > 0 ? field : null;
}

function isLoopbackIp(ip: string): boolean {
  const normalized = ip.replace(/^::ffff:/i, "");
  if (normalized === "::1" || normalized === "localhost") return true;
  const parts = normalized.split(".");
  if (parts.length !== 4) return false;
  const [a, b] = parts.map((p) => Number(p));
  if (!Number.isInteger(a) || !Number.isInteger(b)) return false;
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b !== undefined && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/** Development-only escape hatch: loopback/LAN clients skip the widget. */
function devLoopbackBypass(request: FastifyRequest): boolean {
  return env.NODE_ENV !== "production" && isLoopbackIp(request.ip);
}

async function auditTurnstileReject(
  request: FastifyRequest,
  reason: string,
): Promise<void> {
  noteAuthFailure(request);
  if (env.NODE_ENV === "test") return; // unit tests have no database
  try {
    await Promise.race([
      prisma.auditLog.create({
        data: {
          actorId: null,
          actorEmail: "turnstile",
          action: "security.turnstile_reject",
          entityType: "Request",
          entityId: request.url.split("?")[0] ?? request.url,
          metadata: { reason, path: request.url.split("?")[0] },
          ip: sentinelClientIp(request),
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("audit timeout")), 2_000)),
    ]);
  } catch {
    // Audit must never break the rejection path.
  }
}

/**
 * Raw Cloudflare siteverify call shared by the Turnstile gate and the
 * /v1/security/challenge/verify self-unlock endpoint. Returns the parsed
 * siteverify payload; throws only on transport failure.
 */
export async function siteverifyTurnstile(
  token: string,
  remoteIp: string,
): Promise<{ success?: boolean; "error-codes"?: string[] }> {
  const params = new URLSearchParams({
    secret: env.CLOUDFLARE_TURNSTILE_SECRET_KEY,
    response: token,
    remoteip: remoteIp,
  });
  const res = await fetch(TURNSTILE_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
    signal: AbortSignal.timeout(5_000),
  });
  return (await res.json()) as { success?: boolean; "error-codes"?: string[] };
}

export async function verifyTurnstile(request: FastifyRequest): Promise<void> {
  if (!turnstileConfigured()) return;
  if (!env.CLOUDFLARE_TURNSTILE_REQUIRED) return;
  if (devLoopbackBypass(request)) return;

  if (isMobileClientRequest(request)) {
    if (await verifyDeviceAttestation(request)) return;
    await recordSecurityStrike(request.ip);
    void auditTurnstileReject(request, "mobile_attestation_failed");
    throw new ApiError(
      403,
      "BOT_CHALLENGE_FAILED",
      "Bot verification failed.",
    );
  }

  const token = extractToken(request);
  if (!token) {
    void auditTurnstileReject(request, "missing_token");
    throw new ApiError(400, "TURNSTILE_REQUIRED", "Bot verification token is required.");
  }

  const cfIp = request.headers["cf-connecting-ip"];
  const remoteIp =
    (typeof cfIp === "string" ? cfIp : Array.isArray(cfIp) ? cfIp[0] : undefined) ??
    request.ip;
  let result: { success?: boolean; "error-codes"?: string[] };
  try {
    result = await siteverifyTurnstile(token, remoteIp);
  } catch {
    throw new ApiError(503, "BOT_CHALLENGE_UNAVAILABLE", "Bot verification is temporarily unavailable.");
  }

  if (!result.success) {
    request.log.warn(
      { codes: result["error-codes"] ?? [] },
      "Turnstile verification rejected a request.",
    );
    void auditTurnstileReject(request, `siteverify:${(result["error-codes"] ?? []).join(",")}`);
    throw new ApiError(403, "BOT_CHALLENGE_FAILED", "Bot verification failed.");
  }
}
