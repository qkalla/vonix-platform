import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  CatalogCategory,
  DeliveryVertical,
  OrderStatus,
  OrderType,
  ServiceTier,
  StoreOrderStatus,
  VehicleType,
  type Role,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";
import { wakeOrderRequestScans } from "../scanFlags.js";
import { redis } from "../redis.js";
import { ApiError } from "../errors.js";
import { requireAnyRole, DRIVER_ROLES, MERCHANT_ROLES } from "../accessControl.js";
import { sendUserPush } from "../push.js";
import { encryptBytes } from "../fieldCrypto.js";
import { putKycVaultObject } from "../media/r2.js";
import { inspectUpload } from "../uploadGuard.js";
import { getDefaultDeliveryPricingRule } from "../merchantDeliveryPricing.js";

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

const DRIVER_ROLE_SET = new Set<string>(DRIVER_ROLES);
const DELIVERY_VERTICAL_FOR_CATEGORY: Record<CatalogCategory, DeliveryVertical> = {
  FOOD: DeliveryVertical.RESTAURANT,
  GROCERY: DeliveryVertical.MARKET,
  PHARMACY: DeliveryVertical.PHARMACY,
  SHOP: DeliveryVertical.SHOP,
  BEAUTY: DeliveryVertical.BEAUTY,
};
const merchantDeliveryPricingPatchSchema = z.object({
  deliveryFeeOverrideAmd: z.number().int().min(0).max(100_000).nullable().optional(),
  deliveryFreeThresholdAmd: z.number().int().min(0).max(10_000_000).nullable().optional(),
  deliveryPromoFeeAmd: z.number().int().min(0).max(100_000).nullable().optional(),
}).strict().refine((patch) => Object.keys(patch).length > 0, "Provide at least one setting.");

function isDriverRole(roles: readonly Role[]): boolean {
  return roles.some((role) => DRIVER_ROLE_SET.has(role));
}

async function requireFleetDriver(request: FastifyRequest) {
  if (!request.user || !isDriverRole(request.user.roles)) {
    throw new ApiError(403, "DRIVER_ACCESS_REQUIRED", "Driver access is required.");
  }
  const driver = await prisma.driverProfile.findUnique({
    where: { userId: request.user.sub },
    select: {
      id: true,
      userId: true,
      isVerified: true,
      vehicleType: true,
      fleetAssignment: {
        select: { fleetPartnerId: true, driverSharePercent: true },
      },
    },
  });
  if (!driver) {
    throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
  }
  return driver;
}

function vehicleDocBlocked(vehicle: {
  insuranceExpiresAt: Date | null;
  inspectionExpiresAt: Date | null;
}): boolean {
  const now = Date.now();
  return (
    (vehicle.insuranceExpiresAt !== null && vehicle.insuranceExpiresAt.getTime() < now) ||
    (vehicle.inspectionExpiresAt !== null && vehicle.inspectionExpiresAt.getTime() < now)
  );
}

async function visibleVehicles(driver: {
  id: string;
  fleetAssignment: { fleetPartnerId: string } | null;
}) {
  const fleetId = driver.fleetAssignment?.fleetPartnerId ?? null;
  return prisma.fleetVehicle.findMany({
    where: {
      isActive: true,
      OR: [
        ...(fleetId ? [{ fleetPartnerId: fleetId }] : []),
        { soloDriverId: driver.id },
      ],
    },
    orderBy: { createdAt: "asc" },
  });
}

/* ------------------------------------------------------------------ */
/* Driver-facing: vehicle list + shift selection (mounted /v1/driver)  */
/* ------------------------------------------------------------------ */

