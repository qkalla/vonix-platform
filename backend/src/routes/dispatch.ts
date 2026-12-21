import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  OrderStatus,
  OrderType,
  PaymentMethod,
  Role,
  ServiceTier,
  VehicleType,
} from "@prisma/client";
import { DRIVER_CASH_DEBT_LIMIT_AMD } from "../driverCashDebt.js";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import {
  DRIVER_DISPATCH_CHANNEL,
  publishDriverOrderCreated,
  redis,
} from "../redis.js";
import { publishOrderStatus } from "../websocket/tracking.js";
import { wakeDriverRecoveryScan } from "../scanFlags.js";
import { recordFullCardRefund } from "../merchantAcceptance.js";
import { cellFor, cellProximityRank } from "../geo/h3Index.js";
import { assertPointsInActiveServiceRegions } from "../geo/serviceAreas.js";
import { canDriverServeOrder } from "../dispatchService.js";
import { generateSupportReferenceId } from "./supportChat.js";
import { assertStaffAccess } from "../staffAccess.js";
import { requireAdminView } from "../staffRbac.js";

const optionsSchema = z.object({
  service: z.enum(["taxi", "moped", "cargo"]),
  origin: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  destination: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }).strict(),
  quoteId: z.uuid(),
  scheduledPickupAt: z.iso.datetime().optional(),
}).strict();

const adminDriverParamsSchema = z.object({
  driverProfileId: z.string().min(1).max(128),
}).strict();

const reassignSchema = z.object({
  orderId: z.string().min(1).max(128),
  driverProfileId: z.string().min(1).max(128),
  reason: z.string().trim().min(5).max(500),
}).strict();

const cashSettlementSchema = z.object({
  amountAmd: z.number().int().positive().max(1_000_000),
  verifiedReceiptReference: z.string().trim().min(6).max(200),
  verificationNote: z.string().trim().min(5).max(500),
}).strict();

const unblockSchema = z.object({
  reason: z.string().trim().min(5).max(500),
}).strict();

const orderControlSchema = z
  .object({
    action: z.enum(["hold", "resume", "cancel"]),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

const compensationSchema = z.object({
  customerId: z.string().min(1).max(128),
  amountCoins: z.number().int().positive().max(100_000),
  reason: z.string().trim().min(5).max(500),
}).strict();

const ticketCreateSchema = z.object({
  customerId: z.string().min(1).max(128),
  orderId: z.string().min(1).max(128).optional(),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(5).max(5_000),
}).strict();

const customerTicketCreateSchema = z.object({
  orderId: z.string().min(1).max(128).optional(),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(5).max(5_000),
}).strict();

const ticketUpdateSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]),
  resolution: z.string().trim().max(5_000).optional(),
}).strict().superRefine((value, context) => {
  if (value.status === "RESOLVED" && (value.resolution?.trim().length ?? 0) < 5) {
    context.addIssue({
      code: "custom",
      path: ["resolution"],
      message: "A resolution note is required to resolve a ticket.",
    });
  }
});

const activeOrderStatuses: OrderStatus[] = [
  OrderStatus.REQUESTED,
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.READY_FOR_DELIVERY,
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const DISPATCH_STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.SUPERVISOR,
] as const;

function requireAdmin(request: FastifyRequest): void {
  if (
    !request.user?.roles.some((role) =>
      (DISPATCH_STAFF_ROLES as readonly Role[]).includes(role),
    )
  ) {
    throw new ApiError(403, "FORBIDDEN", "Administrator access is required.");
  }
}

