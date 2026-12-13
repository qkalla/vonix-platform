import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  resolvePromoRule,
  redeemPromoRule,
  releasePromoRule,
  activeCommissionOverride,
  type PromoRuleContext,
} from "../src/promoRule.js";
import {
  generateEhdmReceipt,
  persistEhdmReceipt,
  verifyEhdmReceipt,
  EHDM_CARD_DUTY_RATE,
  EHDM_CASH_DUTY_RATE,
} from "../src/ehdm.js";

/** Minimal mock Prisma transaction client. */
function makeMockTx(overrides: Record<string, unknown> = {}) {
  const promoCode: Record<string, any> = {
    id: "promo_1",
    code: "WELCOME25",
    usedCount: 0,
    isActive: true,
    startsAt: new Date("2026-01-01"),
    endsAt: new Date("2027-01-01"),
    discountType: "PERCENT",
    discountValue: 25,
    maxUses: null,
    maxUsesPerUser: 1,
  };

  const rule: Record<string, any> = {
    id: "rule_1",
    promoCodeId: "promo_1",
    code: "WELCOME25",
    discountType: "PERCENTAGE",
    discountValue: 25,
    maxDiscountAmd: null,
    validFrom: new Date("2026-01-01"),
    validUntil: new Date("2027-01-01"),
    allowedDaysOfWeek: [],
    allowedTimeStart: null,
    allowedTimeEnd: null,
    minOrderPriceAmd: 0,
    maxRedemptions: null,
    perUserLimit: 1,
    newAccountsOnly: false,
    durationDays: null,
    applicableCategories: [],
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    promoCode,
    ...overrides.rule,
  };

  const redemptions: any[] = [];
  const claimLedger: any[] = [];
  const auditLogs: any[] = [];
  const driverProfiles: any[] = [];
  const merchantProfiles: any[] = [];

  const tx: any = {
    promoRule: {
      findUnique: async ({ where }: { where: { code?: string; id?: string } }) => {
        if (where.code && where.code === rule.code) return { ...rule, promoCode };
        if (where.id && where.id === rule.id) return { ...rule, promoCode };
        return null;
      },
    },
    promoCode: {
      findUnique: async ({ where }: { where: { id?: string } }) => {
        if (where.id === promoCode.id) return { ...promoCode };
        return null;
      },
      update: async ({ where, data }: any) => {
        if (where.id === promoCode.id) {
          if (data.usedCount) {
            promoCode.usedCount = typeof data.usedCount.increment === "number"
              ? promoCode.usedCount + data.usedCount.increment
              : typeof data.usedCount.decrement === "number"
                ? promoCode.usedCount - data.usedCount.decrement
                : promoCode.usedCount;
          }
          return { ...promoCode };
        }
        return null;
      },
      updateMany: async ({ where, data }: any) => {
        if (where.id === promoCode.id && where.usedCount?.lt !== undefined) {
          if (promoCode.usedCount < where.usedCount.lt) {
            promoCode.usedCount += 1;
            return { count: 1 };
          }
          return { count: 0 };
        }
        return { count: 0 };
      },
    },
    promoRedemption: {
      findUnique: async ({ where }: any) => {
        return redemptions.find((r) => r.id === where.id) || null;
      },
      findFirst: async ({ where }: any) => {
        return redemptions.find((r) => r.promoCodeId === where.promoCodeId && (
          r.userId === where.userId ||
          (where.OR && where.OR.some((o: any) => {
            if (o.userId && r.userId === o.userId) return true;
            return false;
          }))
        )) || null;
      },
      create: async ({ data }: any) => {
        const r = { id: `red_${redemptions.length + 1}`, ...data };
        redemptions.push(r);
        return r;
      },
      delete: async ({ where }: any) => {
        const idx = redemptions.findIndex((r) => r.id === where.id);
        if (idx >= 0) redemptions.splice(idx, 1);
        return { id: where.id };
      },
      count: async ({ where }: any) => {
        return redemptions.filter((r) => r.promoCodeId === where.promoCodeId).length;
      },
    },
    promoClaimLedger: {
      count: async ({ where }: any) => {
        return claimLedger.filter((c) => c.promoCodeId === where.promoCodeId && c.userId === where.userId).length;
      },
      create: async ({ data }: any) => {
        claimLedger.push(data);
        return data;
      },
      deleteMany: async ({ where }: any) => {
        const before = claimLedger.length;
        const filtered = claimLedger.filter((c) => c.promoRedemptionId !== where.promoRedemptionId);
        claimLedger.length = 0;
        claimLedger.push(...filtered);
        return { count: before - filtered.length };
      },
    },
    antiFraudFlag: {
      create: async ({ data }: any) => {
        auditLogs.push({ kind: "antiFraud", ...data });
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        auditLogs.push(data);
        return data;
      },
      findFirst: async ({ where, orderBy, select }: any) => {
        const matches = auditLogs.filter((a) =>
          a.actorId === where.actorId && a.action === where.action
        );
        if (matches.length === 0) return null;
        const latest = matches[matches.length - 1];
        return { ...latest, metadata: latest.metadata };
      },
    },
    driverProfile: {
      findUnique: async ({ where }: any) => {
        return driverProfiles.find((d) => d.userId === where.userId) || null;
      },
      update: async ({ where, data }: any) => {
        const idx = driverProfiles.findIndex((d) => d.id === where.id);
        if (idx >= 0) {
          driverProfiles[idx] = { ...driverProfiles[idx], ...data };
          return driverProfiles[idx];
        }
        return null;
      },
    },
    merchantProfile: {
      findUnique: async ({ where }: any) => {
        return merchantProfiles.find((m) => m.userId === where.userId) || null;
      },
      update: async ({ where, data }: any) => {
        const idx = merchantProfiles.findIndex((m) => m.id === where.id);
        if (idx >= 0) {
          merchantProfiles[idx] = { ...merchantProfiles[idx], ...data };
          return merchantProfiles[idx];
        }
        return null;
      },
    },
    order: {
      count: async ({ where }: any) => 0, // new account by default
    },
    ...overrides.tx,
  };

  return { tx, rule, promoCode, redemptions, claimLedger, auditLogs, driverProfiles, merchantProfiles };
}

