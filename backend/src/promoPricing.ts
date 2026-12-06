import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";
import { promoClaimIdentityHashes } from "./installIdentity.js";

type Db = Prisma.TransactionClient | typeof prisma;

export type PromoServiceScope =
  | "food"
  | "market"
  | "shop"
  | "delivery"
  | "ride"
  | "cargo"
  | "moped"
  | "all";

const SEGMENT_SCOPE: Record<string, PromoServiceScope> = {
  ALL: "all",
  CLIENT: "all",
  CUSTOMER: "all",
  FOOD: "food",
  RESTAURANT: "food",
  RESTAURANTS: "food",
  GROCERY: "market",
  MARKET: "market",
  MAGASIN: "market",
  MAGASINS: "market",
  SHOP: "shop",
  SHOPS: "shop",
  DELIVERY: "delivery",
  RIDE: "ride",
  TAXI: "ride",
  CARGO: "cargo",
};

export function promoScopeFromSegment(segment: string | null): PromoServiceScope {
  if (!segment) return "all";
  return SEGMENT_SCOPE[segment.trim().toUpperCase()] ?? "all";
}

function scopeMatches(promoScope: PromoServiceScope, service: PromoServiceScope): boolean {
  return promoScope === "all" || service === "all" || promoScope === service;
}

type PromoRow = Prisma.PromoCodeGetPayload<object>;

function promoDiscountAmd(promo: PromoRow, subtotalAmd: number): number {
  const base =
    promo.discountType === "PERCENT"
      ? Math.round((subtotalAmd * promo.discountValue) / 100)
      : promo.discountValue;
  return Math.max(0, Math.min(base, subtotalAmd));
}

/**
 * Validates a promo code against a live order context and returns the
 * discount to apply. Throws ApiError on invalid/expired/exhausted codes
 * or when the segment/min-order rules do not match.
 */
export async function resolvePromoDiscount(
  db: Db,
  input: {
    code: string;
    userId: string;
    subtotalAmd: number;
    service: PromoServiceScope;
    now?: Date;
  },
): Promise<{ promo: PromoRow; discountAmd: number } | null> {
  const code = input.code.trim().toUpperCase();
  if (!code) return null;
  const promo = await db.promoCode.findUnique({ where: { code } });
  const now = input.now ?? new Date();
  if (
    !promo ||
    !promo.isActive ||
    promo.startsAt > now ||
    promo.endsAt <= now
  ) {
    throw new ApiError(404, "PROMO_INVALID", "This promo code is not valid.");
  }
  if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
    throw new ApiError(409, "PROMO_EXHAUSTED", "This promo code has reached its usage limit.");
  }
  if (
    promo.minOrderAmd !== null &&
    promo.minOrderAmd !== undefined &&
    input.subtotalAmd < promo.minOrderAmd
  ) {
    throw new ApiError(
      400,
      "PROMO_MIN_ORDER",
      `This promo requires a minimum order of ${promo.minOrderAmd} ֏.`,
    );
  }
  const scope = promoScopeFromSegment(promo.segment);
  if (!scopeMatches(scope, input.service)) {
    throw new ApiError(
      400,
      "PROMO_SCOPE_MISMATCH",
      "This promo code does not apply to this service.",
    );
  }
  const discountAmd = promoDiscountAmd(promo, input.subtotalAmd);
  if (discountAmd <= 0) {
    throw new ApiError(404, "PROMO_INVALID", "This promo code is not valid.");
  }
  return { promo, discountAmd };
}

/**
 * Atomically consumes one promo use and records the redemption. Must run
 * inside the same transaction that creates the order so a failed order
 * never burns a use.
 */
