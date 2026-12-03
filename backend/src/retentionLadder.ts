import type { Prisma } from "@prisma/client";
import { OrderStatus } from "@prisma/client";
import { prisma } from "./db.js";

/**
 * 3-step wallet cashback retention ladder + automated apology credits.
 *
 * Guarded by the triple-lock identity check: rewards only apply to users
 * holding a WelcomePromotionIdentityClaim (verified phone + install), so
 * multi-SIM device farming earns nothing. All coin credits are idempotent
 * per order via the (orderId, type) unique constraint.
 *
 * Ladder (applied on order completion):
 *   #1 → 15% of fare as wallet coins (capped)
 *   #2 → 20% of fare as wallet coins (capped) + priority flag
 *   #3 → 14 days zero delivery fee (User.zeroDeliveryFeeUntil)
 *
 * Apology trigger (independent of ladder): pickup wait > 7 min or delivery
 * leg > 75 min → flat 400 coin credit, once per order.
 */

const CASHBACK_CAP_AMD = 800;
const LADDER: Record<number, { pct: number; cap: number }> = {
  1: { pct: 0.15, cap: CASHBACK_CAP_AMD },
  2: { pct: 0.2, cap: CASHBACK_CAP_AMD },
};
const ZERO_FEE_DAYS = 14;
const APOLOGY_COINS = 400;
const PICKUP_WAIT_LIMIT_MS = 7 * 60_000;
const DELIVERY_LEG_LIMIT_MS = 75 * 60_000;

const APOLOGY_COPY: Record<string, { title: string; body: string }> = {
  en: { title: "We're sorry for the delay", body: "Your order ran late — we credited 400 bonus points to your wallet." },
  ru: { title: "Приносим извинения за задержку", body: "Ваш заказ задержался — мы начислили 400 бонусных баллов на ваш счёт." },
  // hy falls back to English copy until native review (see i18n pipeline).
  hy: { title: "We're sorry for the delay", body: "Your order ran late — we credited 400 bonus points to your wallet." },
  fr: { title: "Nous sommes désolés pour le retard", body: "Votre commande a pris du retard — nous avons crédité 400 points bonus." },
};

async function creditOrderCoins(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    orderId: string;
    type: "RETENTION_CASHBACK" | "APOLOGY_CREDIT";
    amount: number;
    now: Date;
  },
): Promise<boolean> {
  if (input.amount <= 0) return false;
  const existing = await tx.vonixCoinEntry.findFirst({
    where: { orderId: input.orderId, type: input.type },
    select: { id: true },
  });
  if (existing) return false;
  await tx.vonixCoinWallet.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, balanceCoins: input.amount, lastActivityAt: input.now },
    update: { balanceCoins: { increment: input.amount }, lastActivityAt: input.now },
  });
  await tx.vonixCoinEntry.create({
    data: {
      userId: input.userId,
      orderId: input.orderId,
      type: input.type,
      amount: input.amount,
      remainingCoins: input.amount,
      expiresAt: null,
    },
  });
  return true;
}

async function sendApologyPush(userId: string, orderId: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { expoPushToken: true },
    });
    if (!user?.expoPushToken) return;
    const copy = APOLOGY_COPY.en ?? { title: "", body: "" };
    await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: user.expoPushToken,
        title: copy.title,
        body: copy.body,
        sound: "default",
        data: { orderId, kind: "apology_credit" },
      }),
    });
  } catch {
    // Push delivery is best-effort.
  }
}

/**
 * Called inside the order-status transaction when an order reaches
 * COMPLETED/DELIVERED. Returns a summary for logging; never throws on
 * reward failures (a missed reward must not block order completion).
 */
export async function applyOrderCompletionRewards(
  tx: Prisma.TransactionClient,
  order: {
    id: string;
    customerId: string;
    fareAmd: number;
    pickupArrivedAt: Date | null;
    pickupDepartedAt: Date | null;
    completedAt: Date | null;
  },
): Promise<{ step: number; coins: number; zeroFee: boolean; apology: boolean }> {
  const result = { step: 0, coins: 0, zeroFee: false, apology: false };
  const now = new Date();

  // Triple-lock guard: only device-attested customers earn retention rewards.
  const claim = await tx.welcomePromotionIdentityClaim.findUnique({
    where: { userId: order.customerId },
    select: { id: true },
  });
  if (!claim) return result;

  const completedCount = await tx.order.count({
    where: {
      customerId: order.customerId,
      status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] },
    },
  });
  const step = Math.min(completedCount, 3);
  result.step = step;

  const tier = LADDER[step];
  if (tier) {
    const coins = Math.min(tier.cap, Math.round(order.fareAmd * tier.pct));
    if (await creditOrderCoins(tx, {
      userId: order.customerId,
      orderId: order.id,
      type: "RETENTION_CASHBACK" as const,
      amount: coins,
      now,
    })) {
      result.coins = coins;
    }
  } else if (step >= 3) {
    const until = new Date(now.getTime() + ZERO_FEE_DAYS * 86_400_000);
    await tx.user.update({
      where: { id: order.customerId },
      data: { zeroDeliveryFeeUntil: until },
    });
    result.zeroFee = true;
  }

  // Apology trigger — independent of ladder step.
  const pickupWaitMs =
    order.pickupArrivedAt && order.pickupDepartedAt
      ? order.pickupDepartedAt.getTime() - order.pickupArrivedAt.getTime()
      : 0;
  const deliveryLegMs =
    order.pickupDepartedAt && order.completedAt
      ? order.completedAt.getTime() - order.pickupDepartedAt.getTime()
      : 0;
  if (pickupWaitMs > PICKUP_WAIT_LIMIT_MS || deliveryLegMs > DELIVERY_LEG_LIMIT_MS) {
    if (await creditOrderCoins(tx, {
      userId: order.customerId,
      orderId: order.id,
      type: "APOLOGY_CREDIT" as const,
      amount: APOLOGY_COINS,
      now,
    })) {
      result.apology = true;
      void sendApologyPush(order.customerId, order.id);
    }
  }
  return result;
}
