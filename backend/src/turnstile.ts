import type { FastifyRequest } from "fastify";
import { env } from "./config.js";
import {
  isMobileClientRequest,
  verifyDeviceAttestation,
} from "./deviceAttestation.js";
import { ApiError } from "./errors.js";
import { recordSecurityStrike } from "./requestSecurity.js";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const TURNSTILE_PATH =
  /^\/(?:api\/)?v1\/(?:auth\/(?:login|partner\/login|otp\/|whatsapp\/)|partner\/auth\/login)/;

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

export async function verifyTurnstile(request: FastifyRequest): Promise<void> {
  if (!turnstileConfigured()) return;
  if (!env.CLOUDFLARE_TURNSTILE_REQUIRED) return;
  if (devLoopbackBypass(request)) return;

  if (isMobileClientRequest(request)) {
    if (await verifyDeviceAttestation(request)) return;
    await recordSecurityStrike(request.ip);
    throw new ApiError(
      403,
      "BOT_CHALLENGE_FAILED",
      "Bot verification failed.",
    );
  }

  const token = extractToken(request);
  if (!token) {
    throw new ApiError(403, "BOT_CHALLENGE_FAILED", "Bot verification failed.");
  }

  const params = new URLSearchParams({
    secret: env.CLOUDFLARE_TURNSTILE_SECRET_KEY,
    response: token,
    remoteip: request.ip,
  });

  let result: { success?: boolean; "error-codes"?: string[] };
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(5_000),
    });
    result = (await res.json()) as typeof result;
  } catch {
    throw new ApiError(503, "BOT_CHALLENGE_UNAVAILABLE", "Bot verification is temporarily unavailable.");
  }

  if (!result.success) {
    request.log.warn(
      { codes: result["error-codes"] ?? [] },
      "Turnstile verification rejected a request.",
    );
    throw new ApiError(403, "BOT_CHALLENGE_FAILED", "Bot verification failed.");
  }
}
