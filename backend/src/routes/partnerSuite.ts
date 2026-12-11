import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { OrderStatus, OrderType, Prisma, Role } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { requireIdempotencyKey } from "../idempotency.js";
import { generateSupportReferenceId } from "./supportChat.js";
import { DRIVER_ROLES, MERCHANT_ROLES, requireAnyRole } from "../accessControl.js";
import { hashSecret, verifySecret } from "../security.js";
import { assertDeletionAllowed } from "../accountLifecycle.js";
import { decryptPII, encryptPII } from "../fieldCrypto.js";
import { detectYerevanDistrict } from "../yerevanDistricts.js";

const PAYOUT_METHODS = ["arca", "visa", "idram", "telcell", "bank"] as const;
const STORE_STATUSES = ["open", "busy", "paused", "closed"] as const;
const PROMOTION_TYPES = [
  "percent",
  "fixed",
  "free_delivery",
  "promo_code",
  "bogo",
] as const;
const STAFF_ROLES = ["owner", "manager", "kitchen", "picker"] as const;

export const payoutSchema = z
  .object({
    amountAmd: z.number().int().min(500).max(1_000_000),
    method: z.enum(PAYOUT_METHODS),
    destination: z.string().trim().min(3).max(200),
  })
  .strict();

export const promotionSchema = z
  .object({
    type: z.enum(PROMOTION_TYPES),
    valuePercent: z.number().int().min(1).max(90).optional(),
    valueAmd: z.number().int().min(100).max(100_000).optional(),
    code: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_-]{3,20}$/)
      .optional(),
    description: z.string().trim().max(200).optional(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime().optional(),
    budgetCapAmd: z.number().int().min(0).max(10_000_000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === "percent" && value.valuePercent === undefined) {
      ctx.addIssue({ code: "custom", message: "valuePercent is required for percent promotions." });
    }
    if ((value.type === "fixed" || value.type === "free_delivery") && value.valueAmd === undefined && value.type === "fixed") {
      ctx.addIssue({ code: "custom", message: "valueAmd is required for fixed promotions." });
    }
    if (value.type === "promo_code" && !value.code) {
      ctx.addIssue({ code: "custom", message: "code is required for promo_code promotions." });
    }
    if (value.endsAt && Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      ctx.addIssue({ code: "custom", message: "endsAt must be after startsAt." });
    }
  });

export const promotionPatchSchema = z
  .object({
    isActive: z.boolean().optional(),
    sponsored: z.boolean().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const reviewReplySchema = z
  .object({ reply: z.string().trim().min(1).max(1000) })
  .strict();

export const storeSettingsSchema = z
  .object({
    status: z.enum(STORE_STATUSES).optional(),
    busyPrepMinutes: z.number().int().min(5).max(120).optional(),
    defaultPrepMinutes: z.number().int().min(5).max(120).optional(),
    minOrderAmd: z.number().int().min(0).max(100_000).optional(),
    operatingHours: z
      .record(
        z.string(),
        z.object({
          open: z.string().regex(/^\d{2}:\d{2}$/),
          close: z.string().regex(/^\d{2}:\d{2}$/),
        }),
      )
      .optional(),
    holidayClosed: z.boolean().optional(),
    // Merchant profile (Uber Eats / Yandex Eats standard storefront data).
    ownerFullName: z.string().trim().min(2).max(120).nullable().optional(),
    ownerIdNumber: z.string().trim().min(3).max(40).nullable().optional(),
    legalName: z.string().trim().min(2).max(160).nullable().optional(),
    storePhone: z.string().trim().min(5).max(32).nullable().optional(),
    managerPhone: z.string().trim().min(5).max(32).nullable().optional(),
    businessEmail: z.string().trim().email().max(160).nullable().optional(),
    logoUrl: z.string().trim().url().max(1000).nullable().optional(),
    coverImageUrl: z.string().trim().url().max(1000).nullable().optional(),
    averagePrepMinutes: z.number().int().min(5).max(180).nullable().optional(),
  })
  .strict();

export const staffSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    role: z.enum(STAFF_ROLES),
    pin: z.string().regex(/^\d{4}$/).optional(),
  })
  .strict();