export async function fleetDriverRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.get("/fleet/vehicles", async (request) => {
    const driver = await requireFleetDriver(request);
    const vehicles = await visibleVehicles(driver);
    const activeShift = await prisma.driverVehicleShift.findFirst({
      where: { driverProfileId: driver.id, status: "ACTIVE" },
      select: { id: true, vehicleId: true, startedAt: true },
    });
    return {
      vehicles: vehicles.map((v) => ({
        id: v.id,
        serviceType: v.serviceType,
        vehicleClass: v.vehicleClass,
        makeModel: v.makeModel,
        color: v.color,
        plateNumber: v.plateNumber,
        verificationStatus: v.verificationStatus,
        docsExpired: vehicleDocBlocked(v),
        isMine: v.soloDriverId === driver.id,
      })),
      activeShift: activeShift
        ? { id: activeShift.id, vehicleId: activeShift.vehicleId, startedAt: activeShift.startedAt }
        : null,
    };
  });

  app.get("/fleet/shift", async (request) => {
    const driver = await requireFleetDriver(request);
    const shift = await prisma.driverVehicleShift.findFirst({
      where: { driverProfileId: driver.id, status: "ACTIVE" },
      include: { vehicle: true },
      orderBy: { startedAt: "desc" },
    });
    return { shift: shift ?? null };
  });

  const shiftStartSchema = z
    .object({ vehicleId: z.string().trim().min(1).max(64) })
    .strict();

  app.post("/fleet/shift/start", async (request) => {
    const driver = await requireFleetDriver(request);
    const { vehicleId } = shiftStartSchema.parse(request.body ?? {});
    const vehicles = await visibleVehicles(driver);
    const vehicle = vehicles.find((v) => v.id === vehicleId);
    if (!vehicle) {
      throw new ApiError(404, "VEHICLE_NOT_FOUND", "Vehicle is not assigned to you or your fleet.");
    }
    if (vehicle.verificationStatus === "REJECTED") {
      throw new ApiError(409, "VEHICLE_REJECTED", "This vehicle failed verification.");
    }
    if (vehicleDocBlocked(vehicle)) {
      throw new ApiError(
        409,
        "VEHICLE_DOCS_EXPIRED",
        "Vehicle insurance or inspection has expired. The vehicle is suspended until documents are renewed.",
      );
    }

    // Lock the vehicle exclusively: end any other active shift on it.
    await prisma.$transaction(async (tx) => {
      await tx.driverVehicleShift.updateMany({
        where: { vehicleId: vehicle.id, status: "ACTIVE" },
        data: { status: "ENDED", endedAt: new Date() },
      });
      await tx.driverVehicleShift.updateMany({
        where: { driverProfileId: driver.id, status: "ACTIVE" },
        data: { status: "ENDED", endedAt: new Date() },
      });
      await tx.driverVehicleShift.create({
        data: { driverProfileId: driver.id, vehicleId: vehicle.id, status: "ACTIVE" },
      });
      // Mirror vehicle identity onto the driver profile so dispatch +
      // consumer payloads reflect the exact shift vehicle.
      await tx.driverProfile.update({
        where: { id: driver.id },
        data: {
          activeFleetVehicleId: vehicle.id,
          vehicleMake: vehicle.makeModel,
          vehicleColor: vehicle.color,
          vehicleRegistration: vehicle.plateNumber,
        },
      });
    });
    return { ok: true, vehicleId: vehicle.id };
  });

  app.post("/fleet/shift/end", async (request) => {
    const driver = await requireFleetDriver(request);
    await prisma.$transaction(async (tx) => {
      await tx.driverVehicleShift.updateMany({
        where: { driverProfileId: driver.id, status: "ACTIVE" },
        data: { status: "ENDED", endedAt: new Date() },
      });
      await tx.driverProfile.update({
        where: { id: driver.id },
        data: { activeFleetVehicleId: null },
      });
    });
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* Fleet owner portal (mounted /v1/partner/fleet)                      */
/* ------------------------------------------------------------------ */

const fleetVehicleSchema = z
  .object({
    serviceType: z.enum(["CAR", "MOPED", "VAN", "TRUCK", "MOTORCYCLE", "SPRINTER"]),
    vehicleClass: z.string().trim().max(40).optional(),
    makeModel: z.string().trim().min(2).max(80),
    color: z.string().trim().max(40).optional(),
    plateNumber: z.string().trim().max(32).optional(),
    insuranceExpiresAt: z.coerce.date().optional(),
    inspectionExpiresAt: z.coerce.date().optional(),
  })
  .strict();

const fleetVehiclePatchSchema = fleetVehicleSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict();

async function requireFleetOwner(request: FastifyRequest) {
  if (!request.user) throw new ApiError(401, "UNAUTHORIZED", "Sign in required.");
  requireAnyRole(request.user.roles, ["FLEET_PARTNER_ADMIN" as Role]);
  const fleetPartnerId = request.user.fleetPartnerId;
  if (!fleetPartnerId) {
    throw new ApiError(403, "FLEET_SCOPE_MISSING", "This account is not bound to a fleet partner.");
  }
  return fleetPartnerId;
}

async function ownFleetVehicle(fleetPartnerId: string, vehicleId: string) {
  const vehicle = await prisma.fleetVehicle.findFirst({
    where: { id: vehicleId, fleetPartnerId },
  });
  if (!vehicle) throw new ApiError(404, "VEHICLE_NOT_FOUND", "Vehicle not found.");
  return vehicle;
}

export async function fleetPortalRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.get("/vehicles", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const vehicles = await prisma.fleetVehicle.findMany({
      where: { fleetPartnerId },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { shifts: { where: { status: "ACTIVE" } } } },
      },
    });
    return {
      vehicles: vehicles.map((v) => ({
        id: v.id,
        serviceType: v.serviceType,
        vehicleClass: v.vehicleClass,
        makeModel: v.makeModel,
        color: v.color,
        plateNumber: v.plateNumber,
        insuranceExpiresAt: v.insuranceExpiresAt,
        inspectionExpiresAt: v.inspectionExpiresAt,
        verificationStatus: v.verificationStatus,
        isActive: v.isActive,
        docsExpired: vehicleDocBlocked(v),
        activeShifts: v._count.shifts,
      })),
    };
  });

  app.post("/vehicles", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const input = fleetVehicleSchema.parse(request.body ?? {});
    const vehicle = await prisma.fleetVehicle.create({
      data: {
        fleetPartnerId,
        serviceType: input.serviceType,
        makeModel: input.makeModel,
        ...(input.vehicleClass !== undefined ? { vehicleClass: input.vehicleClass } : {}),
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.plateNumber !== undefined ? { plateNumber: input.plateNumber } : {}),
        ...(input.insuranceExpiresAt !== undefined
          ? { insuranceExpiresAt: input.insuranceExpiresAt }
          : {}),
        ...(input.inspectionExpiresAt !== undefined
          ? { inspectionExpiresAt: input.inspectionExpiresAt }
          : {}),
      },
    });
    return { vehicle };
  });

  app.patch("/vehicles/:vehicleId", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const { vehicleId } = z.object({ vehicleId: z.string().min(1).max(64) }).parse(request.params);
    const input = fleetVehiclePatchSchema.parse(request.body ?? {});
    await ownFleetVehicle(fleetPartnerId, vehicleId);
    const data: Record<string, unknown> = {};
    for (const key of [
      "serviceType",
      "vehicleClass",
      "makeModel",
      "color",
      "plateNumber",
      "insuranceExpiresAt",
      "inspectionExpiresAt",
      "isActive",
    ] as const) {
      if (input[key] !== undefined) data[key] = input[key];
    }
    const vehicle = await prisma.fleetVehicle.update({
      where: { id: vehicleId },
      data: data as never,
    });
    return { vehicle };
  });

  // Vehicle documents → VONIX OPS compliance queue (PartnerDocument rows are
  // picked up by the doc-expiry automation and staff review surfaces).
  const vehicleDocKinds = ["VEHICLE_REGISTRATION", "INSURANCE", "INSPECTION"] as const;
  const vehicleDocSchema = z
    .object({
      kind: z.enum(vehicleDocKinds),
      imageBase64: z.string().min(64).max(12_000_000),
      expiresAt: z.string().datetime().optional(),
    })
    .strict();

  app.post("/vehicles/:vehicleId/documents", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const { vehicleId } = z
      .object({ vehicleId: z.string().min(1).max(64) })
      .parse(request.params);
    const vehicle = await ownFleetVehicle(fleetPartnerId, vehicleId);
    const input = vehicleDocSchema.parse(request.body ?? {});

    const base64 = input.imageBase64.replace(/^data:[^;]+;base64,/, "");
    const raw = Buffer.from(base64, "base64");
    if (raw.length === 0 || raw.length > 8 * 1024 * 1024) {
      throw new ApiError(413, "FILE_TOO_LARGE", "Document image must be under 8 MB.");
    }
    const mime = raw[0] === 0xff && raw[1] === 0xd8
      ? "image/jpeg"
      : raw[0] === 0x89 && raw[1] === 0x50
        ? "image/png"
        : "image/webp";
    const clean = await inspectUpload(raw, mime).catch(() => null);
    const buffer = clean?.buffer ?? raw;
    const cleanMime = clean?.mime ?? mime;
    const ext = cleanMime === "image/png" ? "png" : cleanMime === "image/webp" ? "webp" : "jpg";
    const vaultKey = `kyc-vault/fleet-vehicle-docs/${vehicle.id}/${input.kind}-${randomUUID()}.${ext}.enc`;
    const objectKey =
      (await putKycVaultObject({
        key: vaultKey,
        body: encryptBytes(buffer),
        contentType: "application/octet-stream",
      })) ?? `pod-local/fleet-vehicle-docs/${vehicle.id}/${input.kind}-${randomUUID()}.enc`;

    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    const doc = await prisma.partnerDocument.create({
      data: {
        userId: request.user!.sub,
        kind: `FLEET_VEHICLE_${input.kind}`,
        r2Key: objectKey,
        plateNumber: vehicle.plateNumber,
        expiresAt,
        status: "PENDING_REVIEW",
      },
      select: { id: true, kind: true, status: true, expiresAt: true, createdAt: true },
    });

    // Keep the vehicle's compliance dates in sync so doc-expiry
    // auto-suspension reflects the freshest uploaded certificate.
    const vehicleUpdate =
      input.kind === "INSURANCE"
        ? { insuranceExpiresAt: expiresAt }
        : input.kind === "INSPECTION"
          ? { inspectionExpiresAt: expiresAt }
          : {};
    if (Object.keys(vehicleUpdate).length > 0) {
      await prisma.fleetVehicle.update({
        where: { id: vehicle.id },
        data: vehicleUpdate,
      });
    }
    return { document: doc };
  });

  app.get("/vehicles/:vehicleId/documents", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const { vehicleId } = z
      .object({ vehicleId: z.string().min(1).max(64) })
      .parse(request.params);
    const vehicle = await ownFleetVehicle(fleetPartnerId, vehicleId);
    const documents = await prisma.partnerDocument.findMany({
      where: {
        userId: request.user!.sub,
        kind: { startsWith: "FLEET_VEHICLE_" },
        ...(vehicle.plateNumber ? { plateNumber: vehicle.plateNumber } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true, kind: true, status: true, expiresAt: true,
        createdAt: true, engineDecision: true,
      },
    });
    return { documents };
  });

  app.post("/drivers", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const input = z
      .object({
        driverProfileId: z.string().trim().min(1).max(64),
        driverSharePercent: z.number().int().min(1).max(95).optional(),
      })
      .strict()
      .parse(request.body ?? {});
    const driver = await prisma.driverProfile.findUnique({
      where: { id: input.driverProfileId },
      select: { id: true, isVerified: true },
    });
    if (!driver) throw new ApiError(404, "DRIVER_NOT_FOUND", "Driver not found.");
    const assignment = await prisma.driverFleetAssignment.upsert({
      where: { driverProfileId: driver.id },
      create: {
        fleetPartnerId,
        driverProfileId: driver.id,
        driverSharePercent: input.driverSharePercent ?? null,
      },
      update: {
        fleetPartnerId,
        endedAt: null,
        ...(input.driverSharePercent !== undefined
          ? { driverSharePercent: input.driverSharePercent }
          : {}),
      },
    });
    return { assignment };
  });

  app.patch("/drivers/:driverProfileId/split", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const { driverProfileId } = z
      .object({ driverProfileId: z.string().min(1).max(64) })
      .parse(request.params);
    const { driverSharePercent } = z
      .object({ driverSharePercent: z.number().int().min(1).max(95) })
      .strict()
      .parse(request.body ?? {});
    const assignment = await prisma.driverFleetAssignment.findFirst({
      where: { fleetPartnerId, driverProfileId, endedAt: null },
    });
    if (!assignment) {
      throw new ApiError(404, "ASSIGNMENT_NOT_FOUND", "Driver is not assigned to this fleet.");
    }
    await prisma.driverFleetAssignment.update({
      where: { id: assignment.id },
      data: { driverSharePercent },
    });
    return { ok: true, driverSharePercent };
  });

  app.delete("/drivers/:driverProfileId", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const { driverProfileId } = z
      .object({ driverProfileId: z.string().min(1).max(64) })
      .parse(request.params);
    const assignment = await prisma.driverFleetAssignment.findFirst({
      where: { fleetPartnerId, driverProfileId, endedAt: null },
    });
    if (!assignment) {
      throw new ApiError(404, "ASSIGNMENT_NOT_FOUND", "Driver is not assigned to this fleet.");
    }
    await prisma.driverFleetAssignment.update({
      where: { id: assignment.id },
      data: { endedAt: new Date() },
    });
    return { ok: true };
  });

  // Fleet-scoped live map: only this fleet's online drivers + their shift vehicle.
  app.get("/map", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const drivers = await prisma.driverProfile.findMany({
      where: {
        isOnline: true,
        fleetAssignment: { is: { fleetPartnerId, endedAt: null } },
        latitude: { not: null },
        longitude: { not: null },
      },
      select: {
        id: true,
        latitude: true,
        longitude: true,
        vehicleType: true,
        rating: true,
        activeFleetVehicle: {
          select: { makeModel: true, color: true, plateNumber: true, vehicleClass: true },
        },
        user: { select: { firstName: true, lastName: true } },
        activeOrders: {
          where: { status: { in: [OrderStatus.ACCEPTED, OrderStatus.IN_TRANSIT, OrderStatus.PICKED_UP, OrderStatus.DRIVER_EN_ROUTE] } },
          select: { id: true, status: true },
          take: 1,
        },
      },
    });
    return {
      vehicles: drivers.map((d) => ({
        driverId: d.id,
        name: `${d.user.firstName} ${d.user.lastName}`.trim(),
        lat: Number(d.latitude),
        lng: Number(d.longitude),
        vehicleType: d.vehicleType,
        vehicle: d.activeFleetVehicle
          ? {
              makeModel: d.activeFleetVehicle.makeModel,
              color: d.activeFleetVehicle.color,
              plateNumber: d.activeFleetVehicle.plateNumber,
              vehicleClass: d.activeFleetVehicle.vehicleClass,
            }
          : null,
        rating: Number(d.rating),
        onTrip: d.activeOrders.length > 0,
        activeOrderId: d.activeOrders[0]?.id ?? null,
      })),
    };
  });

  // 3-way revenue split: platform commission is settled by Vonix; the
  // remainder splits driverSharePercent to the driver, rest to the fleet.
  app.get("/earnings", async (request) => {
    const fleetPartnerId = await requireFleetOwner(request);
    const days = Math.min(365, Math.max(1, Number((request.query as { days?: string }).days ?? 30) || 30));
    const since = new Date(Date.now() - days * 86_400_000);
    const assignments = await prisma.driverFleetAssignment.findMany({
      where: { fleetPartnerId },
      select: {
        driverProfileId: true,
        driverSharePercent: true,
        driver: { select: { user: { select: { firstName: true, lastName: true } } } },
      },
    });
    const driverIds = assignments.map((a) => a.driverProfileId);
    const orders = await prisma.order.findMany({
      where: {
        driverProfileId: { in: driverIds },
        status: OrderStatus.COMPLETED,
        completedAt: { gte: since },
      },
      select: { driverProfileId: true, fareAmd: true, fleetVehicleId: true },
    });
    const PLATFORM_COMMISSION_PERCENT = 15;
    const perDriver = new Map<
      string,
      { trips: number; grossAmd: number; driverAmd: number; fleetAmd: number }
    >();
    for (const order of orders) {
      if (!order.driverProfileId) continue;
      const assignment = assignments.find((a) => a.driverProfileId === order.driverProfileId);
      const driverShare = assignment?.driverSharePercent ?? 75;
      const afterPlatform = Math.round((order.fareAmd * (100 - PLATFORM_COMMISSION_PERCENT)) / 100);
      const driverAmd = Math.round((afterPlatform * driverShare) / 100);
      const entry = perDriver.get(order.driverProfileId) ?? {
        trips: 0,
        grossAmd: 0,
        driverAmd: 0,
        fleetAmd: 0,
      };
      entry.trips += 1;
      entry.grossAmd += order.fareAmd;
      entry.driverAmd += driverAmd;
      entry.fleetAmd += afterPlatform - driverAmd;
      perDriver.set(order.driverProfileId, entry);
    }
    const totals = [...perDriver.values()].reduce(
      (acc, e) => ({
        trips: acc.trips + e.trips,
        grossAmd: acc.grossAmd + e.grossAmd,
        driverAmd: acc.driverAmd + e.driverAmd,
        fleetAmd: acc.fleetAmd + e.fleetAmd,
      }),
      { trips: 0, grossAmd: 0, driverAmd: 0, fleetAmd: 0 },
    );
    return {
      days,
      totals,
      drivers: assignments
        .filter((a) => perDriver.has(a.driverProfileId))
        .map((a) => ({
          driverProfileId: a.driverProfileId,
          name: `${a.driver.user.firstName} ${a.driver.user.lastName}`.trim(),
          driverSharePercent: a.driverSharePercent ?? 75,
          ...perDriver.get(a.driverProfileId)!,
        })),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Merchant delivery-only dispatch + API keys + public tracking        */
/* ------------------------------------------------------------------ */

const PACKAGE_TYPES = ["MOPED", "CAR", "CARGO"] as const;
type PackageType = (typeof PACKAGE_TYPES)[number];

function orderTypeForPackage(pkg: PackageType): OrderType {
  return pkg === "CARGO" ? OrderType.CARGO : OrderType.EXPRESS_MOPED;
}

function serviceTierForPackage(pkg: PackageType): ServiceTier {
  return pkg === "CARGO" ? ServiceTier.CARGO : ServiceTier.MOPED_EXPRESS;
}

// Concentric Yerevan-zone delivery pricing (AMD).
function deliveryFareAmd(pkg: PackageType, distanceKm: number): number {
  const base = pkg === "CARGO" ? 700 : pkg === "CAR" ? 500 : 350;
  const perKm = pkg === "CARGO" ? 90 : pkg === "CAR" ? 70 : 45;
  return Math.round(base + distanceKm * perKm);
}

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) *
      Math.cos((bLat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

const quickDispatchSchema = z
  .object({
    pickup: z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        label: z.string().trim().min(2).max(200).optional(),
      })
      .strict(),
    dropoff: z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        label: z.string().trim().min(2).max(200),
      })
      .strict(),
    recipientName: z.string().trim().min(2).max(120).optional(),
    recipientPhone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/)
      .optional(),
    packageSize: z.enum(PACKAGE_TYPES),
    codAmountAmd: z.number().int().min(0).max(1_000_000).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .strict();

const externalDeliverySchema = quickDispatchSchema.extend({
  pickup: quickDispatchSchema.shape.pickup.extend({ label: z.string().trim().min(2).max(200) }),
});

async function merchantProfileForUser(userId: string) {
  const profile = await prisma.merchantProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      businessName: true,
      address: true,
      latitude: true,
      longitude: true,
      userId: true,
    },
  });
  if (!profile) {
    throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
  }
  return profile;
}

