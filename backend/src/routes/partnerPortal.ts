import type { FastifyInstance } from "fastify";
import { Role } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { requireAnyRole } from "../accessControl.js";

const MERCHANT_PARTNER_ROLES = [
  Role.RESTAURANT_OWNER,
  Role.GROCERY_OWNER,
  Role.PHARMA_BEAUTY_OWNER,
] as const;

export async function partnerPortalRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.get("/fleet/overview", async (request) => {
    requireAnyRole(request.user.roles, [Role.FLEET_PARTNER_ADMIN]);
    const fleetPartnerId = request.user.fleetPartnerId;
    if (!fleetPartnerId) {
      throw new ApiError(403, "FLEET_SCOPE_MISSING", "This account is not bound to a fleet partner.");
    }
    const fleet = await prisma.fleetPartner.findUnique({
      where: { id: fleetPartnerId },
      select: {
        id: true, name: true, sector: true, isActive: true,
        payoutSharePercent: true, agencySharePercent: true,
      },
    });
    if (!fleet) throw new ApiError(404, "NOT_FOUND", "Fleet partner not found.");

    const assignments = await prisma.driverFleetAssignment.findMany({
      where: { fleetPartnerId, endedAt: null },
      select: {
        id: true, assignedAt: true,
        driver: {
          select: {
            id: true, isOnline: true, isVerified: true, serviceTier: true,
            vehicleType: true, rating: true,
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { assignedAt: "desc" },
    });

    const driverIds = assignments.map((a) => a.driver.id);
    const [tripsCompleted, activeOrders] = await Promise.all([
      prisma.order.count({
        where: {
          driverProfileId: { in: driverIds },
          status: "COMPLETED",
        },
      }),
      prisma.order.count({
        where: {
          driverProfileId: { in: driverIds },
          status: { in: ["REQUESTED", "ACCEPTED", "DRIVER_EN_ROUTE", "PICKED_UP", "IN_TRANSIT"] },
        },
      }),
    ]);

    return {
      fleet,
      drivers: assignments.map((a) => ({
        assignmentId: a.id,
        assignedAt: a.assignedAt,
        driverId: a.driver.id,
        name: `${a.driver.user.firstName} ${a.driver.user.lastName}`,
        isOnline: a.driver.isOnline,
        isVerified: a.driver.isVerified,
        serviceTier: a.driver.serviceTier,
        vehicleType: a.driver.vehicleType,
        rating: a.driver.rating,
      })),
      stats: {
        totalDrivers: assignments.length,
        onlineNow: assignments.filter((a) => a.driver.isOnline).length,
        verified: assignments.filter((a) => a.driver.isVerified).length,
        tripsCompleted,
        activeOrders,
      },
    };
  });

  app.get("/merchant/overview", async (request) => {
    requireAnyRole(request.user.roles, [...MERCHANT_PARTNER_ROLES]);
    const profile = await prisma.merchantProfile.findFirst({
      where: { userId: request.user.sub },
      select: {
        id: true, businessName: true, category: true, verificationStatus: true,
        isSponsored: true, featuredRank: true, acceptsOrders: true,
        address: true, latitude: true, longitude: true,
        branches: {
          select: { id: true, name: true, address: true, isActive: true },
        },
      },
    });
    if (!profile) throw new ApiError(404, "NOT_FOUND", "Merchant profile not found.");

    const [pendingOrders, completedOrders, revenueAgg] = await Promise.all([
      prisma.order.count({
        where: {
          merchantId: profile.id,
          status: { in: ["REQUESTED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "READY_FOR_DELIVERY"] },
        },
      }),
      prisma.order.count({
        where: {
          merchantId: profile.id,
          status: "COMPLETED",
        },
      }),
      prisma.order.aggregate({
        where: {
          merchantId: profile.id,
          status: "COMPLETED",
        },
        _sum: { fareAmd: true },
      }),
    ]);

    return {
      merchant: profile,
      stats: {
        pendingOrders,
        completedOrders,
        totalRevenueAmd: revenueAgg._sum.fareAmd ?? 0,
      },
    };
  });
}
