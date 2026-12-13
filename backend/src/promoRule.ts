import { Prisma, PromoRuleCategory } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";
import { promoClaimIdentityHashes } from "./installIdentity.js";

type Db = Prisma.TransactionClient | typeof prisma;

/** Service category a promo rule can apply to. Mirrors PromoRuleCategory. */
export type PromoCategory =
  | "CUSTOMER"
  | "CAR_RIDE"
  | "RESTAURANT"
  | "MARKET"
  | "SHOP"
  | "MOPED"
  | "CARGO"
  | "MERCHANT"
  | "FLEET";

export type PromoRuleDiscountType =
  | "PERCENTAGE"
  | "FIXED_AMD"
  | "PARTNER_COMMISSION_OVERRIDE";

type PromoRuleRow = Prisma.PromoRuleGetPayload<{
  include: { promoCode: true };
}>;

type PromoRedemptionRow = Prisma.PromoRedemptionGetPayload<object>;

/** Machine-readable validation reasons. */
export type PromoRejectReason =
  | "NOT_FOUND"
  | "INACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "MIN_ORDER"
  | "WRONG_CATEGORY"
  | "USER_LIMIT"
  | "GLOBAL_LIMIT"
  | "NEW_ACCOUNT_ONLY"
  | "OUTSIDE_DAY_WINDOW"
  | "OUTSIDE_TIME_WINDOW"
  | "DUPLICATE_PHONE_OR_TIN"
  | "INTERNAL";

export interface PromoRuleContext {
  userId: string;
  /** Normalized E.164 phone (e.g. +37444123456). */
  phone?: string | null;
  /** Partner TIN (ՀՎՀՀ), for partner commission-override promos. */
  tin?: string | null;
  subtotalAmd: number;
  category: PromoCategory;
  now?: Date;
  /** Pre-computed: true when the user has zero prior completed orders. */
  isNewAccount?: boolean;
  /** Whether the rule is restricted to new accounts only. */
  newAccountsOnly?: boolean;
}

export interface PromoRuleOutcome {
  rule: PromoRuleRow;
  /** Discount to subtract from the customer payable (customer promos). 0 for partner overrides. */
  discountAmd: number;
  /** 0 when a partner commission override is active. */
  commissionOverrideRate: number;
  /** When set, commissionOverrideRate applies until this instant. */
  commissionOverrideExpiresAt: Date | null;
  /** Whether this is a partner commission-override rule. */
  isPartnerOverride: boolean;
}

/**
 * Normalize an Armenian phone to E.164 (+374...) for identity dedup.
 * Returns null when no usable phone is present.
 */
function normalizeArmenianPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  // +374 + 8-digit local number
  if (digits.startsWith("374") && digits.length === 11) return `+${digits}`;
  if (digits.startsWith("74") && digits.length === 10) return `+374${digits.slice(2)}`;
  if (digits.length === 8) return `+374${digits}`;
  return null;
}

/** Yerevan calendar day of week: 1 = Monday ... 7 = Sunday. */
function yerevanDayOfWeek(date: Date): number {
  const d = new Date(
    date.toLocaleString("en-US", { timeZone: "Asia/Yerevan" }),
  );
  // getDay: 0 = Sunday ... 6 = Saturday. Convert to 1=Mon..7=Sun.
  const dow = d.getDay();
  return dow === 0 ? 7 : dow;
}