function haversineDistanceMeters(
  first: { latitude: number; longitude: number },
  second: { latitude: number; longitude: number },
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const arc =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

function requireAuthenticatedAdminId(request: FastifyRequest): string {
  requireAdmin(request);
  return request.user.sub;
}

export async function dispatchRoutes(app: FastifyInstance): Promise<void> {
  const requireDispatchAdminAccess = async (request: FastifyRequest) => {
    await app.authenticate(request);
    await assertStaffAccess(request, {
      requireStaffProfile: true,
      enforceNetworkForSuperAdmin: true,
    });
    requireAdminView(request);
    requireAdmin(request);
  };

  app.get("/state-duty/monthly", { preHandler: requireDispatchAdminAccess }, async (request) => {
    requireAdmin(request);
    const period = z.object({
      year: z.coerce.number().int().min(2020).max(2200),
      month: z.coerce.number().int().min(1).max(12),
    }).strict().parse(request.query);
    const startsAt = new Date(Date.UTC(period.year, period.month - 1, 1));
    const endsAt = new Date(Date.UTC(period.year, period.month, 1));
    const rows = await prisma.orderFinancials.groupBy({
      by: ["paymentMethod"],
      where: { createdAt: { gte: startsAt, lt: endsAt } },
      _sum: {
        grossFare: true,
        platformCommission: true,
        stateDutyFee: true,
        paymentGatewayFee: true,
      },
      _count: { _all: true },
    });
    const totals = rows.reduce(
      (result, row) => ({
        transactions: result.transactions + row._count._all,
        grossFareAmd: result.grossFareAmd + (row._sum.grossFare ?? 0),
        platformCommissionAmd:
          result.platformCommissionAmd + (row._sum.platformCommission ?? 0),
        stateDutyFeeAmd: result.stateDutyFeeAmd + (row._sum.stateDutyFee ?? 0),
        paymentGatewayFeeAmd:
          result.paymentGatewayFeeAmd + (row._sum.paymentGatewayFee ?? 0),
      }),
      {
        transactions: 0,
        grossFareAmd: 0,
        platformCommissionAmd: 0,
        stateDutyFeeAmd: 0,
        paymentGatewayFeeAmd: 0,
      },
    );
    return {
      period: `${period.year}-${String(period.month).padStart(2, "0")}`,
      reportingBasis: "VONIX_PLATFORM_COMMISSION_ONLY",
      filingStatus: "NOT_FILED_WITH_SRC",
      totals,
      byPaymentMethod: rows.map((row) => ({
        paymentMethod: row.paymentMethod,
        transactions: row._count._all,
        platformCommissionAmd: row._sum.platformCommission ?? 0,
        stateDutyFeeAmd: row._sum.stateDutyFee ?? 0,
        paymentGatewayFeeAmd: row._sum.paymentGatewayFee ?? 0,
      })),
    };
  });

  app.post("/options", async (request) => {
    const input = optionsSchema.parse(request.body);
    const quoteData = await redis.get(`route:quote:${input.quoteId}`);
    if (!quoteData) {
      throw new ApiError(
        409,
        "QUOTE_EXPIRED",
        "This fare quote expired. Recalculate the fare and try again.",
      );
    }
    let quote: unknown;
    try {
      quote = JSON.parse(quoteData) as unknown;
    } catch {
      await redis.del(`route:quote:${input.quoteId}`);
      throw new ApiError(502, "INVALID_QUOTE", "The fare quote is invalid.");
    }
    if (
      !isRecord(quote) ||
      !("service" in quote) ||
      quote.service !== input.service ||
      !isRecord(quote.origin) ||
      !isRecord(quote.destination)
    ) {
      throw new ApiError(409, "QUOTE_MISMATCH", "The quote does not match this search.");
    }
    if (
      quote.origin.lat !== input.origin.lat ||
      quote.origin.lng !== input.origin.lng ||
      quote.destination.lat !== input.destination.lat ||
      quote.destination.lng !== input.destination.lng ||
      quote.scheduledPickupAt !== input.scheduledPickupAt
    ) {
      throw new ApiError(409, "QUOTE_MISMATCH", "The quote does not match this search.");
    }
    assertPointsInActiveServiceRegions([input.origin, input.destination]);

    if (
      typeof quote.fareAmd !== "number" ||
      !Number.isSafeInteger(quote.fareAmd) ||
      quote.fareAmd <= 0 ||
      typeof quote.etaMinutes !== "number" ||
      !Number.isSafeInteger(quote.etaMinutes)
    ) {
      throw new ApiError(502, "INVALID_QUOTE", "The fare quote is invalid.");
    }

    const now = new Date();
    const dispatchService = quote.dispatchCapacity === "cargo"
      ? "cargo"
      : input.service;
    const latitudeDelta = 15_000 / 111_000;
    const longitudeDelta =
      15_000 /
      (111_000 * Math.max(Math.cos((input.origin.lat * Math.PI) / 180), 0.2));
    const driverFilter = dispatchService === "taxi"
      ? {
          vehicleType: VehicleType.CAR,
          serviceTier: {
            in: quote.rideClass === "comfort" ||
              quote.rideClass === "comfort_plus" ||
              quote.rideClass === "electro"
              ? [ServiceTier.COMFORT]
              : quote.rideClass === "multi_place" ||
                  quote.rideClass === "business"
                ? [ServiceTier.BUSINESS]
                : [ServiceTier.START],
          },
          user: { roles: { has: Role.RIDE_DRIVER } },
        }
      : dispatchService === "cargo"
        ? {
            vehicleType: { in: [VehicleType.VAN, VehicleType.SPRINTER, VehicleType.TRUCK] },
            serviceTier: ServiceTier.CARGO,
            user: { roles: { has: Role.CARGO_DRIVER } },
          }
        : {
            vehicleType: { in: [VehicleType.MOPED, VehicleType.MOTORCYCLE] },
            serviceTier: {
              in: [
                ServiceTier.MOPED_EXPRESS,
                ServiceTier.FOOD_DELIVERY,
                ServiceTier.GROCERY,
                ServiceTier.PHARMACY,
              ],
            },
            user: { roles: { has: Role.MOPED_COURIER } },
          };
    const driverCandidates = await prisma.driverProfile.findMany({
      where: {
        ...driverFilter,
        isOnline: true,
        isVerified: true,
        verificationStatus: "VERIFIED",
        latitude: {
          gte: input.origin.lat - latitudeDelta,
          lte: input.origin.lat + latitudeDelta,
        },
        longitude: {
          gte: input.origin.lng - longitudeDelta,
          lte: input.origin.lng + longitudeDelta,
        },
        cashDebtAmd: { lt: DRIVER_CASH_DEBT_LIMIT_AMD },
        OR: [
          { dispatchBlockedUntil: null },
          { dispatchBlockedUntil: { lte: now } },
        ],
        activeOrders: { none: { status: { in: activeOrderStatuses } } },
      },
      select: {
        id: true,
        vehicleType: true,
        latitude: true,
        longitude: true,
        rating: true,
        user: { select: { firstName: true, lastName: true } },
      },
      take: 100,
    });

    const pickup = {
      latitude: input.origin.lat,
      longitude: input.origin.lng,
    };
    const originCell = cellFor(pickup.latitude, pickup.longitude);
    const options = driverCandidates
      .map((driver) => {
        if (
          driver.latitude === null ||
          driver.longitude === null ||
          !driver.vehicleType
        ) {
          return null;
        }
        const distanceMeters = haversineDistanceMeters(
          {
            latitude: Number(driver.latitude),
            longitude: Number(driver.longitude),
          },
          pickup,
        );
        if (distanceMeters > 15_000) return null;
        const estimatedArrivalMinutes = Math.max(
          1,
          Math.ceil((distanceMeters * 1.35) / (20_000 / 60)),
        );
        return {
          id: driver.id,
          h3Rank: cellProximityRank(
            originCell,
            cellFor(Number(driver.latitude), Number(driver.longitude)),
          ),
          driverName: `${driver.user.firstName} ${driver.user.lastName.slice(0, 1)}.`,
          smoothRidePercent: Math.max(
            0,
            Math.min(100, Math.round((Number(driver.rating) / 5) * 100)),
          ),
          vehicle: driver.vehicleType.replaceAll("_", " "),
          etaMinutes: estimatedArrivalMinutes,
          fareAmd: quote.fareAmd,
        };
      })
      .filter((option) => option !== null)
      .sort(
        (first, second) =>
          first.h3Rank - second.h3Rank ||
          first.etaMinutes - second.etaMinutes,
      );

    return { options };
  });

  app.get("/tickets", { preHandler: app.authenticate }, async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CUSTOMER_ACCESS_REQUIRED", "Customer access is required.");
    }
    const tickets = await prisma.supportTicket.findMany({
      where: { customerId: request.user.sub },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        orderId: true,
        subject: true,
        message: true,
        status: true,
        resolution: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { tickets };
  });

  app.post("/tickets", { preHandler: app.authenticate }, async (request) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CUSTOMER_ACCESS_REQUIRED", "Customer access is required.");
    }
    const input = customerTicketCreateSchema.parse(request.body);
    if (input.orderId) {
      const order = await prisma.order.findUnique({
        where: { id: input.orderId },
        select: { id: true, customerId: true },
      });
      if (!order || order.customerId !== request.user.sub) {
        throw new ApiError(404, "ORDER_NOT_FOUND", "The order was not found.");
      }
    }
    return prisma.supportTicket.create({
      data: {
        referenceId: await generateSupportReferenceId(),
        customerId: request.user.sub,
        orderId: input.orderId ?? null,
        subject: input.subject,
        message: input.message,
      },
      select: {
        id: true,
        orderId: true,
        subject: true,
        message: true,
        status: true,
        createdAt: true,
      },
    });
  });

  app.get("/cargo/availability", { preHandler: app.authenticate }, async (request) => {
    const input = z
      .object({
        lat: z.coerce.number().finite().min(-90).max(90),
        lng: z.coerce.number().finite().min(-180).max(180),
      })
      .strict()
      .parse(request.query);

    const now = new Date();
    const latitudeDelta = 15_000 / 111_000;
    const longitudeDelta =
      15_000 /
      (111_000 * Math.max(Math.cos((input.lat * Math.PI) / 180), 0.2));

    const driverCandidates = await prisma.driverProfile.findMany({
      where: {
        vehicleType: {
          in: [VehicleType.VAN, VehicleType.SPRINTER, VehicleType.TRUCK],
        },
        serviceTier: ServiceTier.CARGO,
        user: { roles: { has: Role.CARGO_DRIVER } },
        isOnline: true,
        isVerified: true,
        verificationStatus: "VERIFIED",
        latitude: {
          gte: input.lat - latitudeDelta,
          lte: input.lat + latitudeDelta,
        },
        longitude: {
          gte: input.lng - longitudeDelta,
          lte: input.lng + longitudeDelta,
        },
        cashDebtAmd: { lt: DRIVER_CASH_DEBT_LIMIT_AMD },
        OR: [
          { dispatchBlockedUntil: null },
          { dispatchBlockedUntil: { lte: now } },
        ],
        activeOrders: { none: { status: { in: activeOrderStatuses } } },
      },
      select: {
        id: true,
        latitude: true,
        longitude: true,
      },
    });

    const availableCargoDrivers = driverCandidates.length;

    let nearestEtaMinutes: number | undefined;
    if (availableCargoDrivers > 0) {
      const distances = driverCandidates.map((d) => {
        const lat = Number(d.latitude!);
        const lng = Number(d.longitude!);
        const latDelta = ((input.lat - lat) * Math.PI) / 180;
        const lngDelta = ((input.lng - lng) * Math.PI) / 180;
        const value =
          Math.sin(latDelta / 2) ** 2 +
          Math.cos((input.lat * Math.PI) / 180) *
            Math.cos((lat * Math.PI) / 180) *
            Math.sin(lngDelta / 2) ** 2;
        return Math.round(
          6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)),
        );
      });
      const nearestMeters = Math.min(...distances);
      // Estimate ETA at ~20 km/h average city speed with a 1.35 detour factor
      nearestEtaMinutes = Math.max(1, Math.ceil((nearestMeters * 1.35) / (20_000 / 60)));
    }

    return {
      availableCargoDrivers,
      nearestEtaMinutes,
    };
  });

  app.get("/admin/overview", { preHandler: requireDispatchAdminAccess }, async (request) => {
    requireAdmin(request);
    const [orders, drivers, merchants] = await Promise.all([
      prisma.order.findMany({
        where: { status: { in: activeOrderStatuses } },
        select: {
          id: true,
          type: true,
          serviceTier: true,
          status: true,
          isOnHold: true,
          paymentMethod: true,
          fareAmd: true,
          pickupLabel: true,
          pickupLatitude: true,
          pickupLongitude: true,
          dropoffLabel: true,
          dropoffLatitude: true,
          dropoffLongitude: true,
          createdAt: true,
          driver: {
            select: {
              id: true,
              latitude: true,
              longitude: true,
              vehicleType: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
          customer: { select: { id: true, firstName: true, lastName: true } },
          merchant: { select: { id: true, businessName: true, acceptsOrders: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      prisma.driverProfile.findMany({
        where: { isOnline: true },
        select: {
          id: true,
          vehicleType: true,
          serviceTier: true,
          latitude: true,
          longitude: true,
          cashDebtAmd: true,
          isVerified: true,
          dispatchBlockedUntil: true,
          user: { select: { firstName: true, lastName: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 500,
      }),
      prisma.merchantProfile.findMany({
        where: { acceptsOrders: true },
        select: {
          id: true,
          businessName: true,
          category: true,
          branches: {
            where: { isActive: true },
            select: { id: true, latitude: true, longitude: true, address: true },
            take: 20,
          },
        },
        take: 500,
      }),
    ]);
    return { orders, drivers, merchants, generatedAt: new Date().toISOString() };
  });

  app.get("/admin/options", { preHandler: requireDispatchAdminAccess }, async (request) => {
    requireAdmin(request);
    return {
      services: Object.values(OrderType),
      orderStatuses: Object.values(OrderStatus),
      cashDebtLimitAmd: DRIVER_CASH_DEBT_LIMIT_AMD,
      supportsVerifiedManualCashSettlement: true,
      paymentProviderConfigured: false,
      bankTransfersAutomated: false,
    };
  });

  app.post("/admin/orders/reassign", { preHandler: requireDispatchAdminAccess }, async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const input = reassignSchema.parse(request.body);
    const now = new Date();

    const outcome = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "Order" WHERE "id" = ${input.orderId} FOR UPDATE
      `;
      const order = await transaction.order.findUnique({
        where: { id: input.orderId },
        include: {
          items: {
            select: {
              quantity: true,
              catalogItem: {
                select: {
                  weightGrams: true,
                  lengthCm: true,
                  widthCm: true,
                  heightCm: true,
                },
              },
            },
          },
        },
      });
      if (!order || !activeOrderStatuses.includes(order.status)) {
        throw new ApiError(409, "ORDER_NOT_REASSIGNABLE", "The order is no longer active.");
      }

      const driver = await transaction.driverProfile.findUnique({
        where: { id: input.driverProfileId },
        include: {
          user: {
            select: {
              firstName: true,
              lastName: true,
              roles: true,
              outstandingDebtAmd: true,
              creditLimitAmd: true,
              debtBlocked: true,
            },
          },
          activeOrders: {
            where: {
              status: { in: activeOrderStatuses },
              id: { not: order.id },
            },
            select: { id: true },
            take: 1,
          },
        },
      });
      if (
        !driver ||
        !driver.isOnline ||
        !driver.isVerified ||
        driver.verificationStatus !== "VERIFIED" ||
        driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD ||
        driver.user.debtBlocked ||
        driver.user.outstandingDebtAmd >= driver.user.creditLimitAmd ||
        (driver.dispatchBlockedUntil !== null && driver.dispatchBlockedUntil > now) ||
        driver.activeOrders.length > 0 ||
        !canDriverServeOrder(
          {
            roles: driver.user.roles,
            vehicleType: driver.vehicleType,
            serviceTier: driver.serviceTier,
          },
          order,
        )
      ) {
        throw new ApiError(409, "DRIVER_NOT_ELIGIBLE", "The selected driver cannot accept this order.");
      }

      const previousDriver = order.driverProfileId
        ? await transaction.driverProfile.findUnique({
            where: { id: order.driverProfileId },
            select: { userId: true },
          })
        : null;
      const assigned = await transaction.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          driverProfileId: order.driverProfileId,
        },
        data: {
          driverProfileId: driver.id,
          status: order.status === OrderStatus.REQUESTED
            ? OrderStatus.ACCEPTED
            : order.status,
          isQueued: false,
        },
      });
      if (assigned.count !== 1) {
        throw new ApiError(409, "ORDER_CHANGED", "The order changed while it was being reassigned.");
      }
      const status = order.status === OrderStatus.REQUESTED
        ? OrderStatus.ACCEPTED
        : order.status;
      await transaction.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: "ORDER_REASSIGNED",
          targetType: "ORDER",
          targetId: order.id,
          details: {
            fromDriverProfileId: order.driverProfileId,
            toDriverProfileId: driver.id,
            reason: input.reason,
          },
        },
      });
      return {
        orderId: order.id,
        status,
        driverProfileId: driver.id,
        previousDriverUserId: previousDriver?.userId ?? null,
        driverUserId: driver.userId,
      };
    });

    await Promise.all([
      ...(outcome.previousDriverUserId &&
      outcome.previousDriverUserId !== outcome.driverUserId
        ? [redis.del(`tracking:assignment:${outcome.previousDriverUserId}:${outcome.orderId}`)]
        : []),
      redis.set(
        `tracking:assignment:${outcome.driverUserId}:${outcome.orderId}`,
        outcome.driverProfileId,
        "EX",
        24 * 60 * 60,
      ),
      publishDriverOrderCreated(outcome.orderId),
      publishOrderStatus(outcome.orderId, outcome.status),
    ]);
    wakeDriverRecoveryScan();
    return {
      orderId: outcome.orderId,
      status: outcome.status,
      driverProfileId: outcome.driverProfileId,
    };
  });

  /**
   * VONIX OPS live order control — Hold / Resume / Cancel.
   *
   * State rules:
   *  - hold/resume: any active order (REQUESTED … IN_TRANSIT).
   *  - cancel: any active order EXCEPT IN_TRANSIT — an order already out
   *    for delivery can never be cancelled mid-transit (409
   *    CANNOT_CANCEL_IN_DELIVERY). Card orders are refunded in full via
   *    PENDING_PROVIDER OrderItemRefund rows.
   * Every action is audited and broadcast over the order-status channel so
   * the consumer app, merchant dashboard and driver app update live.
   */
  app.post("/admin/orders/:orderId/control", { preHandler: requireDispatchAdminAccess }, async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const { orderId } = z
      .object({ orderId: z.string().min(1).max(128) })
      .strict()
      .parse(request.params);
    const input = orderControlSchema.parse(request.body ?? {});

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        isOnHold: true,
        paymentMethod: true,
        fareAmd: true,
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (!activeOrderStatuses.includes(order.status)) {
      throw new ApiError(
        409,
        "ORDER_NOT_ACTIVE",
        "Only active orders can be held or cancelled.",
      );
    }
    if (input.action === "cancel" && order.status === OrderStatus.IN_TRANSIT) {
      throw new ApiError(
        409,
        "CANNOT_CANCEL_IN_DELIVERY",
        "An order already out for delivery can only be placed on hold.",
      );
    }

    const auditAction =
      input.action === "hold"
        ? "ORDER_HELD"
        : input.action === "resume"
          ? "ORDER_RESUMED"
          : "ORDER_CANCELLED";

    if (input.action === "cancel") {
      await prisma.$transaction(async (tx) => {
        const updated = await tx.order.updateMany({
          where: { id: order.id, status: order.status },
          data: { status: OrderStatus.CANCELLED, isOnHold: false },
        });
        if (updated.count !== 1) {
          throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were updating it.");
        }
        if (order.paymentMethod === PaymentMethod.CARD) {
          await recordFullCardRefund(tx, order.id, order.fareAmd);
        }
        await tx.dispatchAdminAudit.create({
          data: {
            adminUserId,
            action: auditAction,
            targetType: "ORDER",
            targetId: order.id,
            details: { reason: input.reason, previousStatus: order.status },
          },
        });
      });
    } else {
      const nextHold = input.action === "hold";
      if (order.isOnHold !== nextHold) {
        const updated = await prisma.order.updateMany({
          where: { id: order.id, status: order.status, isOnHold: order.isOnHold },
          data: { isOnHold: nextHold },
        });
        if (updated.count !== 1) {
          throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were updating it.");
        }
      }
      await prisma.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: auditAction,
          targetType: "ORDER",
          targetId: order.id,
          details: { reason: input.reason, previousStatus: order.status },
        },
      });
    }

    await publishOrderStatus(
      order.id,
      input.action === "cancel" ? OrderStatus.CANCELLED : order.status,
      new Date(),
      undefined,
      { controlReason: input.reason, controlAction: input.action },
    );
    return {
      orderId: order.id,
      action: input.action,
      status: input.action === "cancel" ? OrderStatus.CANCELLED : order.status,
      isOnHold: input.action === "hold" ? true : input.action === "resume" ? false : false,
    };
  });

  app.post(
    "/admin/drivers/:driverProfileId/cash-settlements",
    { preHandler: requireDispatchAdminAccess },
    async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const { driverProfileId } = adminDriverParamsSchema.parse(request.params);
    const input = cashSettlementSchema.parse(request.body);
    const result = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "DriverProfile" WHERE "id" = ${driverProfileId} FOR UPDATE
      `;
      const duplicate = await transaction.driverWalletEntry.findUnique({
        where: { externalReference: input.verifiedReceiptReference },
      });
      if (duplicate) {
        throw new ApiError(409, "PAYMENT_REFERENCE_REUSED", "This receipt reference has already been processed.");
      }
      const wallet = await transaction.driverWallet.upsert({
        where: { driverProfileId },
        create: { driverProfileId },
        update: {},
        select: { cashDebtAmd: true },
      });
      if (input.amountAmd > wallet.cashDebtAmd) {
        throw new ApiError(409, "PAYMENT_EXCEEDS_DEBT", "The verified settlement exceeds the outstanding cash debt.");
      }
      const cashDebtAmd = wallet.cashDebtAmd - input.amountAmd;
      await transaction.driverWallet.update({
        where: { driverProfileId },
        data: { cashDebtAmd },
      });
      const profile = await transaction.driverProfile.update({
        where: { id: driverProfileId },
        data: { cashDebtAmd },
        select: { isOnline: true, dispatchBlockedUntil: true },
      });
      await transaction.driverWalletEntry.create({
        data: {
          driverProfileId,
          type: "CASH_DEBT_SETTLEMENT",
          amountAmd: input.amountAmd,
          balanceAfterAmd: cashDebtAmd,
          externalReference: input.verifiedReceiptReference,
        },
      });
      await transaction.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: "DRIVER_CASH_DEBT_SETTLED",
          targetType: "DRIVER",
          targetId: driverProfileId,
          details: {
            amountAmd: input.amountAmd,
            verifiedReceiptReference: input.verifiedReceiptReference,
            verificationNote: input.verificationNote,
            cashDebtAmd,
          },
        },
      });
      return {
        cashDebtAmd,
        isOnline: profile.isOnline,
        dispatchBlockedUntil: profile.dispatchBlockedUntil,
        canReceiveDispatch:
          cashDebtAmd < DRIVER_CASH_DEBT_LIMIT_AMD &&
          profile.isOnline &&
          (profile.dispatchBlockedUntil === null || profile.dispatchBlockedUntil <= new Date()),
      };
    });
    await redis.publish(
      DRIVER_DISPATCH_CHANNEL,
      JSON.stringify({
        type: "driver.cash_settlement_processed",
        driverProfileId,
      }),
    );
    return result;
    },
  );

  app.post(
    "/admin/drivers/:driverProfileId/unblock",
    { preHandler: requireDispatchAdminAccess },
    async (request) => {
      const adminUserId = requireAuthenticatedAdminId(request);
      const { driverProfileId } = adminDriverParamsSchema.parse(request.params);
      const input = unblockSchema.parse(request.body);
      const driver = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`
          SELECT "id" FROM "DriverProfile" WHERE "id" = ${driverProfileId} FOR UPDATE
        `;
        const existing = await transaction.driverProfile.findUnique({
          where: { id: driverProfileId },
          select: { cashDebtAmd: true, isOnline: true },
        });
        if (!existing) {
          throw new ApiError(404, "DRIVER_NOT_FOUND", "The driver was not found.");
        }
        if (existing.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
          throw new ApiError(
            409,
            "CASH_SETTLEMENT_REQUIRED",
            "Cash debt must be settled before dispatch can be restored.",
          );
        }
        const updated = await transaction.driverProfile.update({
          where: { id: driverProfileId },
          data: { dispatchBlockedUntil: null },
          select: { isOnline: true, dispatchBlockedUntil: true },
        });
        await transaction.dispatchAdminAudit.create({
          data: {
            adminUserId,
            action: "DRIVER_DISPATCH_UNBLOCKED",
            targetType: "DRIVER",
            targetId: driverProfileId,
            details: { reason: input.reason, cashDebtAmd: existing.cashDebtAmd },
          },
        });
        return {
          ...updated,
          cashDebtAmd: existing.cashDebtAmd,
          canReceiveDispatch: updated.isOnline,
        };
      });
      await redis.publish(
        DRIVER_DISPATCH_CHANNEL,
        JSON.stringify({
          type: "driver.dispatch_unblocked",
          driverProfileId,
        }),
      );
      return driver;
    },
  );

  app.post("/admin/customers/compensation", { preHandler: requireDispatchAdminAccess }, async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const input = compensationSchema.parse(request.body);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000);
    const entry = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "User" WHERE "id" = ${input.customerId} FOR UPDATE
      `;
      const user = await transaction.user.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      if (!user) {
        throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
      }
      await transaction.vonixCoinWallet.upsert({
        where: { userId: input.customerId },
        create: {
          userId: input.customerId,
          balanceCoins: input.amountCoins,
          lastActivityAt: new Date(),
        },
        update: {
          balanceCoins: { increment: input.amountCoins },
          lastActivityAt: new Date(),
        },
      });
      const created = await transaction.vonixCoinEntry.create({
        data: {
          userId: input.customerId,
          type: "EARN",
          amount: input.amountCoins,
          remainingCoins: input.amountCoins,
          expiresAt,
        },
      });
      await transaction.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: "CUSTOMER_COMPENSATION_CREDITED",
          targetType: "CUSTOMER",
          targetId: input.customerId,
          details: {
            amountCoins: input.amountCoins,
            reason: input.reason,
            coinEntryId: created.id,
            expiresAt: expiresAt.toISOString(),
          },
        },
      });
      return created;
    });
    return { id: entry.id, customerId: entry.userId, amountCoins: entry.amount, expiresAt: entry.expiresAt };
  });

  app.get("/admin/tickets", { preHandler: requireDispatchAdminAccess }, async (request) => {
    requireAdmin(request);
    const query = z.object({
      status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional(),
      cursor: z.string().min(1).max(128).optional(),
    }).strict().parse(request.query);
    const tickets = await prisma.supportTicket.findMany({
      ...(query.status ? { where: { status: query.status } } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(query.cursor
        ? { cursor: { id: query.cursor }, skip: 1 }
        : {}),
      take: 100,
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, phone: true } },
        order: { select: { id: true, status: true, type: true } },
      },
    });
    return { tickets, nextCursor: tickets.length === 100 ? tickets.at(-1)?.id ?? null : null };
  });

  app.post("/admin/tickets", { preHandler: requireDispatchAdminAccess }, async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const input = ticketCreateSchema.parse(request.body);
    const ticket = await prisma.$transaction(async (transaction) => {
      const customer = await transaction.user.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      if (!customer) {
        throw new ApiError(404, "CUSTOMER_NOT_FOUND", "The customer was not found.");
      }
      if (input.orderId) {
        const order = await transaction.order.findUnique({
          where: { id: input.orderId },
          select: { id: true, customerId: true },
        });
        if (!order || order.customerId !== input.customerId) {
          throw new ApiError(404, "ORDER_NOT_FOUND", "The customer's order was not found.");
        }
      }
      const created = await transaction.supportTicket.create({
        data: {
          referenceId: await generateSupportReferenceId(),
          customerId: input.customerId,
          orderId: input.orderId ?? null,
          subject: input.subject,
          message: input.message,
        },
      });
      await transaction.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: "SUPPORT_TICKET_CREATED",
          targetType: "SUPPORT_TICKET",
          targetId: created.id,
          details: { customerId: input.customerId, orderId: input.orderId ?? null },
        },
      });
      return created;
    });
    return ticket;
  });

  app.patch("/admin/tickets/:ticketId", { preHandler: requireDispatchAdminAccess }, async (request) => {
    const adminUserId = requireAuthenticatedAdminId(request);
    const { ticketId } = z.object({ ticketId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = ticketUpdateSchema.parse(request.body);
    const ticket = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: input.status,
          ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
        },
      });
      await transaction.dispatchAdminAudit.create({
        data: {
          adminUserId,
          action: "SUPPORT_TICKET_UPDATED",
          targetType: "SUPPORT_TICKET",
          targetId: ticketId,
          details: { status: input.status, resolution: input.resolution ?? null },
        },
      });
      return updated;
    });
    return ticket;
  });
}
