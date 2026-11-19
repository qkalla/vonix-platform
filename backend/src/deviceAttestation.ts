import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { env } from "./config.js";
import { getInstallIdFromRequest } from "./installIdentity.js";
import { redis } from "./redis.js";

const ATTESTATION_HEADER = "x-vonix-attestation";
const MOBILE_CLIENT_HEADER = "x-vonix-mobile-client";
const MAX_SKEW_MS = 5 * 60 * 1000;
const NONCE_TTL_SECONDS = 10 * 60;

function attestationMasterSecret(): string {
  return env.DEVICE_ATTEST_MASTER_SECRET || env.JWT_ACCESS_SECRET;
}

function expectedSignature(
  installId: string,
  timestamp: string,
  nonce: string,
): Buffer {
  const key = createHmac("sha256", attestationMasterSecret())
    .update(`vonix-attest:v1:${installId}`)
    .digest();
  return createHmac("sha256", key)
    .update(`${installId}.${timestamp}.${nonce}`)
    .digest();
}

export function isMobileClientRequest(request: FastifyRequest): boolean {
  return request.headers[MOBILE_CLIENT_HEADER] === "vonix-app";
}

/**
 * Verifies the X-Vonix-Attestation header:
 *   v1.{installId}.{unixMs}.{nonce}.{hmacSha256Hex}
 * where hmac = HMAC_SHA256(HMAC_SHA256(master, "vonix-attest:v1:"+installId),
 *                          installId.timestamp.nonce)
 * Returns true only for a well-formed, unexpired, non-replayed signature
 * bound to the request's install identity.
 */
export async function verifyDeviceAttestation(
  request: FastifyRequest,
): Promise<boolean> {
  const raw = request.headers[ATTESTATION_HEADER];
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) {
    return false;
  }
  const parts = raw.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") return false;
  const installId = parts[1];
  const timestamp = parts[2];
  const nonce = parts[3];
  const signature = parts[4];
  if (
    !installId ||
    !timestamp ||
    !nonce ||
    !signature ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      installId,
    ) ||
    !/^\d{13}$/.test(timestamp) ||
    !/^[0-9a-f]{16,64}$/i.test(nonce) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return false;
  }

  const requestInstallId = getInstallIdFromRequest(request);
  if (!requestInstallId || requestInstallId !== installId.toLowerCase()) {
    return false;
  }

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
    return false;
  }

  const expected = expectedSignature(
    installId.toLowerCase(),
    timestamp,
    nonce.toLowerCase(),
  );
  const provided = Buffer.from(signature, "hex");
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    return false;
  }

  const nonceKey = `attest:nonce:${createHmac("sha256", attestationMasterSecret())
    .update(`vonix-attest:nonce:${installId.toLowerCase()}:${nonce.toLowerCase()}`)
    .digest("hex")}`;
  const fresh = await redis.set(nonceKey, "1", "EX", NONCE_TTL_SECONDS, "NX");
  return Boolean(fresh);
}
