import { Prisma, Role, VonixCoinEntryType } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { ApiError } from "../errors.js";
import { prisma } from "../db.js";
import {
  readVonixCoinBalance,
  VONIX_COIN_LIFETIME_MS,
  VONIX_COIN_REWARD_RATE,
  SIGNUP_COIN_REWARD,
} from "../vonixCoins.js";

export async function loyaltyRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/coins", async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(
        403,
        "CLIENT_ACCESS_REQUIRED",
        "A customer account is required to view Vonix Coins.",
      );
    }
    const balanceCoins = await prisma.$transaction((transaction) =>
      readVonixCoinBalance(transaction, request.user.sub, new Date()),
    );
    return {
      balanceCoins,
      currency: "AMD",
      expiryPolicy: "30 days after earning",
    };
  });

  /**
   * Vonix Points summary for the dedicated rewards screen: live balance,
   * lifetime earnings, completed-order count and the next order milestone.
   */
  app.get("/summary", async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(
        403,
        "CLIENT_ACCESS_REQUIRED",
        "A customer account is required to view Vonix Points.",
      );
    }
    const now = new Date();
    const [balanceCoins, lifetimeEarned, completedOrders, nextExpiry] =
      await Promise.all([
        prisma.$transaction((transaction) =>
          readVonixCoinBalance(transaction, request.user.sub, now),
        ),
        prisma.vonixCoinEntry.aggregate({
          where: {
            userId: request.user.sub,
            type: {
              in: [
                VonixCoinEntryType.EARN,
                VonixCoinEntryType.SIGNUP_REWARD,
                VonixCoinEntryType.BONUS_GRANT,
                VonixCoinEntryType.RETENTION_CASHBACK,
                VonixCoinEntryType.APOLOGY_CREDIT,
              ],
            },
          },
          _sum: { amount: true },
        }),
        prisma.order.count({
          where: {
            customerId: request.user.sub,
            status: "COMPLETED",
          },
        }),
        prisma.vonixCoinEntry.findFirst({
          where: {
            userId: request.user.sub,
            type: { in: [VonixCoinEntryType.EARN, VonixCoinEntryType.SIGNUP_REWARD] },
            expiresAt: { gt: now },
            remainingCoins: { gt: 0 },
          },
          orderBy: { expiresAt: "asc" },
          select: { expiresAt: true, remainingCoins: true },
        }),
      ]);
    const lifetimeEarnedCoins = lifetimeEarned._sum.amount ?? 0;
    // Milestone ladder: every 10 completed orders surfaces the next reward tier.
    const milestoneSize = 10;
    const nextMilestoneOrders =
      completedOrders % milestoneSize === 0
        ? milestoneSize
        : milestoneSize - (completedOrders % milestoneSize);
    return {
      balanceCoins,
      lifetimeEarnedCoins,
      completedOrders,
      earnRatePercent: Math.round(VONIX_COIN_REWARD_RATE * 10000) / 100,
      signupBonusCoins: SIGNUP_COIN_REWARD,
      coinLifetimeDays: Math.round(VONIX_COIN_LIFETIME_MS / (24 * 60 * 60 * 1000)),
      nextMilestone: {
        ordersRequired: nextMilestoneOrders,
        completedOrders,
        milestoneSize,
      },
      nextExpiry: nextExpiry
        ? {
            coins: nextExpiry.remainingCoins,
            expiresAt: nextExpiry.expiresAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}
