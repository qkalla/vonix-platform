import { VonixCoinEntryType, type Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";

export const VONIX_COIN_REWARD_RATE = 0.02;
export const VONIX_COIN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1_000;
export const SIGNUP_COIN_REWARD = 500;

export async function creditSignupVonixCoins(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<boolean> {
  await transaction.$queryRaw`
    SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
  `;
  const existingReward = await transaction.vonixCoinEntry.findFirst({
    where: { userId, type: VonixCoinEntryType.SIGNUP_REWARD },
    select: { id: true },
  });
  if (existingReward) return false;

  await transaction.vonixCoinWallet.upsert({
    where: { userId },
    create: {
      userId,
      balanceCoins: SIGNUP_COIN_REWARD,
      lastActivityAt: now,
    },
    update: { balanceCoins: { increment: SIGNUP_COIN_REWARD }, lastActivityAt: now },
  });
  await transaction.vonixCoinEntry.create({
    data: {
      userId,
      type: VonixCoinEntryType.SIGNUP_REWARD,
      amount: SIGNUP_COIN_REWARD,
      remainingCoins: SIGNUP_COIN_REWARD,
      expiresAt: new Date(now.getTime() + VONIX_COIN_LIFETIME_MS),
      createdAt: now,
    },
  });
  return true;
}

export function calculateVonixCoinReward(eligibleGrossAmd: number): number {
  if (!Number.isSafeInteger(eligibleGrossAmd) || eligibleGrossAmd < 0) {
    throw new Error("Vonix Coins require a non-negative integer AMD amount.");
  }
  return Math.floor(eligibleGrossAmd * VONIX_COIN_REWARD_RATE);
}

export function maxVonixCoinRedemption(subtotalAmd: number): number {
  if (!Number.isSafeInteger(subtotalAmd) || subtotalAmd < 0) {
    throw new Error("Vonix Coin redemption requires a non-negative subtotal.");
  }
  return Math.floor(subtotalAmd / 2);
}

export async function creditVonixCoins(
  transaction: Prisma.TransactionClient,
  input: {
    userId: string;
    orderId: string;
    eligibleGrossAmd: number;
    now: Date;
  },
): Promise<number> {
  await transaction.$queryRaw`
    SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE
  `;
  await expireMaturedVonixCoins(transaction, input.userId, input.now);
  const existingAward = await transaction.vonixCoinEntry.findFirst({
    where: {
      userId: input.userId,
      orderId: input.orderId,
      type: VonixCoinEntryType.EARN,
    },
    select: { id: true },
  });
  if (existingAward) return 0;

  const wallet = await transaction.vonixCoinWallet.findUnique({
    where: { userId: input.userId },
  });
  const balanceCoins = wallet?.balanceCoins ?? 0;
  const earnedCoins = calculateVonixCoinReward(input.eligibleGrossAmd);
  if (earnedCoins === 0) return 0;

  await transaction.vonixCoinWallet.upsert({
    where: { userId: input.userId },
    create: {
      userId: input.userId,
      balanceCoins: earnedCoins,
      lastActivityAt: input.now,
    },
    update: {
      balanceCoins: balanceCoins + earnedCoins,
      lastActivityAt: input.now,
    },
  });
  await transaction.vonixCoinEntry.create({
    data: {
      userId: input.userId,
      orderId: input.orderId,
      type: VonixCoinEntryType.EARN,
      amount: earnedCoins,
      remainingCoins: earnedCoins,
      expiresAt: new Date(input.now.getTime() + VONIX_COIN_LIFETIME_MS),
      createdAt: input.now,
    },
  });
  return earnedCoins;
}

export async function readVonixCoinBalance(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<number> {
  await transaction.$queryRaw`
    SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
  `;
  await expireMaturedVonixCoins(transaction, userId, now);
  const wallet = await transaction.vonixCoinWallet.findUnique({
    where: { userId },
  });
  return wallet?.balanceCoins ?? 0;
}

export async function expireMaturedVonixCoins(
  transaction: Prisma.TransactionClient,
  userId: string,
  now: Date,
): Promise<number> {
  const maturedLots = await transaction.vonixCoinEntry.findMany({
    where: {
      userId,
      type: { in: [VonixCoinEntryType.EARN, VonixCoinEntryType.SIGNUP_REWARD] },
      remainingCoins: { gt: 0 },
      expiresAt: { lte: now },
    },
    select: { id: true, remainingCoins: true },
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
  });
  const expiredCoins = maturedLots.reduce(
    (total, lot) => total + lot.remainingCoins,
    0,
  );
  if (expiredCoins === 0) return 0;

  for (const lot of maturedLots) {
    await transaction.vonixCoinEntry.update({
      where: { id: lot.id },
      data: { remainingCoins: 0 },
    });
  }
  const wallet = await transaction.vonixCoinWallet.update({
    where: { userId },
    data: {
      balanceCoins: { decrement: expiredCoins },
      lastActivityAt: now,
    },
    select: { balanceCoins: true },
  });
  if (wallet.balanceCoins < 0) {
    throw new Error("Vonix Coin expiry would make the wallet balance negative.");
  }
  await transaction.vonixCoinEntry.create({
    data: {
      userId,
      type: VonixCoinEntryType.EXPIRE,
      amount: -expiredCoins,
      createdAt: now,
    },
  });
  return expiredCoins;
}

export async function redeemVonixCoins(
  transaction: Prisma.TransactionClient,
  input: {
    userId: string;
    orderId: string;
    amountAmd: number;
    now: Date;
  },
): Promise<void> {
  if (!Number.isSafeInteger(input.amountAmd) || input.amountAmd < 0) {
    throw new ApiError(400, "INVALID_COIN_REDEMPTION", "Vonix Coin redemption must be a non-negative integer AMD amount.");
  }
  if (input.amountAmd === 0) return;
  await transaction.$queryRaw`
    SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE
  `;
  await expireMaturedVonixCoins(transaction, input.userId, input.now);
  const wallet = await transaction.vonixCoinWallet.findUnique({
    where: { userId: input.userId },
    select: { balanceCoins: true },
  });
  if (!wallet || wallet.balanceCoins < input.amountAmd) {
    throw new ApiError(409, "COIN_BALANCE_CHANGED", "Your Vonix Coin balance changed. Refresh checkout and try again.");
  }

  const lots = await transaction.vonixCoinEntry.findMany({
    where: {
      userId: input.userId,
      type: {
        in: [
          VonixCoinEntryType.EARN,
          VonixCoinEntryType.SIGNUP_REWARD,
          VonixCoinEntryType.BONUS_GRANT,
        ],
      },
      remainingCoins: { gt: 0 },
      OR: [{ expiresAt: { gt: input.now } }, { expiresAt: null }],
    },
    select: { id: true, remainingCoins: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  let remaining = input.amountAmd;
  for (const lot of lots) {
    if (remaining === 0) break;
    const consumed = Math.min(remaining, lot.remainingCoins);
    await transaction.vonixCoinEntry.update({
      where: { id: lot.id },
      data: { remainingCoins: { decrement: consumed } },
    });
    remaining -= consumed;
  }
  if (remaining > 0) {
    throw new ApiError(409, "COIN_BALANCE_CHANGED", "Your Vonix Coin balance changed. Refresh checkout and try again.");
  }
  await transaction.vonixCoinWallet.update({
    where: { userId: input.userId },
    data: {
      balanceCoins: { decrement: input.amountAmd },
      lastActivityAt: input.now,
    },
  });
  await transaction.vonixCoinEntry.create({
    data: {
      userId: input.userId,
      orderId: input.orderId,
      type: VonixCoinEntryType.REDEEM,
      amount: -input.amountAmd,
      createdAt: input.now,
    },
  });

  await transaction.vonixPlatformReserve.upsert({
    where: { id: "vonix" },
    create: { id: "vonix" },
    update: {},
  });
  await transaction.$queryRaw`
    SELECT "id" FROM "VonixPlatformReserve" WHERE "id" = 'vonix' FOR UPDATE
  `;
  const reserve = await transaction.vonixPlatformReserve.findUniqueOrThrow({
    where: { id: "vonix" },
    select: { balanceAmd: true },
  });
  if (reserve.balanceAmd < input.amountAmd) {
    throw new ApiError(409, "COIN_RESERVE_UNAVAILABLE", "Vonix Coin redemption is temporarily unavailable.");
  }
  const updatedReserve = await transaction.vonixPlatformReserve.update({
    where: { id: "vonix" },
    data: { balanceAmd: { decrement: input.amountAmd } },
    select: { balanceAmd: true },
  });
  await transaction.vonixReserveEntry.create({
    data: {
      reserveId: "vonix",
      userId: input.userId,
      orderId: input.orderId,
      type: "COIN_REDEMPTION",
      amountAmd: -input.amountAmd,
      balanceAmd: updatedReserve.balanceAmd,
      createdAt: input.now,
    },
  });
}

/**
 * Manual staff adjustment of the Vonix Coin (Bonus Points) balance.
 * BONUS_GRANT credits coins with no expiry; BONUS_DEDUCT consumes earn lots
 * FIFO and rejects when the balance is insufficient. Every call writes a
 * ledger entry so the adjustment is fully auditable.
 */
export async function adjustVonixCoins(
  transaction: Prisma.TransactionClient,
  input: {
    userId: string;
    amountCoins: number;
    type: "BONUS_GRANT" | "BONUS_DEDUCT";
    now: Date;
  },
): Promise<number> {
  if (!Number.isSafeInteger(input.amountCoins) || input.amountCoins <= 0) {
    throw new ApiError(400, "INVALID_BONUS_AMOUNT", "Bonus amount must be a positive integer.");
  }
  await transaction.$queryRaw`
    SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE
  `;
  await expireMaturedVonixCoins(transaction, input.userId, input.now);
  const wallet = await transaction.vonixCoinWallet.findUnique({
    where: { userId: input.userId },
    select: { balanceCoins: true },
  });
  const balance = wallet?.balanceCoins ?? 0;

  if (input.type === "BONUS_GRANT") {
    const next = balance + input.amountCoins;
    await transaction.vonixCoinWallet.upsert({
      where: { userId: input.userId },
      create: {
        userId: input.userId,
        balanceCoins: next,
        lastActivityAt: input.now,
      },
      update: {
        balanceCoins: { increment: input.amountCoins },
        lastActivityAt: input.now,
      },
    });
    await transaction.vonixCoinEntry.create({
      data: {
        userId: input.userId,
        type: VonixCoinEntryType.BONUS_GRANT,
        amount: input.amountCoins,
        remainingCoins: input.amountCoins,
        createdAt: input.now,
      },
    });
    return next;
  }

  if (balance < input.amountCoins) {
    throw new ApiError(
      409,
      "INSUFFICIENT_BONUS_BALANCE",
      `Bonus balance is ${balance}; cannot deduct ${input.amountCoins}.`,
    );
  }
  const lots = await transaction.vonixCoinEntry.findMany({
    where: {
      userId: input.userId,
      type: {
        in: [
          VonixCoinEntryType.EARN,
          VonixCoinEntryType.SIGNUP_REWARD,
          VonixCoinEntryType.BONUS_GRANT,
        ],
      },
      remainingCoins: { gt: 0 },
    },
    select: { id: true, remainingCoins: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  let remaining = input.amountCoins;
  for (const lot of lots) {
    if (remaining === 0) break;
    const consumed = Math.min(remaining, lot.remainingCoins);
    await transaction.vonixCoinEntry.update({
      where: { id: lot.id },
      data: { remainingCoins: { decrement: consumed } },
    });
    remaining -= consumed;
  }
  if (remaining > 0) {
    throw new ApiError(409, "BONUS_BALANCE_CHANGED", "Bonus balance changed; retry.");
  }
  await transaction.vonixCoinWallet.update({
    where: { userId: input.userId },
    data: {
      balanceCoins: { decrement: input.amountCoins },
      lastActivityAt: input.now,
    },
  });
  await transaction.vonixCoinEntry.create({
    data: {
      userId: input.userId,
      type: VonixCoinEntryType.BONUS_DEDUCT,
      amount: -input.amountCoins,
      createdAt: input.now,
    },
  });
  return balance - input.amountCoins;
}

export async function availableVonixCoinRedemptionAmd(
  transaction: Prisma.TransactionClient,
  userId: string,
  eligibleSubtotalAmd: number,
  now: Date,
): Promise<number> {
  const balanceCoins = await readVonixCoinBalance(transaction, userId, now);
  const reserve = await transaction.vonixPlatformReserve.findUnique({
    where: { id: "vonix" },
    select: { balanceAmd: true },
  });
  return Math.min(
    balanceCoins,
    maxVonixCoinRedemption(eligibleSubtotalAmd),
    Math.max(0, reserve?.balanceAmd ?? 0),
  );
}

export async function expireMaturedVonixCoinsForAllUsers(
  now = new Date(),
): Promise<number> {
  const wallets = await prisma.vonixCoinWallet.findMany({
    where: {
      balanceCoins: { gt: 0 },
      user: {
        vonixCoinEntries: {
          some: {
            type: { in: [VonixCoinEntryType.EARN, VonixCoinEntryType.SIGNUP_REWARD] },
            remainingCoins: { gt: 0 },
            expiresAt: { lte: now },
          },
        },
      },
    },
    select: { userId: true },
    orderBy: { userId: "asc" },
  });
  let expired = 0;
  for (const { userId } of wallets) {
    expired += await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE
      `;
      return expireMaturedVonixCoins(transaction, userId, now);
    });
  }
  return expired;
}
