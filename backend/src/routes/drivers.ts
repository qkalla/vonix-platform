import {
  DriverDocumentType,
  LivenessStatus,
  OrderStatus,
  Role,
  ServiceTier,
  StoreOrderStatus,
  VerificationStatus,
  VehicleType,
} from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { onlineSchema } from "../schemas.js";
import { prisma } from "../db.js";
import { eligibleOrderTypes } from "../dispatchService.js";

const vehicleSchema = z.object({
  vehicleType: z.enum(VehicleType),
  vehicleRegistration: z.string().trim().min(2).max(32),
  serviceTier: z.enum(ServiceTier).optional(),
  vehicleMake: z.string().trim().min(1).max(40).optional(),
  vehicleModel: z.string().trim().min(1).max(60).optional(),
  vehicleYear: z.number().int().min(1990).max(2100).optional(),
  vehicleColor: z.string().trim().min(1).max(40).optional(),
}).strict();
const driverDocumentSchema = z.object({
  type: z.enum(DriverDocumentType),
  objectKey: z.string().trim().min(1).max(512).refine(
    (value) => !value.includes("..") && !value.includes("\\") && !/[\u0000-\u001f]/.test(value),
    "Document reference is invalid.",
  ),
  biometricSessionId: z.string().trim().min(8).max(256).optional(),
}).strict();

const isDriverRole = (roles: Role[]) => roles.some((role) =>
  role === Role.RIDE_DRIVER || role === Role.MOPED_COURIER || role === Role.CARGO_DRIVER,
);