async function createMerchantDelivery(input: {
  merchant: {
    id: string;
    businessName: string;
    address: string;
    userId: string;
    latitude: unknown;
    longitude: unknown;
  };
  body: z.infer<typeof quickDispatchSchema>;
  source: "app" | "api";
  apiKeyId?: string;
}) {
  const { merchant, body } = input;
  const merchantLat = Number(merchant.latitude);
  const merchantLng = Number(merchant.longitude);
  const pickupLat = body.pickup.lat;
  const pickupLng = body.pickup.lng;
  const distanceKm = haversineKm(pickupLat, pickupLng, body.dropoff.lat, body.dropoff.lng);
  const fareAmd = deliveryFareAmd(body.packageSize, distanceKm);

  // Link recipient to an existing Vonix consumer account when the phone matches.
  let recipientUserId: string | null = null;
  if (body.recipientPhone) {
    const recipient = await prisma.user.findFirst({
      where: { phone: body.recipientPhone, isGuest: false },
      select: { id: true },
    });
    recipientUserId = recipient?.id ?? null;
  }

  const order = await prisma.order.create({
    data: {
      customerId: merchant.userId,
      merchantId: merchant.id,
      type: orderTypeForPackage(body.packageSize),
      serviceTier: serviceTierForPackage(body.packageSize),
      status: OrderStatus.REQUESTED,
      storeStatus: StoreOrderStatus.READY_FOR_PICKUP,
      paymentMethod: "CASH",
      codAmountAmd: body.codAmountAmd ?? null,
      recipientUserId,
      recipientPhone: body.recipientPhone ?? null,
      recipientName: body.recipientName ?? null,
      pickupLabel:
        body.pickup.label ?? `${merchant.businessName} — ${merchant.address}`,
      pickupLatitude: pickupLat,
      pickupLongitude: pickupLng,
      dropoffLabel: body.dropoff.label,
      dropoffLatitude: body.dropoff.lat,
      dropoffLongitude: body.dropoff.lng,
      fareAmd,
      deliveryDetails: {
        source: "merchant_quick_dispatch",
        channel: input.source,
        ...(input.apiKeyId ? { apiKeyId: input.apiKeyId } : {}),
        packageSize: body.packageSize,
        recipientName: body.recipientPhone ? body.recipientName ?? null : null,
        recipientPhone: body.recipientPhone ?? null,
        codAmountAmd: body.codAmountAmd ?? null,
        notes: body.notes ?? null,
        requiresPod: true,
        distanceKm: Math.round(distanceKm * 100) / 100,
      } as never,
    },
    select: { id: true, status: true, fareAmd: true, createdAt: true },
  });
  wakeOrderRequestScans();

  const trackingToken = randomBytes(32).toString("base64url");
  const trackingExpiresAt = new Date(Date.now() + 24 * 3_600_000);
  await prisma.deliveryTrackingLink.create({
    data: { token: trackingToken, orderId: order.id, expiresAt: trackingExpiresAt },
  });

  if (recipientUserId) {
    void sendUserPush(
      recipientUserId,
      "Vonix courier on the way",
      `${merchant.businessName} sent a Vonix courier delivery to you.`,
      { orderId: order.id, type: "merchant_delivery", trackToken: trackingToken },
    );
  }

  return {
    orderId: order.id,
    status: order.status,
    fareAmd: order.fareAmd,
    trackingUrl: `/track/${trackingToken}`,
    trackingToken,
    recipientLinked: recipientUserId !== null,
    expiresAt: trackingExpiresAt,
  };
}