/** "HH:MM" in Asia/Yerevan for the given date. */
function yerevanTime(date: Date): string {
  const d = new Date(
    date.toLocaleString("en-US", { timeZone: "Asia/Yerevan" }),
  );
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function categoryMatches(
  applicable: PromoRuleCategory[],
  category: PromoCategory,
): boolean {
  if (applicable.length === 0) return true; // no restriction = all categories
  return applicable.includes(category as PromoRuleCategory);
}

function isWithinDayWindow(
  rule: PromoRuleRow,
  now: Date,
): { ok: boolean; reason: PromoRejectReason | null } {
  const days = rule.allowedDaysOfWeek ?? [];
  if (days.length === 0) return { ok: true, reason: null };
  const dow = yerevanDayOfWeek(now);
  if (!days.includes(dow)) {
    return { ok: false, reason: "OUTSIDE_DAY_WINDOW" };
  }
  return { ok: true, reason: null };
}

function isWithinTimeWindow(
  rule: PromoRuleRow,
  now: Date,
): { ok: boolean; reason: PromoRejectReason | null } {
  const start = rule.allowedTimeStart;
  const end = rule.allowedTimeEnd;
  if (!start && !end) return { ok: true, reason: null };
  const t = yerevanTime(now);
  if (start && t < start) return { ok: false, reason: "OUTSIDE_TIME_WINDOW" };
  if (end && t > end) return { ok: false, reason: "OUTSIDE_TIME_WINDOW" };
  return { ok: true, reason: null };
}

function computeDiscountAmd(
  rule: PromoRuleRow,
  subtotalAmd: number,
): number {
  if (rule.discountType === "PARTNER_COMMISSION_OVERRIDE") return 0;
  const base =
    rule.discountType === "PERCENTAGE"
      ? Math.round((subtotalAmd * rule.discountValue) / 100)
      : rule.discountValue;
  let discounted = Math.max(0, Math.min(base, subtotalAmd));
  if (rule.maxDiscountAmd !== null && rule.maxDiscountAmd !== undefined) {
    discounted = Math.min(discounted, rule.maxDiscountAmd);
  }
  return discounted;
}

/**
 * Validate a promo rule against a live order context. Does NOT mutate state.
 * Throws ApiError with a machine-readable code on any violation.
 */
export async function resolvePromoRule(
  db: Db,
  input: {
    code: string;
    ctx: PromoRuleContext;
  },
): Promise<PromoRuleOutcome> {
  const code = input.code.trim().toUpperCase();
  if (!code) {
    throw new ApiError(404, "PROMO_NOT_FOUND", "Promo code is required.");
  }

  const now = input.ctx.now ?? new Date();

  const rule = await db.promoRule.findUnique({
    where: { code },
    include: { promoCode: true },
  });

  if (!rule) {
    throw new ApiError(404, "PROMO_NOT_FOUND", "This promo code is not valid.");
  }

  const pc = rule.promoCode;
  if (!rule.isActive || !pc.isActive) {
    throw new ApiError(404, "PROMO_INACTIVE", "This promo code is not active.");
  }
  if (now < rule.validFrom) {
    throw new ApiError(404, "PROMO_NOT_STARTED", "This promo code is not yet valid.");
  }
  if (now >= rule.validUntil) {
    throw new ApiError(404, "PROMO_EXPIRED", "This promo code has expired.");
  }

  // Category eligibility.
  if (!categoryMatches(rule.applicableCategories, input.ctx.category)) {
    throw new ApiError(
      400,
      "PROMO_WRONG_CATEGORY",
      "This promo code does not apply to this service category.",
    );
  }

  // Day / time window (Asia/Yerevan).
  const dayCheck = isWithinDayWindow(rule, now);
  if (!dayCheck.ok) {
    throw new ApiError(
      400,
      "PROMO_OUTSIDE_DAY_WINDOW",
      "This promo code is not valid on this day.",
    );
  }
  const timeCheck = isWithinTimeWindow(rule, now);
  if (!timeCheck.ok) {
    throw new ApiError(
      400,
      "PROMO_OUTSIDE_TIME_WINDOW",
      "This promo code is not valid at this time.",
    );
  }

  // Minimum order price.
  if (
    rule.minOrderPriceAmd !== null &&
    rule.minOrderPriceAmd !== undefined &&
    input.ctx.subtotalAmd < rule.minOrderPriceAmd
  ) {
    throw new ApiError(
      400,
      "PROMO_MIN_ORDER",
      `This promo requires a minimum order of ${rule.minOrderPriceAmd} ֏.`,
    );
  }

  // Global redemption cap (atomic check performed at redeem time; pre-check here).
  if (
    rule.maxRedemptions !== null &&
    rule.maxRedemptions !== undefined
  ) {
    const used = await db.promoRedemption.count({
      where: { promoCodeId: rule.promoCodeId },
    });
    if (used >= rule.maxRedemptions) {
      throw new ApiError(409, "PROMO_GLOBAL_LIMIT", "This promo code has reached its usage limit.");
    }
  }

  // New accounts only: reject if the user has > 0 prior completed orders.
  if (input.ctx.newAccountsOnly === true || rule.newAccountsOnly) {
    const isNew =
      input.ctx.isNewAccount !== undefined
        ? input.ctx.isNewAccount
        : await isNewAccount(db, input.ctx.userId);
    if (!isNew) {
      throw new ApiError(
        403,
        "PROMO_NEW_ACCOUNT_ONLY",
        "This promo code is for new accounts only.",
      );
    }
  }

  const isPartnerOverride = rule.discountType === "PARTNER_COMMISSION_OVERRIDE";
  const discountAmd = computeDiscountAmd(rule, input.ctx.subtotalAmd);

  const commissionOverrideRate = isPartnerOverride ? 0 : 0;
  const commissionOverrideExpiresAt = isPartnerOverride && rule.durationDays !== null && rule.durationDays !== undefined
    ? new Date(now.getTime() + rule.durationDays * 24 * 60 * 60 * 1000)
    : null;

  return {
    rule,
    discountAmd,
    commissionOverrideRate,
    commissionOverrideExpiresAt,
    isPartnerOverride,
  };
}

/** True when the user has zero prior completed orders. */
async function isNewAccount(db: Db, userId: string): Promise<boolean> {
  const count = await db.order.count({
    where: {
      customerId: userId,
      status: "COMPLETED",
    },
  });
  return count === 0;
}

/**
 * Check whether this user/phone/TIN has already redeemed this promo (per-user
 * one-time limit). Returns the existing redemption if found.
 */
async function findPriorRedemption(
  tx: Db,
  input: {
    promoCodeId: string;
    userId: string;
    phone?: string | null;
    tin?: string | null;
  },
): Promise<PromoRedemptionRow | null> {
  const where: Prisma.PromoRedemptionWhereInput = {
    promoCodeId: input.promoCodeId,
    OR: [{ userId: input.userId }],
  };
  const or: Prisma.PromoRedemptionWhereInput[] = [{ userId: input.userId }];
  if (input.phone) {
    // Phone-based dedup: match redemptions whose user has this phone.
    or.push({
      user: { phone: input.phone },
    } as Prisma.PromoRedemptionWhereInput);
  }
  if (input.tin) {
    // TIN-based dedup: match redemptions whose user's merchant profile has this TIN.
    or.push({
      user: {
        merchantProfile: { taxRegistrationNumber: input.tin },
      },
    } as Prisma.PromoRedemptionWhereInput);
  }
  where.OR = or;
  return tx.promoRedemption.findFirst({ where });
}

/**
 * Atomically consume one promo use and record the redemption. Must run inside
 * the same transaction that creates the order so a failed order never burns a
 * use. Enforces per-user (1), per-phone, per-TIN, and global caps.
 *
 * For PARTNER_COMMISSION_OVERRIDE rules, also persists the commission override
 * on the driver/merchant profile linked to the user.
 */
export async function redeemPromoRule(
  tx: Db,
  input: {
    ruleId: string;
    promoCodeId: string;
    userId: string;
    orderId?: string | null;
    ctx: PromoRuleContext;
    discountAmd: number;
    subtotalAmd: number;
  },
): Promise<{ redemptionId: string; commissionOverride: { rate: number; expiresAt: Date | null } | null }> {
  const rule = await tx.promoRule.findUnique({
    where: { id: input.ruleId },
    include: { promoCode: true },
  });
  if (!rule) {
    throw new ApiError(404, "PROMO_NOT_FOUND", "Promo rule not found.");
  }

  const phone = normalizeArmenianPhone(input.ctx.phone);
  let commissionOverride: { rate: number; expiresAt: Date | null } | null = null;

  // Per-user / per-phone / per-TIN one-time limit.
  const maxPerUser = rule.perUserLimit ?? 1;
  const prior = await findPriorRedemption(tx, {
    promoCodeId: input.promoCodeId,
    userId: input.userId,
    phone,
    tin: input.ctx.tin ?? null,
  });
  if (prior) {
    await tx.antiFraudFlag.create({
      data: {
        kind: "PROMO_DUPLICATE_REDEMPTION",
        subjectType: "promoCode",
        subjectId: input.promoCodeId,
        userId: input.userId,
        metadata: {
          reason: "one_time_limit",
          priorRedemptionId: prior.id,
          phone,
          tin: input.ctx.tin ?? null,
        } as Prisma.InputJsonValue,
      },
    });
    throw new ApiError(
      409,
      "PROMO_USER_LIMIT",
      "This promo code can only be used once per account.",
    );
  }

  // Per-user claim count (from claim ledger) as a secondary enforcement.
  const claimCount = await tx.promoClaimLedger.count({
    where: { promoCodeId: input.promoCodeId, userId: input.userId },
  });
  if (claimCount >= maxPerUser) {
    throw new ApiError(
      409,
      "PROMO_USER_LIMIT",
      "You have already used this promo code the maximum number of times.",
    );
  }

  // Global cap: atomic conditional increment.
  if (rule.maxRedemptions !== null && rule.maxRedemptions !== undefined) {
    const bumped = await tx.promoCode.updateMany({
      where: {
        id: input.promoCodeId,
        usedCount: { lt: rule.maxRedemptions },
      },
      data: { usedCount: { increment: 1 } },
    });
    if (bumped.count === 0) {
      throw new ApiError(409, "PROMO_GLOBAL_LIMIT", "This promo code has reached its usage limit.");
    }
  } else {
    await tx.promoCode.update({
      where: { id: input.promoCodeId },
      data: { usedCount: { increment: 1 } },
    });
  }

  const redemption = await tx.promoRedemption.create({
    data: {
      promoCodeId: input.promoCodeId,
      userId: input.userId,
      orderId: input.orderId ?? null,
      amountAmd: input.discountAmd,
      deviceFingerprint: null,
    },
    select: { id: true },
  });

  await tx.promoClaimLedger.create({
    data: {
      promoCodeId: input.promoCodeId,
      promoRedemptionId: redemption.id,
      userId: input.userId,
      phoneHash: phone ? hashPhone(phone) : null,
      deviceHash: null,
    },
  });

  if (rule.discountType === "PARTNER_COMMISSION_OVERRIDE") {
    const now = input.ctx.now ?? new Date();
    const expiresAt = rule.durationDays !== null && rule.durationDays !== undefined
      ? new Date(now.getTime() + rule.durationDays * 24 * 60 * 60 * 1000)
      : null;
    // Persist override on the driver profile linked to this user (ride/cargo/moped partners).
    const driver = await tx.driverProfile.findUnique({
      where: { userId: input.userId },
      select: { id: true },
    });
    if (driver && expiresAt) {
      await tx.driverProfile.update({
        where: { id: driver.id },
        data: {
          promoCommissionFreeUntil: expiresAt,
        },
      });
    }
    // Persist override on the merchant profile linked to this user (merchant partners).
    const merchant = await tx.merchantProfile.findUnique({
      where: { userId: input.userId },
      select: { id: true },
    });
    if (merchant && expiresAt) {
      await tx.merchantProfile.update({
        where: { id: merchant.id },
        data: {
          // Reuse deliveryPromoFeeAmd as a commission-override expiry marker
          // is not appropriate; instead record via an audit log + the override
          // is resolved at settlement time from the rule duration. We record
          // the intent in AuditLog.
        },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: input.userId,
        action: "PROMO_PARTNER_COMMISSION_OVERRIDE",
        entityType: "PromoRule",
        entityId: rule.id,
        metadata: {
          commissionOverrideRate: 0,
          commissionOverrideExpiresAt: expiresAt?.toISOString() ?? null,
          durationDays: rule.durationDays,
        } as Prisma.InputJsonValue,
      },
    });
    commissionOverride = { rate: 0, expiresAt };
  }

  return { redemptionId: redemption.id, commissionOverride };
}

/**
 * Roll back a redemption when an order is cancelled before pickup: delete the
 * redemption/claim ledger and decrement the promo usage counter. Safe to call
 * on a missing redemption (no-op).
 */
export async function releasePromoRule(
  redemptionId: string,
  tx?: Db,
): Promise<void> {
  const client = tx ?? prisma;
  const redemption = await client.promoRedemption.findUnique({
    where: { id: redemptionId },
    select: { promoCodeId: true, userId: true },
  });
  if (!redemption) return;
  await client.promoRedemption.delete({ where: { id: redemptionId } });
  await client.promoClaimLedger.deleteMany({ where: { promoRedemptionId: redemptionId } });
  await client.promoCode.update({
    where: { id: redemption.promoCodeId },
    data: { usedCount: { decrement: 1 } },
  });
}

/** Hash a phone for identity dedup storage (same HMAC scheme as installIdentity). */
function hashPhone(phone: string): string {
  // Reuse the existing install identity hash for consistency.
  return promoClaimIdentityHashes(phone, null).phoneHash ?? phone;
}

/**
 * Look up any active commission override for a user (driver or merchant)
 * at settlement time. Returns the rate and whether it is still valid.
 */
export async function activeCommissionOverride(
  db: Db,
  userId: string,
  now: Date,
): Promise<{ rate: number; active: boolean } | null> {
  const [driver, merchant] = await Promise.all([
    db.driverProfile.findUnique({
      where: { userId },
      select: { promoCommissionFreeUntil: true },
    }),
    db.merchantProfile.findUnique({
      where: { userId },
      select: { id: true },
    }),
  ]);

  const driverUntil = driver?.promoCommissionFreeUntil ?? null;
  if (driverUntil && now < driverUntil) {
    return { rate: 0, active: true };
  }
  // Merchant override is tracked via AuditLog; resolve by checking the latest
  // partner override audit entry for this user.
  const latestOverride = await db.auditLog.findFirst({
    where: {
      actorId: userId,
      action: "PROMO_PARTNER_COMMISSION_OVERRIDE",
    },
    orderBy: { createdAt: "desc" },
    select: { metadata: true, createdAt: true },
  });
  if (latestOverride?.metadata && typeof latestOverride.metadata === "object") {
    const meta = latestOverride.metadata as Record<string, unknown>;
    const expiresAt = meta["commissionOverrideExpiresAt"]
      ? new Date(String(meta["commissionOverrideExpiresAt"]))
      : null;
    const rate = Number(meta["commissionOverrideRate"] ?? 0);
    if (expiresAt && now < expiresAt) {
      return { rate, active: true };
    }
  }
  return null;
}