const now = new Date("2026-06-15T10:00:00Z"); // Monday, 10:00 Yerevan time

function makeCtx(overrides: Partial<PromoRuleContext> = {}): PromoRuleContext {
  return {
    userId: "user_1",
    phone: "+37444123456",
    subtotalAmd: 10000,
    category: "CUSTOMER",
    now,
    ...overrides,
  };
}

describe("promo rule validation", () => {
  test("accepts a valid percentage promo", async () => {
    const { tx, rule } = makeMockTx();
    const outcome = await resolvePromoRule(tx, {
      code: "WELCOME25",
      ctx: makeCtx(),
    });
    assert.strictEqual(outcome.rule.code, "WELCOME25");
    assert.strictEqual(outcome.discountAmd, 2500); // 25% of 10000
    assert.strictEqual(outcome.isPartnerOverride, false);
  });

  test("rejects expired promo", async () => {
    const { tx } = makeMockTx({
      rule: { validUntil: new Date("2026-01-01") },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx() }),
      (err: any) => err.code === "PROMO_EXPIRED"
    );
  });

  test("rejects promo not yet started", async () => {
    const { tx } = makeMockTx({
      rule: { validFrom: new Date("2027-01-01") },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx() }),
      (err: any) => err.code === "PROMO_NOT_STARTED"
    );
  });

  test("rejects inactive promo", async () => {
    const { tx } = makeMockTx({
      rule: { isActive: false },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx() }),
      (err: any) => err.code === "PROMO_INACTIVE"
    );
  });

  test("rejects below min order price", async () => {
    const { tx } = makeMockTx({
      rule: { minOrderPriceAmd: 50000 },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx({ subtotalAmd: 10000 }) }),
      (err: any) => err.code === "PROMO_MIN_ORDER"
    );
  });

  test("rejects wrong category", async () => {
    const { tx } = makeMockTx({
      rule: { applicableCategories: ["RESTAURANT"] },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx({ category: "CAR_RIDE" }) }),
      (err: any) => err.code === "PROMO_WRONG_CATEGORY"
    );
  });

  test("rejects new account only for existing user", async () => {
    const { tx } = makeMockTx({
      rule: { newAccountsOnly: true },
      tx: { order: { count: async () => 5 } },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx({ newAccountsOnly: true }) }),
      (err: any) => err.code === "PROMO_NEW_ACCOUNT_ONLY"
    );
  });

  test("accepts new account only for new user", async () => {
    const { tx } = makeMockTx({
      rule: { newAccountsOnly: true },
      tx: { order: { count: async () => 0 } },
    });
    const outcome = await resolvePromoRule(tx, {
      code: "WELCOME25",
      ctx: makeCtx({ newAccountsOnly: true }),
    });
    assert.strictEqual(outcome.discountAmd, 2500);
  });

  test("rejects outside day window", async () => {
    // Monday = 1; rule allows only Tue-Fri (2-5)
    const { tx } = makeMockTx({
      rule: { allowedDaysOfWeek: [2, 3, 4, 5] },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx() }),
      (err: any) => err.code === "PROMO_OUTSIDE_DAY_WINDOW"
    );
  });

  test("accepts within day window", async () => {
    // Tuesday = 2
    const tuesday = new Date("2026-06-16T10:00:00Z");
    const { tx } = makeMockTx({
      rule: { allowedDaysOfWeek: [2, 3, 4, 5] },
    });
    const outcome = await resolvePromoRule(tx, {
      code: "WELCOME25",
      ctx: makeCtx({ now: tuesday }),
    });
    assert.strictEqual(outcome.discountAmd, 2500);
  });

  test("rejects outside time window", async () => {
    const { tx } = makeMockTx({
      rule: { allowedTimeStart: "09:00", allowedTimeEnd: "11:00" },
    });
    // 10:00 Yerevan = 06:00 UTC, within window
    const yerevan10am = new Date("2026-06-15T06:00:00Z");
    const ok = await resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx({ now: yerevan10am }) });
    assert.strictEqual(ok.discountAmd, 2500);

    // 08:00 Yerevan = 04:00 UTC, before start
    const yerevan8am = new Date("2026-06-15T04:00:00Z");
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx({ now: yerevan8am }) }),
      (err: any) => err.code === "PROMO_OUTSIDE_TIME_WINDOW"
    );
  });

  test("rejects global limit reached", async () => {
    const { tx } = makeMockTx({
      rule: { maxRedemptions: 1 },
      tx: {
        promoRedemption: { count: async () => 1 },
        promoCode: { ...makeMockTx().tx.promoCode, updateMany: async () => ({ count: 0 }) },
      },
    });
    await assert.rejects(
      () => resolvePromoRule(tx, { code: "WELCOME25", ctx: makeCtx() }),
      (err: any) => err.code === "PROMO_GLOBAL_LIMIT"
    );
  });

  test("rejects duplicate redemption by same user", async () => {
    const { tx } = makeMockTx({
      tx: {
        promoRedemption: {
          findFirst: async () => ({ id: "red_existing" }),
        },
      },
    });
    await assert.rejects(
      () => redeemPromoRule(tx, {
        ruleId: "rule_1",
        promoCodeId: "promo_1",
        userId: "user_1",
        ctx: makeCtx(),
        discountAmd: 2500,
        subtotalAmd: 10000,
      }),
      (err: any) => err.code === "PROMO_USER_LIMIT"
    );
  });
});