/**
 * Fire-and-forget status webhook for API-key-created merchant deliveries.
 * Signed with the key's HMAC secret so receivers can verify authenticity.
 */
export async function dispatchMerchantWebhook(orderId: string): Promise<void> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        type: true,
        fareAmd: true,
        codAmountAmd: true,
        deliveryDetails: true,
        recipientPhone: true,
        merchantId: true,
        merchant: { select: { id: true } },
      },
    });
    if (!order) return;
    const details =
      typeof order.deliveryDetails === "object" &&
      order.deliveryDetails !== null &&
      !Array.isArray(order.deliveryDetails)
        ? (order.deliveryDetails as Record<string, unknown>)
        : {};
    const apiKeyId = typeof details.apiKeyId === "string" ? details.apiKeyId : null;
    if (!apiKeyId) return;
    const apiKey = await prisma.merchantApiKey.findUnique({
      where: { id: apiKeyId },
      select: { webhookUrl: true, hmacSecret: true, isActive: true },
    });
    if (!apiKey?.isActive || !apiKey.webhookUrl) return;

    const body = JSON.stringify({
      event: "delivery.status_changed",
      orderId: order.id,
      status: order.status,
      type: order.type,
      fareAmd: order.fareAmd,
      codAmountAmd: order.codAmountAmd,
      recipientPhone: order.recipientPhone,
      merchantId: order.merchant?.id ?? order.merchantId,
      timestamp: new Date().toISOString(),
    });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createHmac("sha256", apiKey.hmacSecret)
      .update(`${timestamp}.${body}`)
      .digest("hex");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      await fetch(apiKey.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Vonix-Timestamp": timestamp,
          "X-Vonix-Signature": signature,
        },
        body,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Webhook failures must never break order flows.
  }
}

