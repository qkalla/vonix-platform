import { OrderStatus, StoreOrderStatus } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { prisma } from "./db.js";
import { dispatchSearchStartedAtKey, redis } from "./redis.js";
import { publishOrderStatus } from "./websocket/tracking.js";

export const RIDE_SEARCH_TIMEOUT_MS = 8 * 60 * 1000;
const SCAN_BATCH_SIZE = 200;

export async function expireUnacceptedRideRequests(
  logger: FastifyBaseLogger,
): Promise<{ expired: number; active: number }> {
  const candidates = await prisma.order.findMany({
    where: {
      status: OrderStatus.REQUESTED,
      driverProfileId: null,
      isOnHold: false,
      OR: [
        { merchantId: null },
        {
          storeStatus: {
            in: [
              StoreOrderStatus.ACCEPTED,
              StoreOrderStatus.PREPARING,
              StoreOrderStatus.READY_FOR_PICKUP,
            ],
          },
        },
      ],
    },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: SCAN_BATCH_SIZE,
  });

  let expired = 0;
  for (const order of candidates) {
    try {
      const rematchStartedAt = Number(
        await redis.get(dispatchSearchStartedAtKey(order.id)),
      );
      const searchStartedAt =
        Number.isFinite(rematchStartedAt) && rematchStartedAt > 0
          ? rematchStartedAt
          : order.createdAt.getTime();
      if (Date.now() - searchStartedAt < RIDE_SEARCH_TIMEOUT_MS) continue;

      const updated = await prisma.order.updateMany({
        where: {
          id: order.id,
          status: OrderStatus.REQUESTED,
          driverProfileId: null,
        },
        data: { status: OrderStatus.CANCELLED },
      });
      if (updated.count !== 1) continue;

      await redis.del(dispatchSearchStartedAtKey(order.id));
      await publishOrderStatus(order.id, OrderStatus.CANCELLED);
      expired += 1;
    } catch (error) {
      logger.error(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Could not expire an unaccepted ride request.",
      );
    }
  }
  return { expired, active: candidates.length };
}
