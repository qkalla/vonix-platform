import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  randomBytes,
  sign as cryptoSign,
} from "node:crypto";
import { env } from "./config.js";
import { prisma } from "./db.js";

const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";
const APPLE_AUDIENCE = "https://appleid.apple.com";
const CLIENT_SECRET_TTL_SECONDS = 150 * 24 * 60 * 60; // Apple allows up to ~6 months.

export function isAppleRevocationConfigured(): boolean {
  return Boolean(
    env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY,
  );
}

function appleClientId(): string {
  const configured = env.APPLE_CLIENT_ID?.trim();
  if (configured) return configured;
  return env.APPLE_AUDIENCES.split(",").map((v) => v.trim()).filter(Boolean)[0] ?? "";
}

function storageKey(): Buffer {
  return createHash("sha256")
    .update(env.APPLE_TOKEN_STORAGE_SECRET ?? env.JWT_ACCESS_SECRET)
    .update(":vonix-apple-token:v1")
    .digest();
}

export function encryptStoredSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
}

export function decryptStoredSecret(envelope: string): string {
  const [version, iv, tag, ciphertext, extra] = envelope.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext || extra !== undefined) {
    throw new Error("Stored Apple credential is malformed.");
  }
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

let cachedClientSecret: { value: string; expiresAt: number } | null = null;

function appleClientSecret(): string {
  const now = Math.floor(Date.now() / 1000);
  if (cachedClientSecret && cachedClientSecret.expiresAt - now > 60) {
    return cachedClientSecret.value;
  }
  const clientId = appleClientId();
  const header = Buffer.from(
    JSON.stringify({ alg: "ES256", kid: env.APPLE_KEY_ID }),
    "utf8",
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: env.APPLE_TEAM_ID,
      iat: now,
      exp: now + CLIENT_SECRET_TTL_SECONDS,
      aud: APPLE_AUDIENCE,
      sub: clientId,
    }),
    "utf8",
  ).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = cryptoSign(
    "sha256",
    Buffer.from(signingInput, "utf8"),
    {
      key: createPrivateKey(env.APPLE_PRIVATE_KEY!.replace(/\\n/g, "\n")),
      dsaEncoding: "ieee-p1363",
    },
  ).toString("base64url");
  const value = `${signingInput}.${signature}`;
  cachedClientSecret = { value, expiresAt: now + CLIENT_SECRET_TTL_SECONDS };
  return value;
}

async function appleTokenRequest(
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({
    client_id: appleClientId(),
    client_secret: appleClientSecret(),
    ...params,
  });
  const response = await fetch(
    params.grant_type === "authorization_code" ? APPLE_TOKEN_URL : APPLE_REVOKE_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    },
  );
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, ...json };
}

/**
 * Exchanges a fresh Sign in with Apple authorization code for tokens and
 * stores the refresh token (encrypted) so the account can later be revoked
 * from Apple's side on deactivation. Best-effort: failures are swallowed so
 * sign-in is never blocked.
 */
export async function storeAppleRefreshToken(
  userId: string,
  authorizationCode: string,
): Promise<void> {
  if (!isAppleRevocationConfigured()) return;
  try {
    const result = await appleTokenRequest({
      grant_type: "authorization_code",
      code: authorizationCode,
    });
    const refreshToken =
      typeof result.refresh_token === "string" ? result.refresh_token : "";
    if (!refreshToken || result.error) return;
    await prisma.user.update({
      where: { id: userId },
      data: { appleRefreshToken: encryptStoredSecret(refreshToken) },
    });
  } catch {
    // Apple exchange is optional; never fail sign-in over it.
  }
}

/**
 * Revokes the stored Apple refresh token and clears it. Called during account
 * deactivation. Errors are logged by the caller; never throws.
 */
export async function revokeAppleSignIn(userId: string): Promise<void> {
  if (!isAppleRevocationConfigured()) return;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { appleRefreshToken: true },
  });
  const stored = user?.appleRefreshToken;
  await prisma.user.updateMany({
    where: { id: userId },
    data: { appleRefreshToken: null },
  });
  if (!stored) return;
  let refreshToken: string;
  try {
    refreshToken = decryptStoredSecret(stored);
  } catch {
    return;
  }
  await appleTokenRequest({
    token: refreshToken,
    token_type_hint: "refresh_token",
  });
}