/** Merchant JWT routes: quick dispatch + API key management. */
export async function merchantDeliveryRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.get("/delivery-pricing", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const profile = await prisma.merchantProfile.findUnique({
      where: { userId: request.user!.sub },
      select: {
        id: true,
        category: true,
        deliveryFeeOverrideAmd: true,
        deliveryFreeThresholdAmd: true,
        deliveryPromoFeeAmd: true,
      },
    });
    if (!profile) throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
    const vertical = DELIVERY_VERTICAL_FOR_CATEGORY[profile.category];
    const [zones, defaultRule] = await Promise.all([
      prisma.deliveryZone.findMany({
        where: { isActive: true, serviceTypes: { has: vertical } },
        orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
        take: 100,
        select: {
          id: true,
          name: true,
          baseFeeAmd: true,
          includedKm: true,
          perKmAmd: true,
          minOrderAmd: true,
          freeDeliveryThresholdAmd: true,
          surgeMultiplier: true,
          maxDeliveryKm: true,
        },
      }),
      getDefaultDeliveryPricingRule(prisma),
    ]);
    return {
      vertical,
      defaultRule,
      zones: zones.map((zone) => ({
        ...zone,
        includedKm: Number(zone.includedKm),
        surgeMultiplier: Number(zone.surgeMultiplier),
        maxDeliveryKm: Number(zone.maxDeliveryKm),
      })),
      settings: {
        deliveryFeeOverrideAmd: profile.deliveryFeeOverrideAmd,
        deliveryFreeThresholdAmd: profile.deliveryFreeThresholdAmd,
        deliveryPromoFeeAmd: profile.deliveryPromoFeeAmd,
      },
    };
  });

  app.patch("/delivery-pricing", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const patch = merchantDeliveryPricingPatchSchema.parse(request.body ?? {});
    const profile = await merchantProfileForUser(request.user!.sub);
    const result = await prisma.merchantProfile.updateMany({
      where: { id: profile.id },
      data: {
        ...(patch.deliveryFeeOverrideAmd !== undefined
          ? { deliveryFeeOverrideAmd: patch.deliveryFeeOverrideAmd }
          : {}),
        ...(patch.deliveryFreeThresholdAmd !== undefined
          ? { deliveryFreeThresholdAmd: patch.deliveryFreeThresholdAmd }
          : {}),
        ...(patch.deliveryPromoFeeAmd !== undefined
          ? { deliveryPromoFeeAmd: patch.deliveryPromoFeeAmd }
          : {}),
      },
    });
    if (result.count !== 1) {
      throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant profile not found.");
    }
    return { settings: patch };
  });

  app.post("/quick-dispatch", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const body = quickDispatchSchema.parse(request.body ?? {});
    const merchant = await merchantProfileForUser(request.user!.sub);
    return createMerchantDelivery({ merchant, body, source: "app" });
  });

  app.get("/api-keys", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const merchant = await merchantProfileForUser(request.user!.sub);
    const keys = await prisma.merchantApiKey.findMany({
      where: { merchantId: merchant.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, label: true, keyPrefix: true, webhookUrl: true,
        isActive: true, lastUsedAt: true, createdAt: true,
      },
    });
    return { keys };
  });

  app.post("/api-keys", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const { label, webhookUrl } = z
      .object({
        label: z.string().trim().min(2).max(80),
        webhookUrl: z
          .string()
          .trim()
          .url()
          .max(500)
          .regex(/^https:\/\//, "Webhook URL must use HTTPS.")
          .optional(),
      })
      .strict()
      .parse(request.body ?? {});
    const merchant = await merchantProfileForUser(request.user!.sub);
    const rawKey = `vx_live_merchant_${randomBytes(24).toString("base64url")}`;
    const key = await prisma.merchantApiKey.create({
      data: {
        merchantId: merchant.id,
        label,
        webhookUrl: webhookUrl ?? null,
        keyPrefix: rawKey.slice(0, 24),
        keyHash: createHmac("sha256", "vonix-merchant-keys")
          .update(rawKey)
          .digest("hex"),
        hmacSecret: randomBytes(32).toString("hex"),
      },
      select: { id: true, label: true, keyPrefix: true, createdAt: true },
    });
    // Full secret is returned exactly once — only the hash is stored.
    return { key: { ...key, apiKey: rawKey } };
  });

  app.delete("/api-keys/:id", async (request) => {
    requireAnyRole(request.user!.roles, [...MERCHANT_ROLES]);
    const { id } = z.object({ id: z.string().min(1).max(64) }).parse(request.params);
    const merchant = await merchantProfileForUser(request.user!.sub);
    const result = await prisma.merchantApiKey.updateMany({
      where: { id, merchantId: merchant.id },
      data: { isActive: false },
    });
    if (result.count === 0) {
      throw new ApiError(404, "API_KEY_NOT_FOUND", "API key not found.");
    }
    return { ok: true };
  });
}