export async function driverRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.get("/me", async (request) => {
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: {
        id: true,
        vehicleType: true,
        vehicleMake: true,
        vehicleModel: true,
        vehicleYear: true,
        vehicleColor: true,
        vehicleRegistration: true,
        thermalBagVerified: true,
        rating: true,
        completedTrips: true,
        isOnline: true,
      },
    });
    if (!profile) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    return { driver: profile };
  });

  app.patch("/me/online", async (request) => {
    const { isOnline } = onlineSchema.parse(request.body);
    if (isOnline) {
      const profile = await prisma.driverProfile.findUnique({
        where: { userId: request.user.sub },
        select: { isVerified: true },
      });
      if (!profile) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
      if (!profile.isVerified) {
        throw new ApiError(403, "DRIVER_NOT_VERIFIED", "Driver verification is required before going online.");
      }
    }
    const profile = await prisma.driverProfile.updateMany({
      where: { userId: request.user.sub },
      data: { isOnline },
    });
    if (!profile.count) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    return { isOnline };
  });

  app.put("/me/vehicle", async (request) => {
    const input = vehicleSchema.parse(request.body);
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, isOnline: true },
    });
    if (!profile) {
      throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    }
    if (profile.isOnline) {
      throw new ApiError(
        409,
        "DRIVER_MUST_GO_OFFLINE",
        "Go offline before changing your vehicle service category.",
      );
    }
    const activeOrder = await prisma.order.findFirst({
      where: {
        driverProfileId: profile.id,
        isQueued: false,
        status: {
          in: [
            OrderStatus.ACCEPTED,
            OrderStatus.DRIVER_EN_ROUTE,
            OrderStatus.ARRIVED_AT_PICKUP,
            OrderStatus.PREPARING,
            OrderStatus.READY_FOR_PICKUP,
            OrderStatus.READY_FOR_DELIVERY,
            OrderStatus.PICKED_UP,
            OrderStatus.IN_TRANSIT,
          ],
        },
      },
      select: { id: true },
    });
    if (activeOrder) {
      throw new ApiError(
        409,
        "ACTIVE_ORDER",
        "Complete the active order before changing your service category.",
      );
    }
    const serviceTier =
      input.serviceTier ??
      (input.vehicleType === VehicleType.CAR
        ? ServiceTier.START
        : input.vehicleType === VehicleType.MOPED ||
            input.vehicleType === VehicleType.MOTORCYCLE
          ? ServiceTier.MOPED_EXPRESS
          : ServiceTier.CARGO);
    if (
      eligibleOrderTypes({
        roles: request.user.roles,
        vehicleType: input.vehicleType,
        serviceTier,
      }).length === 0
    ) {
      throw new ApiError(
        400,
        "INVALID_SERVICE_TIER",
        "The selected service category does not match your driver role and vehicle.",
      );
    }
    const { vehicleType, vehicleRegistration, vehicleMake, vehicleModel, vehicleYear, vehicleColor } = input;
    await prisma.driverProfile.update({
      where: { id: profile.id },
      data: {
        vehicleType,
        vehicleRegistration,
        serviceTier,
        ...(vehicleMake !== undefined ? { vehicleMake } : {}),
        ...(vehicleModel !== undefined ? { vehicleModel } : {}),
        ...(vehicleYear !== undefined ? { vehicleYear } : {}),
        ...(vehicleColor !== undefined ? { vehicleColor } : {}),
      },
    });
    return { updated: true };
  });

  app.get("/me/documents", async (request) => {
    if (!isDriverRole(request.user.roles)) {
      throw new ApiError(403, "FORBIDDEN", "Driver access is required.");
    }
    const driver = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true },
    });
    if (!driver) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    const documents = await prisma.driverDocument.findMany({
      where: { driverProfileId: driver.id },
      select: {
        id: true,
        type: true,
        objectKey: true,
        status: true,
        submittedAt: true,
        reviewedAt: true,
      },
      orderBy: { submittedAt: "desc" },
    });
    return { documents };
  });

  app.post("/me/documents", async (request, reply) => {
    if (!isDriverRole(request.user.roles)) {
      throw new ApiError(403, "FORBIDDEN", "Driver access is required.");
    }
    const input = driverDocumentSchema.parse(request.body);
    const prefix = `driver-documents/${request.user.sub}/`;
    if (!input.objectKey.startsWith(prefix) || input.objectKey.includes("..")) {
      throw new ApiError(400, "INVALID_DOCUMENT_REFERENCE", "Document reference is invalid.");
    }
    if (input.type === DriverDocumentType.SELFIE && !input.biometricSessionId) {
      throw new ApiError(400, "BIOMETRIC_SESSION_REQUIRED", "A biometric verification session is required for selfie submissions.");
    }
    const driver = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: { id: true, userId: true },
    });
    if (!driver) throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
    const document = await prisma.$transaction(async (tx) => {
      const created = await tx.driverDocument.create({
        data: {
          driverProfileId: driver.id,
          type: input.type,
          objectKey: input.objectKey,
          ...(input.biometricSessionId
            ? { biometricSessionId: input.biometricSessionId }
            : {}),
        },
        select: {
          id: true,
          type: true,
          status: true,
          submittedAt: true,
        },
      });
      await tx.driverProfile.update({
        where: { id: driver.id },
        data: {
          isVerified: false,
          isOnline: false,
          verificationStatus: VerificationStatus.PENDING_REVIEW,
          ...(input.type === DriverDocumentType.SELFIE
            ? { livenessStatus: LivenessStatus.PENDING }
            : {}),
        },
      });
      await tx.user.update({
        where: { id: driver.userId },
        data: { verificationStatus: VerificationStatus.PENDING_REVIEW },
      });
      return created;
    });
    return reply.code(201).send({ document });
  });

  app.get("/available-orders", async (request) => {
    if (!isDriverRole(request.user.roles)) {
      throw new ApiError(403, "FORBIDDEN", "Driver access is required.");
    }
    const driver = await prisma.driverProfile.findUnique({
      where: { userId: request.user.sub },
      select: {
        vehicleType: true,
        serviceTier: true,
        isOnline: true,
        user: { select: { roles: true } },
      },
    });
    if (!driver?.isOnline) return { orders: [] };
    const types = eligibleOrderTypes({
      roles: driver.user.roles,
      vehicleType: driver.vehicleType,
      serviceTier: driver.serviceTier,
    });
    if (!types.length || !driver.serviceTier) return { orders: [] };
    const orders = await prisma.order.findMany({
      where: {
        status: "REQUESTED",
        type: { in: types },
        serviceTier: driver.serviceTier,
        OR: [
          { merchantId: null },
          { storeStatus: StoreOrderStatus.READY_FOR_PICKUP },
        ],
      },
      select: {
        id: true,
        type: true,
        pickupLabel: true,
        pickupLatitude: true,
        pickupLongitude: true,
        dropoffLabel: true,
        dropoffLatitude: true,
        dropoffLongitude: true,
        fareAmd: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
      take: 50,
    });
    return { orders };
  });
}
