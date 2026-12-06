import { createHmac } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { env } from "./config.js";
import { ApiError } from "./errors.js";

const INSTALL_ID_HEADER = "x-vonix-install-id";

export function getInstallIdFromRequest(request: FastifyRequest): string | null {
  const raw = request.headers[INSTALL_ID_HEADER];
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)) {
    throw new ApiError(400, "INVALID_INSTALL_ID", "The app installation identifier is invalid.");
  }
  return raw.toLowerCase();
}

function hashIdentity(kind: "phone" | "install", value: string): string {
  return createHmac(
    "sha256",
    env.PROMO_IDENTITY_HMAC_KEY ?? env.JWT_ACCESS_SECRET,
  )
    .update(`welcome-promotion:${kind}:${value}`)
    .digest("hex");
}

export function welcomePromotionIdentityHashes(
  phone: string,
  installId: string,
): { phoneHash: string; installHash: string } {
  return {
    phoneHash: hashIdentity("phone", phone),
    installHash: hashIdentity("install", installId),
  };
}

/** Promo-claim ledger hashes: phone always, install only when the client
 *  sent a valid x-vonix-install-id header. */
export function promoClaimIdentityHashes(
  phone: string | null | undefined,
  installId: string | null,
): { phoneHash: string | null; deviceHash: string | null } {
  return {
    phoneHash: phone ? hashIdentity("phone", phone) : null,
    deviceHash: installId ? hashIdentity("install", installId) : null,
  };
}