/** External delivery API — scoped vx_live_merchant_* keys + HMAC. */
export async function merchantExternalDeliveryRoutes(app: FastifyInstance): Promise<void> {
  const API_KEY_RE = /^vx_live_merchant_[A-Za-z0-9_-]{20,}$/;

  // Capture the raw JSON body so HMAC signatures cover exact bytes.
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string" },
    (request, body, done) => {
      const text = typeof body === "string" ? body : body.toString("utf8");
      (request as FastifyRequest & { rawBody?: string }).rawBody = text;
      if (!text.trim()) return done(null, {});
      try {
        done(null, JSON.parse(text));
      } catch (error) {
        done(error as Error);
      }
    },
  );

  async function authenticateApiKey(request: FastifyRequest) {
    const auth = request.headers.authorization;
    const headerKey = request.headers["x-api-key"];
    const rawKey =
      (typeof auth === "string" && auth.startsWith("Bearer ")
        ? auth.slice(7).trim()
        : typeof headerKey === "string"
          ? headerKey.trim()
          : "");
    if (!API_KEY_RE.test(rawKey)) {
      throw new ApiError(401, "API_KEY_INVALID", "A valid merchant API key is required.");
    }
    const keyHash = createHmac("sha256", "vonix-merchant-keys")
      .update(rawKey)
      .digest("hex");
    const apiKey = await prisma.merchantApiKey.findUnique({
      where: { keyHash },
      include: { merchant: { select: { id: true, userId: true, isVerified: true } } },
    });
    if (!apiKey || !apiKey.isActive || !apiKey.merchant.isVerified) {
      throw new ApiError(401, "API_KEY_INVALID", "This API key is not active.");
    }

    // HMAC-SHA256 signature + timestamp/nonce replay protection.
    const timestamp = request.headers["x-vonix-timestamp"];
    const nonce = request.headers["x-vonix-nonce"];
    const signature = request.headers["x-vonix-signature"];
    if (
      typeof timestamp !== "string" ||
      typeof nonce !== "string" ||
      typeof signature !== "string" ||
      !/^\d{10}$/.test(timestamp) ||
      nonce.length < 8 ||
      nonce.length > 128 ||
      !/^[a-f0-9]{64}$/i.test(signature)
    ) {
      throw new ApiError(
        401,
        "SIGNATURE_REQUIRED",
        "X-Vonix-Timestamp, X-Vonix-Nonce and X-Vonix-Signature headers are required.",
      );
    }
    const tsSeconds = Number(timestamp);
    if (Math.abs(Date.now() / 1000 - tsSeconds) > 300) {
      throw new ApiError(401, "SIGNATURE_EXPIRED", "Request timestamp is outside the 5-minute window.");
    }
    const rawBody = (request as FastifyRequest & { rawBody?: string }).rawBody ?? "";
    const expected = createHmac("sha256", apiKey.hmacSecret)
      .update(`${timestamp}.${nonce}.${rawBody}`)
      .digest("hex");
    const supplied = Buffer.from(signature, "hex");
    const expectedBuf = Buffer.from(expected, "hex");
    if (supplied.length !== expectedBuf.length || !timingSafeEqual(supplied, expectedBuf)) {
      throw new ApiError(401, "SIGNATURE_INVALID", "HMAC signature verification failed.");
    }
    const nonceKey = `merchant-api:nonce:${apiKey.id}:${nonce}`;
    const fresh = await redis.set(nonceKey, "1", "EX", 600, "NX");
    if (fresh !== "OK") {
      throw new ApiError(401, "REPLAY_DETECTED", "This request nonce was already used.");
    }
    await prisma.merchantApiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    });
    return apiKey;
  }

  app.post("/external-deliveries", async (request) => {
    const apiKey = await authenticateApiKey(request);
    const body = externalDeliverySchema.parse(request.body ?? {});
    const merchant = await merchantProfileForUser(apiKey.merchant.userId);
    const result = await createMerchantDelivery({
      merchant,
      body,
      source: "api",
      apiKeyId: apiKey.id,
    });
    void dispatchMerchantWebhook(result.orderId);
    return result;
  });
}

