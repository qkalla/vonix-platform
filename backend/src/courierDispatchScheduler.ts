import { OrderStatus, StoreOrderStatus } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { prisma } from "./db.js";
import { publishDriverOrderCreated, redis } from "./redis.js";

export async function dispatchDueMerchantOrders(
  logger: FastifyBaseLogger,
): Promise<void> {
  const dueOrders = await prisma.order.findMany({
    where: {
      merchantId: { not: null },
      driverProfileId: null,
      status: OrderStatus.REQUESTED,
      isOnHold: false,
      storeStatus: {
        in: [StoreOrderStatus.ACCEPTED, StoreOrderStatus.PREPARING],
      },
      dispatchScheduledAt: { lte: new Date() },
    },
    select: { id: true },
    orderBy: { dispatchScheduledAt: "asc" },
    take: 100,
  });

  for (const order of dueOrders) {
    const dispatchKey = `dispatch:scheduled:published:${order.id}`;
    const claimed = await redis.set(dispatchKey, "1", "EX", 24 * 60 * 60, "NX");
    if (claimed !== "OK") continue;
    try {
      await publishDriverOrderCreated(order.id);
    } catch (error) {
      await redis.del(dispatchKey);
      logger.error(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Could not publish a scheduled merchant courier dispatch.",
      );
    }
  }
}
