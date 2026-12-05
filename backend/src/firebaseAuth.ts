import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

/**
 * Firebase Phone Auth ID-token verification against Google's public JWKS.
 * No firebase-admin dependency — verifies RS256 signature, issuer,
 * audience (FIREBASE_PROJECT_ID), and expiry, then extracts the verified
 * E.164 phone number from `firebase.sign_in_provider === "phone"`.
 */

const GOOGLE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let jwksCache: { keys: JsonWebKey[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000;

type JsonWebKey = {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
};

async function fetchJwks(): Promise<JsonWebKey[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL, {
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) {
    throw new ApiError(503, "FIREBASE_JWKS_UNAVAILABLE", "Could not verify sign-in token.");
  }
  const body = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = body.keys ?? [];
  jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

function b64urlToBuffer(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function decodeJwtPart<T>(part: string): T {
  return JSON.parse(b64urlToBuffer(part).toString("utf8")) as T;
}

export type FirebasePhoneIdentity = {
  uid: string;
  phone: string; // E.164, e.g. +37491234567
  provider: string;
};

export async function verifyFirebaseIdToken(idToken: string): Promise<FirebasePhoneIdentity> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token is malformed.");
  }
  const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    sub?: string;
    phone_number?: string;
    firebase?: { sign_in_provider?: string };
  };
  try {
    header = decodeJwtPart(headerB64);
    payload = decodeJwtPart(payloadB64);
  } catch {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token is malformed.");
  }
  if (header.alg !== "RS256" || !header.kid) {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token algorithm is not allowed.");
  }
  // Accept ID tokens issued by any configured Firebase project. The
  // default allowlist covers vonix-armenia plus the legacy bundled
  // project (amggroupe-728cb) that shipped iOS configs still reference;
  // narrow FIREBASE_PROJECT_IDS once clients are re-registered.
  const projectIds = new Set(
    (env.FIREBASE_PROJECT_IDS ?? env.FIREBASE_PROJECT_ID)
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
  if (
    !payload.aud ||
    !projectIds.has(payload.aud) ||
    payload.iss !== `https://securetoken.google.com/${payload.aud}`
  ) {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token audience mismatch.");
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new ApiError(401, "FIREBASE_TOKEN_EXPIRED", "Sign-in token expired.");
  }
  if (payload.firebase?.sign_in_provider !== "phone" || !payload.phone_number) {
    throw new ApiError(401, "FIREBASE_NOT_PHONE_AUTH", "Token was not issued for phone sign-in.");
  }
  const phone = payload.phone_number.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Verified phone number is invalid.");
  }

  const keys = await fetchJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk || jwk.kty !== "RSA" || !jwk.n || !jwk.e) {
    jwksCache = null; // force refetch next time — key may have rotated
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token key not recognized.");
  }
  const publicKey = createPublicKey({
    key: { kty: "RSA", n: jwk.n, e: jwk.e },
    format: "jwk",
  } as Parameters<typeof createPublicKey>[0]);
  const signed = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const ok = cryptoVerify(
    "RSA-SHA256",
    signed,
    publicKey,
    b64urlToBuffer(signatureB64),
  );
  if (!ok) {
    throw new ApiError(401, "INVALID_FIREBASE_TOKEN", "Sign-in token signature is invalid.");
  }
  return {
    uid: payload.sub ?? "",
    phone,
    provider: payload.firebase.sign_in_provider,
  };
}
