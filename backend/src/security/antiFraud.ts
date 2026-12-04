import { createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { OrderStatus, Role } from "@prisma/client";
import { prisma } from "../db.js";
import { env } from "../config.js";
import { ApiError } from "../errors.js";
import { welcomePromotionIdentityHashes } from "../installIdentity.js";

/**
 * Zero-loss anti-fraud & unit-economics guard.
 *
 * - Triple-lock promo eligibility: a promo may only be claimed once per
 *   (userId | phone hash | install/device fingerprint | card hash). Any
 *   reuse across different principals flags the attempt.
 * - Telemetry screening wraps locationIntegrity: mock-GPS and velocity-jump
 *   rejections are recorded as AntiFraudFlag rows.
 * - Collusion detection: repeated rider↔driver pairs with completed paid
 *   orders are flagged for admin review.
 * All flags persist to AntiFraudFlag + AuditLog and surface in admin
 * diagnostics via recentAntiFraudFlags().
 */

export type FraudKind =
  | "PROMO_IDENTITY_REUSE"
  | "MOCK_GPS"
  | "VELOCITY_JUMP"
  | "RIDER_DRIVER_COLLUSION"
  | "SHARED_IP_SUBNET"
  | "GEOFENCE_ABUSE"
  | "MERCHANT_SELF_ORDER"
  | "DEVICE_BINDING_CONFLICT"
  | "PROMO_FARM_SAME_LOCATION";

export async function recordAntiFraudFlag(input: {
  kind: FraudKind;
  subjectType: string;
  subjectId: string;
  userId?: string | null;
  ip?: string | null;
  metadata?: Prisma.InputJsonValue;
}): Promise<void> {
  try {
    await prisma.antiFraudFlag.create({
      data: {
        kind: input.kind,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        userId: input.userId ?? null,
        ip: input.ip ?? null,
        ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      },
    });
  } catch {
    // Flag persistence must never break the guarded flow.
  }
  try {
    await prisma.auditLog.create({
      data: {
        actorId: input.userId ?? null,
        actorEmail: "anti-fraud",
        action: `antifraud.${input.kind.toLowerCase()}`,
        entityType: input.subjectType,
        entityId: input.subjectId,
        metadata: { kind: input.kind, ...(input.metadata as Record<string, unknown> | undefined) },
        ip: input.ip ?? null,
      },
    });
  } catch {
    // ignore
  }
}

/**
 * Triple-lock check for promo redemption. `locks` carries the strongest
 * available identifiers; any identifier already bound to a DIFFERENT user
 * rejects the claim and records a flag.
 */
export async function assertPromoTripleLock(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    promoCodeId: string;
    deviceFingerprint?: string | null;
    cardHash?: string | null;
    phoneHash?: string | null;
    installHash?: string | null;
  },
): Promise<void> {
  const or: Prisma.PromoRedemptionWhereInput[] = [{ userId: input.userId }];
  if (input.deviceFingerprint) or.push({ deviceFingerprint: input.deviceFingerprint });
  if (input.cardHash) or.push({ cardHash: input.cardHash });

  const prior = await tx.promoRedemption.findFirst({
    where: {
      promoCodeId: input.promoCodeId,
      OR: or,
    },
    select: { userId: true, deviceFingerprint: true, cardHash: true },
  });
  if (prior && prior.userId !== input.userId) {
    await recordAntiFraudFlag({
      kind: "PROMO_IDENTITY_REUSE",
      subjectType: "PromoCode",
      subjectId: input.promoCodeId,
      userId: input.userId,
      metadata: { matchedUserId: prior.userId },
    });
    throw new ApiError(403, "PROMO_ALREADY_CLAIMED", "This promotion is not available for this device or payment method.");
  }

  // Welcome-promo identity claims are the strongest device lock we have.
  if (input.phoneHash || input.installHash) {
    const claim = await tx.welcomePromotionIdentityClaim.findFirst({
      where: {
        OR: [
          ...(input.phoneHash ? [{ phoneHash: input.phoneHash }] : []),
          ...(input.installHash ? [{ installHash: input.installHash }] : []),
        ],
      },
      select: { userId: true },
    });
    if (claim && claim.userId !== input.userId) {
      await recordAntiFraudFlag({
        kind: "PROMO_IDENTITY_REUSE",
        subjectType: "WelcomePromotion",
        subjectId: input.promoCodeId,
        userId: input.userId,
        metadata: { matchedUserId: claim.userId },
      });
      throw new ApiError(403, "PROMO_ALREADY_CLAIMED", "This promotion is not available for this device or phone number.");
    }
  }
}

/** Hash a raw device fingerprint/card value for storage — never persist PAN. */
export function hashFraudIdentifier(kind: "device" | "card", value: string): string {
  return createHmac("sha256", env.PROMO_IDENTITY_HMAC_KEY ?? env.JWT_ACCESS_SECRET)
    .update(`antifraud:${kind}:${value}`)
    .digest("hex");
}