export const deleteAccountSchema = z
  .object({ password: z.string().min(1).max(200) })
  .strict();

/**
 * Delivery-zone editor payload shared by partner self-service and VONIX OPS.
 * `deliveryZonePolygon` is a GeoJSON Polygon (lng/lat coordinate order); when
 * present it supersedes the radius. `deliveryFeeTiers` is an ascending array
 * of `{ maxKm, feeAmd }` bands.
 */
const geojsonPolygonSchema = z.object({
  type: z.literal("Polygon"),
  coordinates: z
    .array(
      z
        .array(
          z.tuple([
            z.number().finite().min(-180).max(180),
            z.number().finite().min(-90).max(90),
          ]),
        )
        .min(4),
    )
    .min(1),
});

export const deliveryZoneSchema = z
  .object({
    branchId: z.string().cuid().optional(),
    deliveryRadiusKm: z.number().min(1).max(25).default(5),
    deliveryZonePolygon: geojsonPolygonSchema.nullable().optional(),
    deliveryFeeTiers: z
      .array(
        z
          .object({
            maxKm: z.number().positive().max(50),
            feeAmd: z.number().int().min(0).max(100_000),
          })
          .strict(),
      )
      .max(10)
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const tiers = value.deliveryFeeTiers;
    if (tiers && tiers.length > 1) {
      for (let i = 1; i < tiers.length; i += 1) {
        if (tiers[i]!.maxKm <= tiers[i - 1]!.maxKm) {
          ctx.addIssue({
            code: "custom",
            path: ["deliveryFeeTiers", i, "maxKm"],
            message: "Fee tiers must be in ascending maxKm order.",
          });
        }
      }
    }
  });

type AuthedUser = { sub: string; roles: Role[] };

async function requireDriverProfile(user: AuthedUser) {
  requireAnyRole(user.roles, DRIVER_ROLES, "Driver access is required.");
  const driver = await prisma.driverProfile.findUnique({
    where: { userId: user.sub },
    select: { id: true, isVerified: true, isOnline: true },
  });
  if (!driver) {
    throw new ApiError(404, "DRIVER_NOT_FOUND", "Driver profile not found.");
  }
  return driver;
}

async function requireMerchantProfile(user: AuthedUser) {
  requireAnyRole(user.roles, MERCHANT_ROLES, "Merchant access is required.");
  const merchant = await prisma.merchantProfile.findUnique({
    where: { userId: user.sub },
    select: {
      id: true,
      businessName: true,
      category: true,
      storeSettings: true,
      address: true,
      latitude: true,
      longitude: true,
    },
  });
  if (!merchant) {
    throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
  }
  return merchant;
}

function hashPin(pin: string): string {
  return createHash("sha256").update(`vonix-staff:${pin}`).digest("hex");
}

const ACTIVE_ORDER_STATUSES = [
  OrderStatus.REQUESTED,
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.READY_FOR_DELIVERY,
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
] as const;