describe("customer discount calculation + rollback", () => {
  test("computes fixed amount discount capped at subtotal", async () => {
    const { tx } = makeMockTx({
      rule: {
        discountType: "FIXED_AMD",
        discountValue: 5000,
        maxDiscountAmd: 3000,
      },
    });
    const outcome = await resolvePromoRule(tx, {
      code: "WELCOME25",
      ctx: makeCtx({ subtotalAmd: 10000 }),
    });
    assert.strictEqual(outcome.discountAmd, 3000); // capped by maxDiscountAmd
  });

  test("percentage discount never exceeds subtotal", async () => {
    const { tx } = makeMockTx({
      rule: { discountType: "PERCENTAGE", discountValue: 200 },
    });
    const outcome = await resolvePromoRule(tx, {
      code: "WELCOME25",
      ctx: makeCtx({ subtotalAmd: 1000 }),
    });
    assert.strictEqual(outcome.discountAmd, 1000); // capped at subtotal
  });

  test("releasePromoRule decrements usage and deletes redemption", async () => {
    const { tx, redemptions } = makeMockTx();
    // First redeem
    await redeemPromoRule(tx, {
      ruleId: "rule_1",
      promoCodeId: "promo_1",
      userId: "user_1",
      ctx: makeCtx(),
      discountAmd: 2500,
      subtotalAmd: 10000,
    });
    assert.strictEqual(redemptions.length, 1);

    const created = redemptions[0];
    await releasePromoRule(created.id, tx);
    assert.strictEqual(redemptions.length, 0);
  });
});

