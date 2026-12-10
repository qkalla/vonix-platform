import argon2 from "argon2";
import { randomInt, randomBytes, createHash } from "node:crypto";
import { env } from "./config.js";
import { ApiError } from "./errors.js";
import { redis } from "./redis.js";
import { createSmsProvider } from "./smsProvider.js";
export { SmsDeliveryError } from "./smsErrors.js";

const argonOptions: argon2.Options & { type: typeof argon2.argon2id } = {
  type: argon2.argon2id,
  memoryCost: env.OTP_HASH_MEMORY_KIB,
  timeCost: env.OTP_HASH_TIME_COST,
  parallelism: env.OTP_HASH_PARALLELISM,
};

export const hashSecret = (value: string) => argon2.hash(value, argonOptions);
export const verifySecret = (hash: string, value: string) =>
  argon2.verify(hash, value);

export type SafeSmsProviderError = {
  code?: string;
  title?: string;
  detail?: string;
};

function redactProviderText(value: string): string {
  return value
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\bKEY[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]")
    .replace(/\bxkeysib-[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED]")
    .replace(/[A-Fa-f0-9]{32}-[A-Fa-f0-9-]{36}/g, "[REDACTED]")
    .replace(/\bApp\s+\S+/gi, "App [REDACTED]")
    .replace(/\+[1-9]\d{7,14}/g, "[PHONE REDACTED]")
    .replace(/\b\d{6}\b/g, "[CODE REDACTED]")
    .slice(0, 500);
}

function getProviderErrors(payload: unknown): SafeSmsProviderError[] {
  if (typeof payload !== "object" || payload === null) return [];
  const response = payload as Record<string, unknown>;
  const requestError =
    typeof response.requestError === "object" && response.requestError !== null
      ? response.requestError as Record<string, unknown>
      : undefined;
  const serviceException =
    typeof requestError?.serviceException === "object" &&
    requestError.serviceException !== null
      ? requestError.serviceException as Record<string, unknown>
      : undefined;
  const providerErrors = Array.isArray(response.errors)
    ? response.errors
    : serviceException
      ? [serviceException]
      : [response];
  return providerErrors
    .filter((error): error is Record<string, unknown> =>
      typeof error === "object" && error !== null,
    )
    .map((error) => ({
      ...(typeof error.code === "string" &&
      /^[A-Za-z0-9_-]{1,64}$/.test(error.code)
        ? { code: error.code }
        : {}),
      ...(typeof error.messageId === "string" &&
      /^[A-Za-z0-9_-]{1,64}$/.test(error.messageId)
        ? { code: error.messageId }
        : {}),
      ...(typeof error.title === "string"
        ? { title: redactProviderText(error.title) }
        : {}),
      ...(typeof error.detail === "string"
        ? { detail: redactProviderText(error.detail) }
        : {}),
      ...(typeof error.message === "string"
        ? { detail: redactProviderText(error.message) }
        : {}),
      ...(typeof error.text === "string"
        ? { detail: redactProviderText(error.text) }
        : {}),
    }))
    .slice(0, 5);
}

export function normalizeIdentifier(value: string): string {
  const trimmed = value.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();

  const digits = trimmed.replace(/\s+/g, "").replace(/[^\d+]/g, "");
  if (!digits) return "";

  const leadingPlus = digits.startsWith("+") ? "+" : "";
  const body = digits.replace(/^\+/, "").replace(/\+/g, "");
  return `${leadingPlus}${body}`;
}

export function hashOpaque(value: string): string {
  return createHash("sha512").update(value).digest("hex");
}

export function createOtp(): string {
  if (isDevelopmentOtpBypass()) return DEVELOPMENT_OTP_CODE;
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export const DEVELOPMENT_OTP_CODE = "123456";

export function isDevelopmentOtpBypass(): boolean {
  return env.NODE_ENV === "development" && env.DEV_OTP_BYPASS;
}

export function isSandboxOtpIdentity(
  destination: string,
  allowlist = env.OTP_SANDBOX_ALLOWLIST,
): boolean {
  const normalizedDestination = normalizeIdentifier(destination);
  if (!normalizedDestination) return false;
  return allowlist
    .split(",")
    .map((identity) => normalizeIdentifier(identity))
    .filter(Boolean)
    .includes(normalizedDestination);
}

export function isSandboxOtpMode(): boolean {
  return env.NODE_ENV === "development" &&
    (!env.USE_REAL_OTP || isDevelopmentOtpBypass());
}

export function isDevelopmentPhoneOtpSandbox(destination: string): boolean {
  return isDevelopmentOtpBypass() ||
    (env.NODE_ENV === "development" && isSandboxOtpIdentity(destination));
}

export async function sendInfobipSms(
  destination: string,
  code: string,
): Promise<void> {
  await createSmsProvider().sendOtp(destination, code);
}

export function createRefreshSecret(): string {
  return randomBytes(32).toString("base64url");
}

export async function assertNotLocked(userId: string): Promise<void> {
  const ttl = await redis.ttl(`auth:lock:${userId}`);
  if (ttl > 0) {
    throw new ApiError(423, "ACCOUNT_LOCKED", "Account is temporarily locked.");
  }
}

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const FAILED_LOGIN_WINDOW_SECONDS = 60 * 60;

/**
 * Lockout policy: max 5 failed attempts per hour, per account. The failed
 * counter and the lock share the same one-hour window so a locked account
 * cannot be unlocked by waiting out a shorter counter TTL.
 */
export async function recordFailedAttempt(userId: string): Promise<void> {
  const key = `auth:failures:${userId}`;
  const attempts = await redis.incr(key);
  if (attempts === 1) await redis.expire(key, FAILED_LOGIN_WINDOW_SECONDS);
  if (attempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
    await redis.set(
      `auth:lock:${userId}`,
      "1",
      "EX",
      FAILED_LOGIN_WINDOW_SECONDS,
    );
    await redis.del(key);
  }
}

export async function clearFailedAttempts(userId: string): Promise<void> {
  await redis.del(`auth:failures:${userId}`, `auth:lock:${userId}`);
}

/**
 * IP-scoped gate for privileged (staff/admin) logins: at most 5 failed
 * attempts per source address per hour. Prevents credential stuffing across
 * many distinct identifiers from one origin.
 */
export async function assertStaffLoginAllowed(ip: string): Promise<void> {
  const key = `auth:staff:failed:ip:${ip}`;
  const failed = Number((await redis.get(key)) ?? 0);
  if (failed >= MAX_FAILED_LOGIN_ATTEMPTS) {
    throw new ApiError(
      429,
      "LOGIN_RATE_LIMITED",
      "Too many failed sign-in attempts. Try again in an hour.",
    );
  }
}

export async function recordStaffLoginFailure(ip: string): Promise<void> {
  const key = `auth:staff:failed:ip:${ip}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, FAILED_LOGIN_WINDOW_SECONDS);
}

export async function clearStaffLoginFailures(ip: string): Promise<void> {
  await redis.del(`auth:staff:failed:ip:${ip}`);
}

export async function consumeOtpRequestLimit(
  ip: string,
  identifier: string,
): Promise<void> {
  // Mobile carriers put many users behind one NAT IP, so the per-IP bucket
  // must be generous; the per-identifier bucket stays strict (3/15min).
  const keys = [
    `otp:limit:ip:${hashOpaque(ip)}`,
    `otp:limit:identifier:${hashOpaque(identifier)}`,
  ];
  const lua = `
    for i, key in ipairs(KEYS) do
      local count = redis.call('INCR', key)
      if count == 1 then redis.call('EXPIRE', key, ARGV[1]) end
      local limit = (i == 1) and tonumber(ARGV[2]) or tonumber(ARGV[3])
      if count > limit then return 0 end
    end
    return 1
  `;
  const accepted = await redis.eval(lua, keys.length, ...keys, 900, 30, 3);
  if (accepted !== 1) {
    throw new ApiError(429, "OTP_RATE_LIMITED", "Try again later.");
  }
}

export async function deliverOtp(
  destination: string,
  channel: "email" | "phone",
  code: string,
): Promise<string | undefined> {
  if (isDevelopmentOtpBypass()) return DEVELOPMENT_OTP_CODE;
  if (
    env.NODE_ENV === "test" ||
    isSandboxOtpMode()
  ) {
    if (
      isSandboxOtpMode() &&
      !isSandboxOtpIdentity(destination)
    ) {
      throw new ApiError(
        403,
        "OTP_SANDBOX_IDENTITY_NOT_ALLOWED",
        "Sandbox verification is available only for designated test identities.",
      );
    }
    return code;
  }
  if (channel === "phone") {
    // Phone verification runs through Firebase Phone Auth on the client
    // ($0 Spark tier); the backend only verifies the resulting ID token.
    // No paid SMS provider is called here.
    throw new ApiError(
      503,
      "OTP_DELIVERY_UNAVAILABLE",
      "Phone verification must use Firebase phone sign-in.",
    );
  }

  const deliveryUrl = env.OTP_DELIVERY_URL;
  const deliveryToken = env.OTP_DELIVERY_TOKEN;

  // Prefer native Brevo when configured; the legacy OTP_DELIVERY_*
  // webhook is only a fallback for deployments without a Brevo key.
  if (!env.BREVO_API_KEY && deliveryUrl && deliveryToken) {
    let legacyResponse: Response;
    try {
      legacyResponse = await fetch(deliveryUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${deliveryToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ destination, channel, code }),
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
    }
    if (!legacyResponse.ok) {
      throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
    }
    return undefined;
  }

  // Native Brevo transactional email ($0 tier) — used when no legacy
  // OTP_DELIVERY_* webhook is configured.
  if (!env.BREVO_API_KEY) {
    console.error(
      "Brevo OTP delivery skipped: BREVO_API_KEY is not configured.",
    );
    throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
  }
  let response: Response;
  try {
    response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: {
          name: env.BREVO_SENDER_NAME,
          email: env.BREVO_SENDER_EMAIL,
        },
        to: [{ email: destination }],
        subject: "Your Vonix verification code",
        htmlContent:
          `<p>Your Vonix verification code is: <strong>${code}</strong></p>` +
          "<p>This code expires in 5 minutes.</p>",
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (cause) {
    console.error("Brevo OTP delivery request failed.", cause);
    throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(
      `Brevo OTP delivery failed: HTTP ${response.status} ${detail.slice(0, 500)}`,
    );
    throw new ApiError(503, "OTP_DELIVERY_UNAVAILABLE", "Could not deliver verification code.");
  }
  return undefined;
}