export async function redeemPromoForOrder(
  tx: Prisma.TransactionClient,
  input: {
    promoId: string;
    userId: string;
    orderId?: string | null;
    maxUses: number | null;
    maxUsesPerUser?: number | null;
    /** Raw x-vonix-install-id UUID — hashed into the anti-abuse ledger. */
    installId?: string | null;
    discountAmd: number;
    subtotalAmd: number;
  },
): Promise<{ redemptionId: string }> {
  // Anti delete-and-recreate abuse: the claim ledger stores HMAC-hashed
  // phone + install ids that survive account deletion and reinstalls.
  // Enforced whenever the promo carries a per-user cap.
  const maxUsesPerUser = input.maxUsesPerUser ?? null;
  let claimIdentity: { phoneHash: string | null; deviceHash: string | null } = {
    phoneHash: null,
    deviceHash: null,
  };
  if (maxUsesPerUser !== null) {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { phone: true },
    });
    claimIdentity = promoClaimIdentityHashes(user?.phone, input.installId ?? null);
    const identityOr: Prisma.PromoClaimLedgerWhereInput[] = [
      { userId: input.userId },
    ];
    if (claimIdentity.phoneHash) identityOr.push({ phoneHash: claimIdentity.phoneHash });
    if (claimIdentity.deviceHash) identityOr.push({ deviceHash: claimIdentity.deviceHash });
    const priorClaims = await tx.promoClaimLedger.count({
      where: { promoCodeId: input.promoId, OR: identityOr },
    });
    const phoneOrDeviceClaimed = await tx.promoClaimLedger.findFirst({
      where: {
        promoCodeId: input.promoId,
        OR: [
          ...(claimIdentity.phoneHash ? [{ phoneHash: claimIdentity.phoneHash }] : []),
          ...(claimIdentity.deviceHash ? [{ deviceHash: claimIdentity.deviceHash }] : []),
        ],
      },
      select: { id: true },
    });
    if (phoneOrDeviceClaimed) {
      await tx.antiFraudFlag.create({
        data: {
          kind: "PROMO_ABUSE_ATTEMPT",
          subjectType: "promoCode",
          subjectId: input.promoId,
          userId: input.userId,
          metadata: {
            reason: "phone_or_device_reclaim",
            phoneHash: claimIdentity.phoneHash,
            deviceHash: claimIdentity.deviceHash,
          } as Prisma.InputJsonValue,
        },
      });
      throw new ApiError(
        409,
        "PROMO_ALREADY_CLAIMED_ON_DEVICE_OR_PHONE",
        "This promo was already claimed with this phone number or device.",
      );
    }
    if (priorClaims >= maxUsesPerUser) {
      throw new ApiError(
        409,
        "PROMO_USER_LIMIT",
        "You have already used this promo code the maximum number of times.",
      );
    }
  }
  if (input.maxUses !== null) {
    const bumped = await tx.promoCode.updateMany({
      where: { id: input.promoId, usedCount: { lt: input.maxUses } },
      data: { usedCount: { increment: 1 } },
    });
    if (bumped.count === 0) {
      throw new ApiError(409, "PROMO_EXHAUSTED", "This promo code has reached its usage limit.");
    }
  } else {
    await tx.promoCode.update({
      where: { id: input.promoId },
      data: { usedCount: { increment: 1 } },
    });
  }
  const redemption = await tx.promoRedemption.create({
    data: {
      promoCodeId: input.promoId,
      userId: input.userId,
      orderId: input.orderId ?? null,
      amountAmd: input.discountAmd,
      ...(claimIdentity.deviceHash
        ? { deviceFingerprint: claimIdentity.deviceHash }
        : {}),
    },
    select: { id: true },
  });
  if (maxUsesPerUser !== null) {
    await tx.promoClaimLedger.create({
      data: {
        promoCodeId: input.promoId,
        promoRedemptionId: redemption.id,
        userId: input.userId,
        phoneHash: claimIdentity.phoneHash,
        deviceHash: claimIdentity.deviceHash,
      },
    });
  }
  return { redemptionId: redemption.id };
}

const PUBLIC_SCOPE: Record<string, string> = {
  all: "all",
  food: "restaurants",
  market: "magasins",
  shop: "magasins",
  delivery: "delivery",
  ride: "ride",
  cargo: "cargo",
  moped: "cargo",
};

/** Active promo codes shaped for the mobile promotions contract. */
export async function listPublicPromos(): Promise<
  {
    code: string;
    title: string;
    subtitle: string;
    discountType: "percent" | "fixed_amd";
    discountValue: number;
    minOrderAmd?: number;
    appliesTo: string;
    active: boolean;
    validUntil: string;
  }[]
> {
  const now = new Date();
  const rows = await prisma.promoCode.findMany({
    where: { isActive: true, startsAt: { lte: now }, endsAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((promo) => ({
    code: promo.code,
    title: promo.description?.trim() || `${promo.code} promo`,
    subtitle: promo.segment?.trim() || "",
    discountType: promo.discountType === "PERCENT" ? "percent" : "fixed_amd",
    discountValue: promo.discountValue,
    ...(promo.minOrderAmd ? { minOrderAmd: promo.minOrderAmd } : {}),
    appliesTo: PUBLIC_SCOPE[promoScopeFromSegment(promo.segment)] ?? "all",
    active: true,
    validUntil: promo.endsAt.toISOString(),
  }));
}

/**
 * Compensates a redemption when order creation fails after the promo use
 * was consumed (ride flow redeems before the order transaction commits).
 */
export async function releasePromoRedemption(
  redemptionId: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const redemption = await tx.promoRedemption.findUnique({
      where: { id: redemptionId },
      select: { promoCodeId: true },
    });
    if (!redemption) return;
    await tx.promoRedemption.delete({ where: { id: redemptionId } });
    await tx.promoClaimLedger.deleteMany({
      where: { promoRedemptionId: redemptionId },
    });
    await tx.promoCode.update({
      where: { id: redemption.promoCodeId },
      data: { usedCount: { decrement: 1 } },
    });
  });
}
