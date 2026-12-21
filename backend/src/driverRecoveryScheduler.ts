import { OrderStatus, Prisma } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { prisma } from "./db.js";
import {
  DRIVER_LOCATION_GEO_KEY,
  dispatchSearchStartedAtKey,
  publishDriverOrderCreated,
  redis,
  releaseDispatchOfferTarget,
} from "./redis.js";
import { publishOrderStatus } from "./websocket/tracking.js";
import { wakeOrderRequestScans } from "./scanFlags.js";

export const PICKUP_DRIVER_DISCONNECT_GRACE_MS = 300_000;
const PICKUP_PHASE_STATUSES = [
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
] as const;

// Post-pickup phases: the parcel is physically with the driver, so the order
// is NOT released — but a driver silent for >5 min is still marked offline so
// dispatch stops offering them new work and ops can intervene.
const IN_TRANSIT_PHASE_STATUSES = [
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
] as const;

export function isDriverTelemetryStale(
  locationRecordedAt: Date | null,
  cutoff: Date,
): boolean {
  return locationRecordedAt === null || locationRecordedAt < cutoff;
}

export async function recoverStalePickupDrivers(
  logger?: FastifyBaseLogger,
  now = new Date(),
): Promise<{ recovered: number; active: number }> {
  const cutoff = new Date(now.getTime() - PICKUP_DRIVER_DISCONNECT_GRACE_MS);
  const candidates = await prisma.order.findMany({
    where: {
      status: { in: [...PICKUP_PHASE_STATUSES] },
      driverProfileId: { not: null },
      OR: [
        { driver: { is: { locationRecordedAt: null } } },
        { driver: { is: { locationRecordedAt: { lt: cutoff } } } },
      ],
    },
    select: { id: true },
    orderBy: { updatedAt: "asc" },
    take: 200,
  });

  let recoveredCount = 0;
  for (const candidate of candidates) {
    try {
      const previousDriver = await prisma.$transaction(async (tx) => {
        const orderLocks = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Order" WHERE "id" = ${candidate.id} FOR UPDATE
        `;
        if (orderLocks.length === 0) return null;

        const order = await tx.order.findUnique({
          where: { id: candidate.id },
          select: {
            id: true,
            status: true,
            driverProfileId: true,
            isQueued: true,
          },
        });
        if (
          !order ||
          !PICKUP_PHASE_STATUSES.includes(
            order.status as (typeof PICKUP_PHASE_STATUSES)[number],
          ) ||
          !order.driverProfileId
        ) {
          return null;
        }

        const driverLocks = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "DriverProfile" WHERE "id" = ${order.driverProfileId} FOR UPDATE
        `;
        if (driverLocks.length === 0) return null;

        const driver = await tx.driverProfile.findUnique({
          where: { id: order.driverProfileId },
          select: { locationRecordedAt: true, userId: true },
        });
        if (
          !driver ||
          !isDriverTelemetryStale(driver.locationRecordedAt, cutoff)
        ) {
          return null;
        }

        const updated = await tx.order.updateMany({
          where: {
            id: order.id,
            driverProfileId: order.driverProfileId,
            status: { in: [...PICKUP_PHASE_STATUSES] },
          },
          data: {
            driverProfileId: null,
            status: OrderStatus.REQUESTED,
            isQueued: false,
            pickupArrivedAt: null,
            chainRoutes: Prisma.DbNull,
            rejectedDriverIds: { push: order.driverProfileId },
          },
        });
        if (updated.count !== 1) return null;

        await tx.driverProfile.updateMany({
          where: {
            id: order.driverProfileId,
            OR: [
              { locationRecordedAt: null },
              { locationRecordedAt: { lt: cutoff } },
            ],
          },
          data: { isOnline: false },
        });
        return { id: order.driverProfileId, userId: driver.userId };
      });

      if (!previousDriver) continue;

      recoveredCount += 1;
      const { id: previousDriverId, userId } = previousDriver;
      await redis.set(
        dispatchSearchStartedAtKey(candidate.id),
        String(now.getTime()),
        "EX",
        10 * 60,
      );
      await releaseDispatchOfferTarget(candidate.id, previousDriverId);
      await redis.zrem(DRIVER_LOCATION_GEO_KEY, previousDriverId);
      await redis.del(`tracking:assignment:${userId}:${candidate.id}`);
      await publishOrderStatus(candidate.id, OrderStatus.REQUESTED, now);
      await publishDriverOrderCreated(candidate.id);
    } catch (error) {
      logger?.error(
        {
          orderId: candidate.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Stale pickup driver recovery failed.",
      );
    }
  }

  // Mark drivers offline when they go silent mid-delivery (>5 min). Their
  // active order stays assigned — the package is physically with them — but
  // dispatch must stop sending them new offers.
  let inTransitOrders: { driverProfileId: string | null }[] = [];
  try {
    const inTransitCutoff = new Date(now.getTime() - PICKUP_DRIVER_DISCONNECT_GRACE_MS);
    inTransitOrders = await prisma.order.findMany({
      where: {
        status: { in: [...IN_TRANSIT_PHASE_STATUSES] },
        driverProfileId: { not: null },
        driver: {
          is: {
            OR: [
              { locationRecordedAt: null },
              { locationRecordedAt: { lt: inTransitCutoff } },
            ],
          },
        },
      },
      select: { driverProfileId: true },
      distinct: ["driverProfileId"],
      take: 200,
    });
    for (const order of inTransitOrders) {
      if (!order.driverProfileId) continue;
      await prisma.driverProfile.updateMany({
        where: {
          id: order.driverProfileId,
          isOnline: true,
          OR: [
            { locationRecordedAt: null },
            { locationRecordedAt: { lt: inTransitCutoff } },
          ],
        },
        data: { isOnline: false },
      });
      await redis.zrem(DRIVER_LOCATION_GEO_KEY, order.driverProfileId);
    }
  } catch (error) {
    logger?.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "Stale in-transit driver offline marking failed.",
    );
  }
  // The scan stays "active" while ANY pickup/in-transit order has a driver —
  // staleness develops over time, so parking on zero stale candidates would
  // strand a driver who goes silent after the last scan.
  let active = candidates.length > 0 || inTransitOrders.length > 0;
  if (!active) {
    const [pickupActive, transitActive] = await Promise.all([
      prisma.order.findFirst({
        where: {
          status: { in: [...PICKUP_PHASE_STATUSES] },
          driverProfileId: { not: null },
        },
        select: { id: true },
      }),
      prisma.order.findFirst({
        where: {
          status: { in: [...IN_TRANSIT_PHASE_STATUSES] },
          driverProfileId: { not: null },
        },
        select: { id: true },
      }),
    ]);
    active = Boolean(pickupActive || transitActive);
  }
  if (recoveredCount > 0) wakeOrderRequestScans();
  return { recovered: recoveredCount, active: active ? 1 : 0 };
}
