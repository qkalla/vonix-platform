import { createPublicKey, verify as cryptoVerify, type JsonWebKeyInput } from "node:crypto";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

export type SocialProvider = "apple" | "google";

export type SocialIdentity = {
  provider: SocialProvider;
  subject: string;
  email?: string;
  emailVerified: boolean;
  firstName?: string;
  lastName?: string;
};

type JwtHeader = { alg?: string; kid?: string };
type JwtPayload = Record<string, unknown>;

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";
const GOOGLE_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";
const JWKS_TTL_MS = 60 * 60 * 1000;

type JwksKey = JsonWebKeyInput & { kid?: string };

let appleKeysCache: { keys: JwksKey[]; fetchedAt: number } | null = null;

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as Record<string, unknown>;
}

function invalidToken(): ApiError {
  return new ApiError(401, "INVALID_SOCIAL_TOKEN", "The sign-in credential could not be verified.");
}

function allowedAudiences(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

function assertTiming(payload: JwtPayload): void {
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  if (exp * 1000 <= Date.now() - 30_000) throw invalidToken();
}

async function applePublicKeys(): Promise<JwksKey[]> {
  if (appleKeysCache && Date.now() - appleKeysCache.fetchedAt < JWKS_TTL_MS) {
    return appleKeysCache.keys;
  }
  const response = await fetch(APPLE_JWKS_URL, {
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw invalidToken();
  const body = (await response.json()) as { keys?: JwksKey[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  if (keys.length === 0) throw invalidToken();
  appleKeysCache = { keys, fetchedAt: Date.now() };
  return keys;
}

async function verifyAppleIdentityToken(idToken: string): Promise<JwtPayload> {
  const parts = idToken.split(".");
  const encodedHeader = parts[0];
  const encodedPayload = parts[1];
  const encodedSignature = parts[2];
  if (parts.length !== 3 || !encodedHeader || !encodedPayload || !encodedSignature) {
    throw invalidToken();
  }
  const header = decodeSegment(encodedHeader) as JwtHeader;
  const payload = decodeSegment(encodedPayload) as JwtPayload;
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw invalidToken();
  if (payload.iss !== APPLE_ISSUER) throw invalidToken();
  const audiences = allowedAudiences(env.APPLE_AUDIENCES);
  const aud = payload.aud;
  const audOk =
    typeof aud === "string" ? audiences.has(aud) : Array.isArray(aud) && aud.some((a) => audiences.has(String(a)));
  if (!audOk) throw invalidToken();
  assertTiming(payload);
  if (typeof payload.sub !== "string" || payload.sub.length === 0) throw invalidToken();

  const jwk = (await applePublicKeys()).find((key) => key.kid === header.kid);
  if (!jwk) throw invalidToken();
  const key = createPublicKey({ key: jwk as never, format: "jwk" });
  const signed = Buffer.from(`${encodedHeader}.${encodedPayload}`, "utf8");
  const signature = Buffer.from(encodedSignature, "base64url");
  const ok = cryptoVerify("RSA-SHA256", signed, key, signature);
  if (!ok) throw invalidToken();
  return payload;
}

async function verifyGoogleIdentityToken(idToken: string): Promise<JwtPayload> {
  const allowed = allowedAudiences(env.GOOGLE_CLIENT_IDS);
  if (allowed.size === 0) {
    throw new ApiError(503, "SOCIAL_AUTH_NOT_CONFIGURED", "Google sign-in is not configured yet.");
  }
  const response = await fetch(
    `${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`,
    { signal: AbortSignal.timeout(8_000) },
  );
  if (!response.ok) throw invalidToken();
  const payload = (await response.json()) as JwtPayload;
  if (typeof payload.aud !== "string" || !allowed.has(payload.aud)) throw invalidToken();
  if (typeof payload.iss !== "string" || !GOOGLE_ISSUERS.has(payload.iss)) throw invalidToken();
  assertTiming(payload);
  if (typeof payload.sub !== "string" || payload.sub.length === 0) throw invalidToken();
  return payload;
}

function cleanNamePart(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 80 ? trimmed : undefined;
}

function emailVerifiedFlag(value: unknown): boolean {
  return value === true || value === "true";
}

export async function verifySocialIdentity(
  provider: SocialProvider,
  idToken: string,
): Promise<SocialIdentity> {
  if (provider === "apple") {
    const payload = await verifyAppleIdentityToken(idToken);
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : undefined;
    return {
      provider,
      subject: payload.sub as string,
      ...(email && email.includes("@") ? { email } : {}),
      // Apple only shares the email on the first authorization; when present it
      // is always a verified address (real or privaterelay).
      emailVerified: Boolean(email),
    };
  }
  const payload = await verifyGoogleIdentityToken(idToken);
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : undefined;
  const firstName = cleanNamePart(payload.given_name);
  const lastName = cleanNamePart(payload.family_name);
  return {
    provider,
    subject: payload.sub as string,
    ...(email && email.includes("@") ? { email } : {}),
    emailVerified: emailVerifiedFlag(payload.email_verified),
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
  };
}
