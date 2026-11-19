import { Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { ApiError } from "../errors.js";
import { prisma } from "../db.js";
import { readVonixCoinBalance } from "../vonixCoins.js";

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
}