describe("partner 0% commission settlement + expiry reversion", () => {
  test("partner override sets commission rate to 0 with expiry", async () => {
    const { tx, driverProfiles } = makeMockTx({
      rule: {
        discountType: "PARTNER_COMMISSION_OVERRIDE",
        discountValue: 0,
        durationDays: 15,
      },
      tx: {
        driverProfile: {
          findUnique: async () => ({ id: "dp_1", userId: "user_1" }),
          update: async ({ data }: any) => ({ id: "dp_1", ...data }),
        },
      },
    });
    const outcome = await redeemPromoRule(tx, {
      ruleId: "rule_1",
      promoCodeId: "promo_1",
      userId: "user_1",
      ctx: makeCtx(),
      discountAmd: 0,
      subtotalAmd: 10000,
    });
    assert.strictEqual(outcome.commissionOverride?.rate, 0);
    assert.notStrictEqual(outcome.commissionOverride?.expiresAt, null);
  });

  test("activeCommissionOverride returns 0% when within window", async () => {
    const { tx, driverProfiles } = makeMockTx({
      tx: {
        driverProfile: {
          findUnique: async () => ({
            id: "dp_1",
            userId: "user_1",
            promoCommissionFreeUntil: new Date("2027-01-01"),
          }),
        },
      },
    });
    const result = await activeCommissionOverride(tx, "user_1", new Date("2026-06-15"));
    assert.notStrictEqual(result, null);
    assert.strictEqual(result?.rate, 0);
    assert.strictEqual(result?.active, true);
  });

  test("activeCommissionOverride returns null after expiry", async () => {
    const { tx } = makeMockTx({
      tx: {
        driverProfile: {
          findUnique: async () => ({
            id: "dp_1",
            userId: "user_1",
            promoCommissionFreeUntil: new Date("2026-01-01"),
          }),
        },
      },
    });
    const result = await activeCommissionOverride(tx, "user_1", new Date("2026-06-15"));
    assert.strictEqual(result, null);
  });
});

describe("e-HDM fiscal receipt generation", () => {
  test("generates e-HDM receipt with 4% card duty", async () => {
    const result = await generateEhdmReceipt({
      orderId: "order_1",
      amountAmd: 10000,
      platformCommissionAmd: 1000,
      paymentMethod: "CARD",
      completedAt: new Date("2026-06-15T10:00:00Z"),
    });
    assert.strictEqual(result.stateDutyBaseAmd, 1000);
    assert.strictEqual(result.stateDutyFeeAmd, 40); // 4% of 1000
    assert.strictEqual(result.receiptNumber.startsWith("VNX-"), true);
    assert.strictEqual(result.taxTransactionId.startsWith("EHDM-"), true);
    assert.ok(result.qrData.startsWith("data:"));
    assert.ok(typeof result.payload.signature === "string");
  });

  test("generates e-HDM receipt with 5% cash duty", async () => {
    const result = await generateEhdmReceipt({
      orderId: "order_2",
      amountAmd: 10000,
      platformCommissionAmd: 1000,
      paymentMethod: "CASH",
      completedAt: new Date("2026-06-15T10:00:00Z"),
    });
    assert.strictEqual(result.stateDutyFeeAmd, 50); // 5% of 1000
  });

  test("verifies e-HDM receipt signature", async () => {
    const result = await generateEhdmReceipt({
      orderId: "order_3",
      amountAmd: 10000,
      platformCommissionAmd: 1000,
      paymentMethod: "CARD",
      completedAt: new Date("2026-06-15T10:00:00Z"),
    });
    assert.strictEqual(verifyEhdmReceipt(result.payload), true);

    // Tampered payload should fail verification
    const tampered = { ...result.payload, amountAmd: 999999 };
    assert.strictEqual(verifyEhdmReceipt(tampered), false);
  });

  test("EHDM duty rates are correct", () => {
    assert.strictEqual(EHDM_CARD_DUTY_RATE, 0.04);
    assert.strictEqual(EHDM_CASH_DUTY_RATE, 0.05);
  });
});