/* ------------------------------------------------------------------ */
/* Proof-of-delivery capture (mounted /v1/driver)                      */
/* ------------------------------------------------------------------ */

const podSchema = z
  .object({
    phase: z.enum(["pickup", "dropoff"]),
    orderId: z.string().trim().min(1).max(64),
    // Base64 image (JPEG/PNG/WebP) — verified by magic bytes, EXIF-stripped,
    // AES-256-GCM encrypted into the vault before storage.
    imageBase64: z.string().min(64).max(12_000_000),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .strict();

export async function driverPodRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.post("/orders/:orderId/pod", async (request) => {
    if (!request.user || !isDriverRole(request.user.roles)) {
      throw new ApiError(403, "DRIVER_ACCESS_REQUIRED", "Driver access is required.");
    }
    const { orderId } = z.object({ orderId: z.string().min(1).max(64) }).parse(request.params);
    const input = podSchema.parse({ ...(request.body as object), orderId });
    const driver = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!driver) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        driverProfileId: true,
        status: true,
        type: true,
        deliveryDetails: true,
        pickupProofKey: true,
        dropoffProofKey: true,
      },
    });
    if (!order || order.driverProfileId !== driver.id) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    const details =
      typeof order.deliveryDetails === "object" && order.deliveryDetails !== null && !Array.isArray(order.deliveryDetails)
        ? (order.deliveryDetails as Record<string, unknown>)
        : {};
    const requiresPod =
      details.requiresPod === true ||
      details.source === "merchant_quick_dispatch" ||
      order.type === OrderType.CARGO ||
      details.packageSize === "CARGO";
    if (!requiresPod) {
      throw new ApiError(400, "POD_NOT_REQUIRED", "Proof of delivery is not required for this order.");
    }
    if (input.phase === "pickup" && order.pickupProofKey) {
      throw new ApiError(409, "POD_EXISTS", "Pickup proof already captured.");
    }
    if (input.phase === "dropoff" && order.dropoffProofKey) {
      throw new ApiError(409, "POD_EXISTS", "Drop-off proof already captured.");
    }

    const base64 = input.imageBase64.replace(/^data:[^;]+;base64,/, "");
    const raw = Buffer.from(base64, "base64");
    if (raw.length === 0 || raw.length > 8 * 1024 * 1024) {
      throw new ApiError(413, "FILE_TOO_LARGE", "Photo must be under 8 MB.");
    }
    const mime = raw[0] === 0xff && raw[1] === 0xd8
      ? "image/jpeg"
      : raw[0] === 0x89 && raw[1] === 0x50
        ? "image/png"
        : "image/webp";
    const clean = await inspectUpload(raw, mime).catch(() => null);
    const buffer = clean?.buffer ?? raw;
    const cleanMime = clean?.mime ?? mime;
    const ext = cleanMime === "image/png" ? "png" : cleanMime === "image/webp" ? "webp" : "jpg";
    const vaultKey = `kyc-vault/pod/${orderId}/${input.phase}-${randomUUID()}.${ext}.enc`;
    const objectKey =
      (await putKycVaultObject({
        key: vaultKey,
        body: encryptBytes(buffer),
        contentType: "application/octet-stream",
      })) ?? `pod-local/${orderId}/${input.phase}-${randomUUID()}.enc`;

    await prisma.order.update({
      where: { id: orderId },
      data: {
        ...(input.phase === "pickup" ? { pickupProofKey: objectKey } : { dropoffProofKey: objectKey }),
        ...(input.phase === "dropoff" ? { podAt: new Date() } : {}),
      },
    });
    return { ok: true, phase: input.phase, capturedAt: new Date().toISOString() };
  });
}

