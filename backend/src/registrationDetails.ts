import type { Role } from "@prisma/client";
import { decryptPII } from "./fieldCrypto.js";

/**
 * Shared parsing for `User.opsRegistrationDetailsEncrypted`.
 *
 * OPS-created partners (`OFFICE_WALK_IN`) may carry a null, legacy, or
 * differently-shaped encrypted payload than app-registered partners. Rather
 * than throwing `REGISTRATION_DETAILS_INVALID` / a 500 and blocking KYC submit
 * and Inspect/Approve, we degrade gracefully: any unreadable payload becomes an
 * empty details object, and callers may overlay DB-derived fields.
 *
 * NEVER throws. Returns `{}` when the blob is absent, undecryptable, or not a
 * JSON object. `hadUnreadablePayload` distinguishes "present but unusable" for
 * logging only.
 */
export type ParsedRegistrationDetails = {
  details: Record<string, unknown>;
  hadUnreadablePayload: boolean;
};

export function parseRegistrationDetails(
  encrypted: string | null | undefined,
): ParsedRegistrationDetails {
  if (!encrypted) return { details: {}, hadUnreadablePayload: false };
  let plaintext: string | null;
  try {
    plaintext = decryptPII(encrypted);
  } catch {
    plaintext = null;
  }
  if (!plaintext) return { details: {}, hadUnreadablePayload: true };
  try {
    const parsed: unknown = JSON.parse(plaintext);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return { details: parsed as Record<string, unknown>, hadUnreadablePayload: false };
    }
  } catch {
    // fall through — treated as unreadable
  }
  return { details: {}, hadUnreadablePayload: true };
}

/**
 * Reconstruct a usable `registrationDetails` object from first-class partner
 * + user columns when the encrypted blob is missing/unreadable. Used by KYC
 * submit and the OPS Inspect / Approve flows so an `OFFICE_WALK_IN` partner is
 * never blocked by `"The stored partner registration details are invalid."`.
 */
export function synthesizeRegistrationDetails(input: {
  roles: readonly Role[];
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  email?: string | null;
  merchant?: {
    id: string;
    businessName: string | null;
    category: string | null;
    address: string | null;
    latitude: unknown;
    longitude: unknown;
  } | null;
  driver?: {
    id: string;
    vehicleType: string | null;
    vehicleMake: string | null;
    vehicleModel: string | null;
    vehicleColor: string | null;
    vehicleRegistration: string | null;
  } | null;
  fleet?: { name: string | null; fleetCapacity: number | null } | null;
}): Record<string, unknown> {
  const details: Record<string, unknown> = {};
  const ownerName = [input.firstName, input.lastName].filter(Boolean).join(" ").trim();
  if (ownerName) details.ownerName = ownerName;
  if (input.phone) details.phone = input.phone;
  if (input.email) details.email = input.email;

  if (input.merchant) {
    details.businessName = input.merchant.businessName ?? undefined;
    details.category = input.merchant.category ?? undefined;
    details.businessAddress = input.merchant.address ?? undefined;
    const lat = Number(input.merchant.latitude);
    const lng = Number(input.merchant.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      details.latitude = lat;
      details.longitude = lng;
    }
  }
  if (input.driver) {
    details.vehicleType = input.driver.vehicleType ?? undefined;
    details.vehicleMakeModel =
      [input.driver.vehicleMake, input.driver.vehicleModel].filter(Boolean).join(" ").trim() ||
      undefined;
    details.plateNumber = input.driver.vehicleRegistration ?? undefined;
    details.vehicleColor = input.driver.vehicleColor ?? undefined;
  }
  if (input.fleet) {
    details.businessName = details.businessName ?? (input.fleet.name ?? undefined);
    if (typeof input.fleet.fleetCapacity === "number") {
      details.fleetCapacity = input.fleet.fleetCapacity;
    }
  }
  for (const key of Object.keys(details)) {
    if (details[key] === undefined) delete details[key];
  }
  return details;
}