export async function partnerBenchmarksRoutes(app: FastifyInstance): Promise<void> {
  app.get("/benchmarks", async () => {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [rideStats, mopedStats, cargoStats, storeStats] = await Promise.all([
      prisma.order.aggregate({
        where: { type: OrderType.RIDE, status: OrderStatus.COMPLETED, createdAt: { gte: since } },
        _avg: { fareAmd: true },
        _count: true,
      }),
      prisma.order.aggregate({
        where: { type: OrderType.EXPRESS_MOPED, status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] }, createdAt: { gte: since } },
        _avg: { fareAmd: true },
        _count: true,
      }),
      prisma.order.aggregate({
        where: { type: OrderType.CARGO, status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] }, createdAt: { gte: since } },
        _avg: { fareAmd: true },
        _count: true,
      }),
      prisma.orderItem.aggregate({
        where: { order: { status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] }, createdAt: { gte: since }, type: { not: OrderType.RIDE } } },
        _sum: { unitPriceAmd: true },
        _count: true,
      }),
    ]);
    const avg = (value: number | null | undefined) =>
      value === null || value === undefined ? null : Math.round(value);
    const weekCount = (count: number) => Math.round((count / 30) * 7 * 10) / 10;
    return {
      benchmarks: {
        ride_driver: {
          avgTripFareAmd: avg(rideStats._avg.fareAmd),
          tripsPerWeek: weekCount(rideStats._count),
          launchCommissionPercent: 0,
        },
        cargo_driver: {
          avgTripFareAmd: avg(cargoStats._avg.fareAmd),
          tripsPerWeek: weekCount(cargoStats._count),
          launchCommissionPercent: 0,
        },
        moped_courier: {
          avgTripFareAmd: avg(mopedStats._avg.fareAmd),
          tripsPerWeek: weekCount(mopedStats._count),
          launchCommissionPercent: 0,
        },
        restaurant: {
          avgOrderValueAmd: avg(
            storeStats._count > 0
              ? (storeStats._sum.unitPriceAmd ?? 0) / storeStats._count
              : null,
          ),
          ordersPerWeek: null,
          launchCommissionPercent: 0,
        },
        grocery_store: {
          avgOrderValueAmd: avg(
            storeStats._count > 0
              ? (storeStats._sum.unitPriceAmd ?? 0) / storeStats._count
              : null,
          ),
          ordersPerWeek: null,
          launchCommissionPercent: 0,
        },
        retail_shop: {
          avgOrderValueAmd: avg(
            storeStats._count > 0
              ? (storeStats._sum.unitPriceAmd ?? 0) / storeStats._count
              : null,
          ),
          ordersPerWeek: null,
          launchCommissionPercent: 0,
        },
      },
    };
  });
}

