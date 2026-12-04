import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { orderIdSchema } from "../entityIds.js";
import { Role } from "@prisma/client";
import { recordDriverLocationBatch } from "../websocket/tracking.js";

export async function trackingRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.post("/batch", async (request) => {
    if (!request.user.roles.some((role) =>
      role === Role.RIDE_DRIVER ||
      role === Role.MOPED_COURIER ||
      role === Role.CARGO_DRIVER,
    )) {
      throw new ApiError(403, "DRIVER_ACCESS_REQUIRED", "Driver access is required.");
    }
    const acknowledgement = await recordDriverLocationBatch(
      request.user.sub,
      request.user.roles,
      request.body,
    );
    return acknowledgement;
  });

  app.get("/:orderId", async (request) => {
    const { orderId } = z.object({ orderId: orderIdSchema }).strict().parse(request.params);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        customerId: true,
        routeCoordinates: true,
        trafficSegments: true,
        driver: { select: { userId: true } },
        merchant: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    const allowed =
      order.customerId === request.user.sub ||
      order.driver?.userId === request.user.sub ||
      order.merchant?.userId === request.user.sub;
    if (!allowed && !request.user.roles.includes("ADMIN")) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    const points = await prisma.trackingLog.findMany({
      where: { orderId },
      select: {
        latitude: true,
        longitude: true,
        accuracyM: true,
        headingDeg: true,
        speedMps: true,
        recordedAt: true,
      },
      orderBy: { recordedAt: "asc" },
      take: 20_000,
    });
    return {
      points,
      routeCoordinates: order.routeCoordinates ?? null,
      trafficSegments: order.trafficSegments ?? null,
    };
  });
}