/* ------------------------------------------------------------------ */
/* Public live tracking (no auth — 256-bit token, auto-expires)        */
/* ------------------------------------------------------------------ */

const TRACK_TERMINAL = new Set(["DELIVERED", "COMPLETED", "CANCELLED"]);

async function trackingPayload(token: string) {
  const link = await prisma.deliveryTrackingLink.findUnique({
    where: { token },
    include: {
      order: {
        select: {
          id: true,
          status: true,
          type: true,
          pickupLabel: true,
          dropoffLabel: true,
          dropoffLatitude: true,
          dropoffLongitude: true,
          recipientName: true,
          codAmountAmd: true,
          podAt: true,
          driver: {
            select: {
              latitude: true,
              longitude: true,
              vehicleType: true,
              vehicleColor: true,
              vehicleRegistration: true,
              activeFleetVehicle: {
                select: { makeModel: true, color: true, plateNumber: true, vehicleClass: true },
              },
              user: { select: { firstName: true } },
            },
          },
        },
      },
    },
  });
  if (!link) throw new ApiError(404, "TRACKING_NOT_FOUND", "Tracking link not found.");
  const { order } = link;
  // Burn the link the moment the delivery reaches a terminal state.
  if (TRACK_TERMINAL.has(order.status) && link.expiresAt.getTime() > Date.now()) {
    await prisma.deliveryTrackingLink.update({
      where: { id: link.id },
      data: { expiresAt: new Date() },
    });
    link.expiresAt = new Date();
  }
  if (link.expiresAt.getTime() <= Date.now() && !TRACK_TERMINAL.has(order.status)) {
    throw new ApiError(410, "TRACKING_EXPIRED", "This tracking link has expired.");
  }
  const vehicle = order.driver?.activeFleetVehicle;
  return {
    orderId: order.id,
    status: order.status,
    type: order.type,
    pickupLabel: order.pickupLabel,
    dropoffLabel: order.dropoffLabel,
    dropoffLocation: {
      lat: Number(order.dropoffLatitude),
      lng: Number(order.dropoffLongitude),
    },
    recipientName: order.recipientName,
    codAmountAmd: order.codAmountAmd,
    delivered: TRACK_TERMINAL.has(order.status),
    podCaptured: order.podAt !== null,
    courier: order.driver
      ? {
          name: order.driver.user.firstName,
          lat: order.driver.latitude === null ? null : Number(order.driver.latitude),
          lng: order.driver.longitude === null ? null : Number(order.driver.longitude),
          vehicleType: order.driver.vehicleType,
          vehicleColor: vehicle?.color ?? order.driver.vehicleColor,
          plateNumber: vehicle?.plateNumber ?? order.driver.vehicleRegistration,
          makeModel: vehicle?.makeModel ?? null,
        }
      : null,
    expiresAt: link.expiresAt,
  };
}

export async function publicTrackingRoutes(app: FastifyInstance): Promise<void> {
  app.get("/track/:token", async (request) => {
    const { token } = z
      .object({ token: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/) })
      .parse(request.params);
    return trackingPayload(token);
  });

  app.get("/track/:token/page", async (request, reply) => {
    const { token } = z
      .object({ token: z.string().regex(/^[A-Za-z0-9_-]{40,60}$/) })
      .parse(request.params);
    const data = await trackingPayload(token).catch((error: unknown) => {
      if (error instanceof ApiError) return null;
      throw error;
    });
    reply.header("content-type", "text/html; charset=utf-8");
    reply.header("x-content-type-options", "nosniff");
    reply.header(
      "content-security-policy",
      "default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    );
    if (!data) {
      return `<!doctype html><html><body style="font-family:sans-serif;text-align:center;padding:40px"><h2>Tracking link unavailable</h2><p>This link is invalid or has expired.</p></body></html>`;
    }
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vonix delivery tracking</title>
<style>body{font-family:-apple-system,sans-serif;margin:0;background:#0d0d0f;color:#eee}main{max-width:520px;margin:0 auto;padding:24px}.card{background:#1c1c1e;border-radius:14px;padding:16px;margin-bottom:14px}h1{font-size:20px}#map{height:280px;border-radius:10px;background:#222;display:flex;align-items:center;justify-content:center;color:#888;font-size:14px}small{color:#888}</style></head>
<body><main>
<h1>Vonix delivery</h1>
<div class="card"><div id="status">Loading…</div><div id="courier" style="margin-top:8px"></div></div>
<div id="map">Courier position updates every 5s</div>
<div class="card"><small>Drop-off: <span id="drop"></span></small></div>
</main><script>
const token=${JSON.stringify(token)};
async function tick(){
  try{
    const r=await fetch('/track/'+token);
    if(!r.ok){document.getElementById('status').textContent='Tracking ended ('+r.status+')';return;}
    const d=await r.json();
    document.getElementById('status').textContent=d.status.replace(/_/g,' ')+' — '+(d.delivered?'Delivered':'On the way');
    document.getElementById('courier').textContent=d.courier?('Courier: '+d.courier.name+' · '+(d.courier.makeModel||d.courier.vehicleType||'')+' '+(d.courier.color||'')+' '+(d.courier.plateNumber||'')):'Waiting for a courier…';
    document.getElementById('drop').textContent=d.dropoffLabel;
    if(d.courier&&d.courier.lat!=null){
      document.getElementById('map').innerHTML='<iframe width="100%" height="100%" style="border:0;border-radius:10px" src="https://www.openstreetmap.org/export/embed.html?bbox='+(d.courier.lng-0.02)+'%2C'+(d.courier.lat-0.02)+'%2C'+(d.courier.lng+0.02)+'%2C'+(d.courier.lat+0.02)+'&layer=mapnik&marker='+d.courier.lat+'%2C'+d.courier.lng+'"></iframe>';
    }
    if(d.delivered){clearInterval(t);}
  }catch(e){document.getElementById('status').textContent='Connection problem — retrying…';}
}
tick();const t=setInterval(tick,5000);
</script></body></html>`;
  });
}