export async function driverSuiteRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/demand-zones", async (request) => {
    const driver = await requireDriverProfile(request.user);
    const zones = await prisma.pricingZone.findMany({
      where: { isActive: true },
      select: {
        name: true,
        latitude: true,
        longitude: true,
        radiusMeters: true,
        baseMultiplier: true,
      },
    });
    const normalized = zones.map((zone) => ({
      name: zone.name,
      latitude: Number(zone.latitude),
      longitude: Number(zone.longitude),
      radiusMeters: zone.radiusMeters,
      baseMultiplier: Number(zone.baseMultiplier ?? 1),
    }));
    const full = await prisma.driverProfile.findUnique({
      where: { id: driver.id },
      select: { latitude: true, longitude: true },
    });
    const driverLat = full?.latitude === null || full?.latitude === undefined ? null : Number(full.latitude);
    const driverLng = full?.longitude === null || full?.longitude === undefined ? null : Number(full.longitude);
    return {
      zones: normalized.map((zone) => {
        let distanceMeters: number | null = null;
        if (driverLat !== null && driverLng !== null) {
          const dLat = (driverLat - zone.latitude) * 111_320;
          const dLng = (driverLng - zone.longitude) * 87_000;
          distanceMeters = Math.round(Math.hypot(dLat, dLng));
        }
        return {
          ...zone,
          distanceMeters,
          isDriverInside:
            distanceMeters !== null && distanceMeters <= zone.radiusMeters,
        };
      }),
      driverOnline: driver.isOnline,
    };
  });

  app.get("/payouts", async (request) => {
    const driver = await requireDriverProfile(request.user);
    const payouts = await prisma.payoutRequest.findMany({
      where: { driverProfileId: driver.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return { payouts };
  });

  app.post("/payouts", async (request, reply) => {
    const driver = await requireDriverProfile(request.user);
    await requireIdempotencyKey(request, "driver-payout");
    const header = request.headers["x-idempotency-key"];
    const idempotencyKey =
      (Array.isArray(header) ? header[0] : header) ??
      createHash("sha256")
        .update(`${request.user.sub}:driver-payout:${JSON.stringify(request.body)}`)
        .digest("hex");
    const input = payoutSchema.parse(request.body);

    const existing = await prisma.payoutRequest.findUnique({
      where: { idempotencyKey },
      select: { id: true, amountAmd: true, method: true, status: true },
    });
    if (existing) {
      return reply.code(200).send({ payout: existing, replayed: true });
    }

    const result = await prisma.$transaction(async (tx) => {
      const wallet = await tx.driverWallet.findUnique({
        where: { driverProfileId: driver.id },
        select: { escrowBalanceAmd: true },
      });
      const available = wallet?.escrowBalanceAmd ?? 0;
      const pending = await tx.payoutRequest.aggregate({
        where: { driverProfileId: driver.id, status: "PENDING" },
        _sum: { amountAmd: true },
      });
      const withdrawable = available - (pending._sum.amountAmd ?? 0);
      if (input.amountAmd > withdrawable) {
        throw new ApiError(
          409,
          "INSUFFICIENT_BALANCE",
          `Withdrawable balance is ${withdrawable} ֏.`,
        );
      }
      return tx.payoutRequest.create({
        data: {
          driverProfileId: driver.id,
          amountAmd: input.amountAmd,
          method: input.method,
          destination: input.destination,
          idempotencyKey,
          status: "PENDING",
        },
      });
    });
    return reply.code(201).send({ payout: result });
  });

  app.patch("/dispatch-preferences", async (request) => {
    const driver = await requireDriverProfile(request.user);
    const schema = z
      .object({
        serviceTiers: z.array(z.string().max(40)).max(12).optional(),
        homeMode: z
          .object({
            enabled: z.boolean(),
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            radiusKm: z.number().min(1).max(50),
          })
          .strict()
          .optional(),
        zoneLock: z.array(z.string().max(60)).max(12).optional(),
      })
      .strict();
    const input = schema.parse(request.body);
    await prisma.driverProfile.update({
      where: { id: driver.id },
      data: { dispatchPreferences: input },
    });
    return { dispatchPreferences: input };
  });
}

export async function merchantSuiteRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/me/promotions", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const promotions = await prisma.merchantPromotion.findMany({
      where: { merchantId: merchant.id },
      orderBy: { createdAt: "desc" },
    });
    return { promotions };
  });

  app.post("/me/promotions", async (request, reply) => {
    const merchant = await requireMerchantProfile(request.user);
    const input = promotionSchema.parse(request.body);
    const promotion = await prisma.merchantPromotion.create({
      data: {
        merchantId: merchant.id,
        type: input.type,
        valuePercent: input.valuePercent ?? null,
        valueAmd: input.valueAmd ?? null,
        code: input.code?.toUpperCase() ?? null,
        description: input.description ?? null,
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        budgetCapAmd: input.budgetCapAmd ?? null,
      },
    });
    return reply.code(201).send({ promotion });
  });

  app.patch("/me/promotions/:promotionId", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const { promotionId } = z.object({ promotionId: z.string().cuid() }).parse(request.params);
    const input = promotionPatchSchema.parse(request.body);
    const existing = await prisma.merchantPromotion.findFirst({
      where: { id: promotionId, merchantId: merchant.id },
      select: { id: true },
    });
    if (!existing) {
      throw new ApiError(404, "PROMOTION_NOT_FOUND", "Promotion not found.");
    }
    const promotion = await prisma.merchantPromotion.update({
      where: { id: promotionId },
      data: {
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sponsored !== undefined ? { sponsored: input.sponsored } : {}),
        ...(input.endsAt !== undefined
          ? { endsAt: input.endsAt === null ? null : new Date(input.endsAt) }
          : {}),
      },
    });
    return { promotion };
  });

  app.get("/me/reviews", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const reviews = await prisma.review.findMany({
      where: { order: { merchantId: merchant.id } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        rating: true,
        comment: true,
        merchantReply: true,
        merchantRepliedAt: true,
        createdAt: true,
        orderId: true,
        author: { select: { firstName: true, lastName: true } },
      },
    });
    return { reviews };
  });

  app.post("/me/reviews/:reviewId/reply", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const { reviewId } = z.object({ reviewId: z.string().cuid() }).parse(request.params);
    const input = reviewReplySchema.parse(request.body);
    const review = await prisma.review.findFirst({
      where: { id: reviewId, order: { merchantId: merchant.id } },
      select: { id: true },
    });
    if (!review) {
      throw new ApiError(404, "REVIEW_NOT_FOUND", "Review not found.");
    }
    const updated = await prisma.review.update({
      where: { id: reviewId },
      data: { merchantReply: input.reply, merchantRepliedAt: new Date() },
      select: {
        id: true,
        merchantReply: true,
        merchantRepliedAt: true,
      },
    });
    return { review: updated };
  });

  app.get("/me/analytics", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const orders = await prisma.order.findMany({
      where: { merchantId: merchant.id, createdAt: { gte: since } },
      select: {
        id: true,
        status: true,
        createdAt: true,
        items: { select: { itemName: true, quantity: true, unitPriceAmd: true } },
      },
      take: 5000,
    });
    const TERMINAL_STATUSES: readonly OrderStatus[] = [
      OrderStatus.COMPLETED,
      OrderStatus.DELIVERED,
    ];
    const completed = orders.filter((order) =>
      TERMINAL_STATUSES.includes(order.status),
    );
    const cancelled = orders.filter((order) => order.status === OrderStatus.CANCELLED);
    let grossAmd = 0;
    const itemTotals = new Map<string, { quantity: number; revenueAmd: number }>();
    const hourBuckets = new Array<number>(24).fill(0);
    for (const order of completed) {
      const hour = order.createdAt.getUTCHours();
      hourBuckets[hour] = (hourBuckets[hour] ?? 0) + 1;
      for (const item of order.items) {
        const lineTotal = item.unitPriceAmd * item.quantity;
        grossAmd += lineTotal;
        const entry = itemTotals.get(item.itemName) ?? { quantity: 0, revenueAmd: 0 };
        entry.quantity += item.quantity;
        entry.revenueAmd += lineTotal;
        itemTotals.set(item.itemName, entry);
      }
    }
    const topItems = [...itemTotals.entries()]
      .map(([name, value]) => ({ name, ...value }))
      .sort((a, b) => b.revenueAmd - a.revenueAmd)
      .slice(0, 5);
    const peakHour = hourBuckets.indexOf(Math.max(...hourBuckets));
    return {
      analytics: {
        windowDays: 30,
        totalOrders: orders.length,
        completedOrders: completed.length,
        cancelledOrders: cancelled.length,
        cancellationRate:
          orders.length > 0
            ? Math.round((cancelled.length / orders.length) * 1000) / 10
            : 0,
        grossRevenueAmd: grossAmd,
        averageOrderValueAmd:
          completed.length > 0 ? Math.round(grossAmd / completed.length) : 0,
        topItems,
        peakHourUtc: peakHour,
      },
    };
  });

  app.get("/me/store", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const full = await prisma.merchantProfile.findUnique({
      where: { id: merchant.id },
      select: {
        id: true,
        businessName: true,
        category: true,
        address: true,
        latitude: true,
        longitude: true,
        imageUrl: true,
        taxRegistrationNumber: true,
        verificationStatus: true,
        isVerified: true,
        acceptsOrders: true,
        storeSettings: true,
        branches: {
          where: { isActive: true },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            name: true,
            address: true,
            latitude: true,
            longitude: true,
            isActive: true,
          },
        },
      },
    });
    if (!full) {
      throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
    }
    const settings =
      full.storeSettings && typeof full.storeSettings === "object" && !Array.isArray(full.storeSettings)
        ? { ...(full.storeSettings as Record<string, unknown>) }
        : full.storeSettings;
    if (settings && typeof settings === "object" && !Array.isArray(settings)) {
      const record = settings as Record<string, unknown>;
      if (typeof record.ownerIdNumber === "string") {
        record.ownerIdNumber = decryptPII(record.ownerIdNumber);
      }
    }
    return {
      merchant: {
        ...full,
        storeSettings: settings,
        taxRegistrationNumber: decryptPII(full.taxRegistrationNumber),
      },
    };
  });

  app.patch("/me/store", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const input = storeSettingsSchema.parse(request.body);
    const current =
      merchant.storeSettings && typeof merchant.storeSettings === "object"
        ? (merchant.storeSettings as Record<string, unknown>)
        : {};
    const patch = { ...input };
    // Owner/ID numbers are PII — encrypt at rest (AES-256-GCM).
    if (typeof patch.ownerIdNumber === "string" && patch.ownerIdNumber) {
      patch.ownerIdNumber = encryptPII(patch.ownerIdNumber);
    }
    const next: Record<string, unknown> = { ...current, ...patch };
    // Auto-detect the Yerevan district for the primary store location on
    // every profile save and keep the resolved address alongside it.
    const storeLat = Number(merchant.latitude);
    const storeLng = Number(merchant.longitude);
    if (Number.isFinite(storeLat) && Number.isFinite(storeLng)) {
      const district = detectYerevanDistrict(storeLat, storeLng);
      if (district) next.district = district;
    }
    if (merchant.address) next.resolvedAddress = merchant.address;
    await prisma.merchantProfile.update({
      where: { id: merchant.id },
      data: {
        storeSettings: next as Prisma.InputJsonValue,
        // Keep the consumer-facing storefront photo in sync with the
        // merchant-managed logo so both apps always show the same brand.
        ...(input.logoUrl !== undefined ? { imageUrl: input.logoUrl } : {}),
      },
    });
    return { storeSettings: next };
  });

  app.get("/me/delivery-zone", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const branchId = (request.query as { branchId?: string })?.branchId;
    const branch = await prisma.merchantBranch.findFirst({
      where: {
        merchantId: merchant.id,
        isActive: true,
        ...(branchId ? { id: branchId } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        deliveryZonePolygon: true,
        deliveryFeeTiers: true,
      },
    });
    if (!branch) {
      return {
        deliveryZone: {
          branchId: null,
          name: merchant.businessName,
          address: merchant.address,
          center: { lat: Number(merchant.latitude), lng: Number(merchant.longitude) },
          deliveryRadiusKm: 5,
          deliveryZonePolygon: null,
          deliveryFeeTiers: null,
        },
      };
    }
    return {
      deliveryZone: {
        branchId: branch.id,
        name: branch.name,
        address: branch.address,
        center: { lat: Number(branch.latitude), lng: Number(branch.longitude) },
        deliveryRadiusKm: Number(branch.deliveryRadiusKm ?? 5),
        deliveryZonePolygon: branch.deliveryZonePolygon ?? null,
        deliveryFeeTiers: branch.deliveryFeeTiers ?? null,
      },
    };
  });

  app.put("/me/delivery-zone", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const input = deliveryZoneSchema.parse(request.body);
    const branch = await prisma.merchantBranch.findFirst({
      where: {
        merchantId: merchant.id,
        isActive: true,
        ...(input.branchId ? { id: input.branchId } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiError(
        404,
        "BRANCH_NOT_FOUND",
        "Create an active store branch before setting a delivery zone.",
      );
    }
    await prisma.merchantBranch.update({
      where: { id: branch.id },
      data: {
        deliveryRadiusKm: input.deliveryRadiusKm,
        deliveryZonePolygon: input.deliveryZonePolygon
          ? (input.deliveryZonePolygon as Prisma.InputJsonValue)
          : Prisma.DbNull,
        deliveryFeeTiers: input.deliveryFeeTiers
          ? (input.deliveryFeeTiers as Prisma.InputJsonValue)
          : Prisma.DbNull,
      },
    });
    return { ok: true, branchId: branch.id };
  });

  /**
   * Merchant self-service account deletion. Mirrors the consumer
   * /auth/delete lifecycle: password re-auth, debt/active-operation
   * guards, PII anonymization and refresh-session revocation. The
   * storefront is taken offline immediately.
   */
  app.post("/me/delete-account", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const input = deleteAccountSchema.parse(request.body ?? {});
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        id: true,
        passwordHash: true,
        suspendedAt: true,
        deactivatedAt: true,
      },
    });
    if (!user) {
      throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");
    }
    if (user.suspendedAt || user.deactivatedAt) {
      throw new ApiError(409, "ACCOUNT_ALREADY_DISABLED", "This account is already deactivated.");
    }
    if (!(await verifySecret(user.passwordHash, input.password))) {
      throw new ApiError(403, "REAUTH_FAILED", "The password you entered is incorrect.");
    }
    await assertDeletionAllowed(user.id);

    const now = new Date();
    const current =
      merchant.storeSettings && typeof merchant.storeSettings === "object"
        ? (merchant.storeSettings as Record<string, unknown>)
        : {};
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          email: `deleted_${user.id}@vonix.invalid`,
          phone: null,
          appleSub: null,
          googleSub: null,
          appleRefreshToken: null,
          passwordHash: await hashSecret(randomBytes(32).toString("base64url")),
          firstName: "Deleted",
          middleName: null,
          lastName: "User",
          birthDate: null,
          emailVerifiedAt: null,
          phoneVerifiedAt: null,
          expoPushToken: null,
          suspendedAt: now,
          deactivatedAt: now,
          suspensionReason: "ACCOUNT_DELETED",
          deletionStatus: "PENDING_DELETION",
          deletionRequestedAt: now,
        },
      }),
      prisma.merchantProfile.update({
        where: { id: merchant.id },
        data: {
          acceptsOrders: false,
          storeSettings: { ...current, status: "closed" },
        },
      }),
      prisma.refreshSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return { ok: true };
  });

  app.get("/me/staff", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const staff = await prisma.merchantStaff.findMany({
      where: { merchantId: merchant.id },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, role: true, isActive: true, createdAt: true },
    });
    return { staff };
  });

  app.post("/me/staff", async (request, reply) => {
    const merchant = await requireMerchantProfile(request.user);
    const input = staffSchema.parse(request.body);
    const member = await prisma.merchantStaff.create({
      data: {
        merchantId: merchant.id,
        name: input.name,
        role: input.role,
        pinHash: input.pin ? hashPin(input.pin) : null,
      },
      select: { id: true, name: true, role: true, isActive: true, createdAt: true },
    });
    return reply.code(201).send({ staff: member });
  });

  app.delete("/me/staff/:staffId", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const { staffId } = z.object({ staffId: z.string().cuid() }).parse(request.params);
    const existing = await prisma.merchantStaff.findFirst({
      where: { id: staffId, merchantId: merchant.id },
      select: { id: true },
    });
    if (!existing) {
      throw new ApiError(404, "STAFF_NOT_FOUND", "Staff member not found.");
    }
    await prisma.merchantStaff.update({
      where: { id: staffId },
      data: { isActive: false },
    });
    return { ok: true };
  });

  app.get("/me/finance", async (request) => {
    const merchant = await requireMerchantProfile(request.user);
    const [entries, settlements, pendingOrders] = await Promise.all([
      prisma.orderLedgerEntry.findMany({
        where: { merchantId: merchant.id },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          grossAmd: true,
          commissionAmd: true,
          payoutAmd: true,
          createdAt: true,
          order: { select: { id: true, status: true, createdAt: true } },
        },
      }),
      prisma.merchantWeeklySettlement.findMany({
        where: { merchantId: merchant.id },
        orderBy: { periodStart: "desc" },
        take: 12,
      }),
      prisma.order.count({
        where: { merchantId: merchant.id, status: { in: [...ACTIVE_ORDER_STATUSES] } },
      }),
    ]);
    const totals = entries.reduce(
      (acc, entry) => ({
        grossAmd: acc.grossAmd + entry.grossAmd,
        commissionAmd: acc.commissionAmd + entry.commissionAmd,
        payoutAmd: acc.payoutAmd + entry.payoutAmd,
      }),
      { grossAmd: 0, commissionAmd: 0, payoutAmd: 0 },
    );
    return {
      finance: {
        lifetime: totals,
        recentEntries: entries,
        weeklySettlements: settlements,
        pendingOrders,
      },
    };
  });
}

const supportTicketSchema = z
  .object({
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(3).max(4000),
  })
  .strict();

export async function partnerSupportRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/support/tickets", async (request) => {
    const tickets = await prisma.supportTicket.findMany({
      where: { customerId: request.user.sub },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        referenceId: true,
        subject: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { tickets };
  });

  app.post("/support/tickets", async (request, reply) => {
    await requireIdempotencyKey(request, "partner-support-ticket");
    const input = supportTicketSchema.parse(request.body);
    const ticket = await prisma.supportTicket.create({
      data: {
        referenceId: await generateSupportReferenceId(),
        customerId: request.user.sub,
        subject: `[PARTNER] ${input.subject}`.slice(0, 200),
        message: input.message,
        status: "OPEN",
      },
      select: {
        id: true,
        referenceId: true,
        subject: true,
        status: true,
        createdAt: true,
      },
    });
    return reply.code(201).send({ ticket });
  });
}