/** Convenience: build the identity hashes used by the triple lock. */
export function promoIdentityHashes(input: {
  phone?: string | null;
  installId?: string | null;
  deviceFingerprint?: string | null;
  cardHash?: string | null;
}): {
  phoneHash?: string;
  installHash?: string;
  deviceFingerprint?: string;
  cardHash?: string;
} {
  const out: ReturnType<typeof promoIdentityHashes> = {};
  if (input.phone) {
    const h = welcomePromotionIdentityHashes(input.phone, input.installId ?? "");
    out.phoneHash = h.phoneHash;
  }
  if (input.installId) {
    const h = welcomePromotionIdentityHashes("+37400000000", input.installId);
    out.installHash = h.installHash;
  }
  if (input.deviceFingerprint) out.deviceFingerprint = hashFraudIdentifier("device", input.deviceFingerprint);
  if (input.cardHash) out.cardHash = hashFraudIdentifier("card", input.cardHash);
  return out;
}

const COLLUSION_MIN_ORDERS = 3;
const COLLUSION_WINDOW_DAYS = 30;

/**
 * Flags rider↔driver pairs with repeated completed orders in the window —
 * the classic bonus/promo farming collusion pattern. Returns the number of
 * new flags written. Intended to run from the surge evaluator or a cron.
 */
export async function detectRiderDriverCollusion(now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - COLLUSION_WINDOW_DAYS * 86_400_000);
  const pairs = await prisma.order.groupBy({
    by: ["customerId", "driverProfileId"],
    where: {
      driverProfileId: { not: null },
      status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] },
      createdAt: { gte: since },
    },
    _count: { id: true },
    having: { id: { _count: { gte: COLLUSION_MIN_ORDERS } } },
  });
  let flagged = 0;
  for (const pair of pairs) {
    if (!pair.driverProfileId) continue;
    const subjectId = `${pair.customerId}:${pair.driverProfileId}`;
    const already = await prisma.antiFraudFlag.findFirst({
      where: { kind: "RIDER_DRIVER_COLLUSION", subjectId },
      select: { id: true },
    });
    if (already) continue;
    const driver = await prisma.driverProfile.findUnique({
      where: { id: pair.driverProfileId },
      select: { userId: true },
    });
    await recordAntiFraudFlag({
      kind: "RIDER_DRIVER_COLLUSION",
      subjectType: "DriverProfile",
      subjectId: pair.driverProfileId,
      userId: driver?.userId ?? pair.customerId,
      metadata: {
        customerId: pair.customerId,
        completedOrders: pair._count.id,
        windowDays: COLLUSION_WINDOW_DAYS,
      },
    });
    flagged += 1;
  }
  return flagged;
}

/**
 * Blocks a merchant from ordering from their own store (self-dealing,
 * fake reviews, promo farming). Call inside the order-creation
 * transaction after locking the customer row.
 */
export async function assertNoMerchantSelfOrder(
  tx: Prisma.TransactionClient,
  input: { customerId: string; merchantId: string; ip?: string | null },
): Promise<void> {
  const merchant = await tx.merchantProfile.findUnique({
    where: { id: input.merchantId },
    select: { userId: true, businessName: true },
  });
  if (merchant && merchant.userId === input.customerId) {
    await recordAntiFraudFlag({
      kind: "MERCHANT_SELF_ORDER",
      subjectType: "MerchantProfile",
      subjectId: input.merchantId,
      userId: input.customerId,
      ip: input.ip ?? null,
      metadata: { businessName: merchant.businessName },
    });
    throw new ApiError(
      403,
      "MERCHANT_SELF_ORDER_BLOCKED",
      "Merchant accounts cannot place orders at their own store.",
    );
  }
}

/**
 * Binds a driver account to a single verified device fingerprint. If the
 * same fingerprint was already bound to a DIFFERENT driver user, the
 * attempt is flagged and rejected (account-sharing / device farming).
 */
export async function assertDriverDeviceBinding(
  tx: Prisma.TransactionClient,
  input: { driverUserId: string; deviceFingerprint: string; ip?: string | null },
): Promise<void> {
  const fingerprint = hashFraudIdentifier("device", input.deviceFingerprint);
  const claim = await tx.welcomePromotionIdentityClaim.findUnique({
    where: { installHash: fingerprint },
    select: { userId: true },
  });
  if (claim && claim.userId !== input.driverUserId) {
    await recordAntiFraudFlag({
      kind: "DEVICE_BINDING_CONFLICT",
      subjectType: "DriverProfile",
      subjectId: input.driverUserId,
      userId: input.driverUserId,
      ip: input.ip ?? null,
      metadata: { conflictingUserId: claim.userId },
    });
    throw new ApiError(
      403,
      "DEVICE_ALREADY_BOUND",
      "This device is already linked to another driver account.",
    );
  }
  if (claim) return;
  try {
    await tx.welcomePromotionIdentityClaim.create({
      data: {
        userId: input.driverUserId,
        installHash: fingerprint,
        phoneHash: hashFraudIdentifier("device", `bind:${input.driverUserId}`),
      },
    });
  } catch {
    // userId/installHash already claimed (e.g. welcome promo) — binding is
    // best-effort and must not block driver operations.
  }
}

/** Driver-side roles eligible for telemetry screening context. */
export function isDriverRole(roles: Role[]): boolean {
  const driverRoles: Role[] = [Role.RIDE_DRIVER, Role.MOPED_COURIER, Role.CARGO_DRIVER];
  return roles.some((r) => driverRoles.includes(r));
}

export async function recentAntiFraudFlags(take = 100) {
  return prisma.antiFraudFlag.findMany({
    orderBy: { createdAt: "desc" },
    take,
  });
}
