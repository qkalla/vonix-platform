import {
  DriverDocumentStatus,
  DriverDocumentType,
  OrderStatus,
  OrderType,
  Prisma,
  Role,
  ServiceTier,
  StoreOrderStatus,
  VehicleType,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { orderIdSchema, publicOrderNumber, sectorSequenceForOrder } from "../entityIds.js";
import { wakeDriverRecoveryScan } from "../scanFlags.js";
import { rolesMatchCurrentAccount } from "../accessControl.js";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { DRIVER_CASH_DEBT_LIMIT_AMD } from "../driverCashDebt.js";
import { assertDebtAllowsDispatch } from "../accountLifecycle.js";
import { requireIdempotencyKey } from "../idempotency.js";
import {
  acquireOrderOfferLock,
  claimMopedDispatchOffer,
  getMopedDispatchOffer,
  redis,
  rejectMopedDispatchOffer,
  releaseMopedDispatchOffer,
  releaseOrderOfferLock,
  searchNearbyDrivers,
} from "../redis.js";
import {
  calculateDriverDispatchScore,
  canDriverServeOrder,
  MOPED_DELIVERY_DISPATCH_RADIUS_METERS,
  MOPED_DISPATCH_MAX_ETA_SECONDS,
  dispatchOriginForOrder,
  getRoadEtaSeconds,
  rankNearbyDispatchCandidates,
  type DispatchQualification,
} from "../dispatchService.js";
import { publishOrderStatus } from "../websocket/tracking.js";
import { isTrustedArrivalLocation } from "../locationIntegrity.js";
import { settleCompletedOrder } from "../orderSettlement.js";

const deliveryTypes = [
  OrderType.EXPRESS_MOPED,
  OrderType.FOOD_DELIVERY,
  OrderType.GROCERY_PICKUP,
  OrderType.PHARMA_PRESCRIPTION,
] as const;

const orderSelect = {
  customerId: true,
  id: true,
  merchantId: true,
  driverProfileId: true,
  merchant: {
    select: {
      businessName: true,
      address: true,
      latitude: true,
      longitude: true,
      category: true,
    },
  },
  type: true,
  serviceTier: true,
  status: true,
  isOnHold: true,
  storeStatus: true,
  pickupLabel: true,
  pickupLatitude: true,
  pickupLongitude: true,
  dropoffLabel: true,
  dropoffLatitude: true,
  dropoffLongitude: true,
  fareAmd: true,
  coinRedemptionAmd: true,
  welcomeDiscountAmd: true,
  deferredCancellationFeeAmd: true,
  driverTipAmd: true,
  waitingChargeAmd: true,
  deliveryFeeAmd: true,
  serviceFeeAmd: true,
  pickupArrivedAt: true,
  pickupDepartedAt: true,
  dropoffArrivedAt: true,
  settledAt: true,
  paymentMethod: true,
  deliveryDetails: true,
  dispatchScheduledAt: true,
  pickupVerifiedAt: true,
  createdAt: true,
  items: {
    select: {
      itemName: true,
      quantity: true,
      unitPriceAmd: true,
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
} as const;

type CourierOrder = Prisma.OrderGetPayload<{ select: typeof orderSelect }>;

const profileSelect = {
  id: true,
  isOnline: true,
  cashDebtAmd: true,
  dispatchBlockedUntil: true,
  isVerified: true,
  rating: true,
  completedTrips: true,
  vehicleType: true,
  serviceTier: true,
  latitude: true,
  longitude: true,
  locationAccuracyM: true,
  locationRecordedAt: true,
  thermalBagVerified: true,
  documents: { select: { status: true } },
  user: { select: { roles: true } },
} as const;

function requireCourierRole(roles: Role[]): void {
  if (!roles.includes(Role.MOPED_COURIER)) {
    throw new ApiError(403, "MOPED_COURIER_ACCESS_REQUIRED", "Moped courier access is required.");
  }
}

async function requireCourier(userId: string, roles: Role[]) {
  requireCourierRole(roles);
  const driver = await prisma.driverProfile.findUnique({
    where: { userId },
    select: profileSelect,
  });
  if (!driver) {
    throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Courier profile not found.");
  }
  if (!rolesMatchCurrentAccount(roles, driver.user.roles)) {
    throw new ApiError(403, "ROLE_CLAIMS_STALE", "Sign in again to refresh account permissions.");
  }
  return driver;
}

function qualification(driver: {
  user: { roles: Role[] };
  vehicleType: VehicleType | null;
  serviceTier: ServiceTier | null;
}): DispatchQualification {
  return {
    roles: driver.user.roles,
    vehicleType: driver.vehicleType,
    serviceTier: driver.serviceTier,
  };
}

function point(lat: unknown, lng: unknown) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("Courier order has invalid coordinates.");
  }
  return { lat: latitude, lng: longitude };
}

function distanceMeters(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latDelta = radians(to.lat - from.lat);
  const lngDelta = radians(to.lng - from.lng);
  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(lngDelta / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function reviewStatus(driver: {
  isVerified: boolean;
  documents: { status: DriverDocumentStatus }[];
}): "not_started" | "pending" | "approved" | "rejected" {
  if (driver.isVerified) return "approved";
  if (driver.documents.some((document) => document.status === DriverDocumentStatus.REJECTED)) {
    return "rejected";
  }
  return driver.documents.length ? "pending" : "not_started";
}

function weightKg(order: NonNullable<CourierOrder>): number {
  const catalogWeight =
    order.items.reduce(
      (sum, item) =>
        sum + ((item.catalogItem?.weightGrams ?? 0) * item.quantity) / 1000,
      0,
    );
  const details =
    typeof order.deliveryDetails === "object" &&
    order.deliveryDetails !== null &&
    !Array.isArray(order.deliveryDetails)
      ? order.deliveryDetails
      : null;
  const declaredPackageWeight =
    details &&
    typeof details.packageWeightKg === "number" &&
    details.packageWeightKg > 0
      ? details.packageWeightKg
      : 0;
  const packageType =
    details && typeof details.packageType === "string"
      ? details.packageType.toUpperCase()
      : "";
  const packageWeight =
    declaredPackageWeight ||
    (packageType === "ENVELOPE"
      ? 1
      : packageType === "SMALL_BOX"
        ? 5
        : packageType === "THERMAL_BAG"
          ? 10
          : 0);
  return Math.round((catalogWeight + packageWeight) * 100) / 100;
}

function deliveryStatus(status: OrderStatus) {
  switch (status) {
    case OrderStatus.ACCEPTED:
      return "accepted" as const;
    case OrderStatus.DRIVER_EN_ROUTE:
      return "en_route_pickup" as const;
    case OrderStatus.ARRIVED_AT_PICKUP:
      return "arrived" as const;
    case OrderStatus.READY_FOR_DELIVERY:
    case OrderStatus.PICKED_UP:
      return "collected" as const;
    case OrderStatus.IN_TRANSIT:
      return "in_transit" as const;
    case OrderStatus.DELIVERED:
    case OrderStatus.COMPLETED:
      return "delivered" as const;
    default:
      return null;
  }
}

async function toDelivery(order: NonNullable<CourierOrder>) {
  const pickup = dispatchOriginForOrder({
    type: order.type,
    pickup: point(order.pickupLatitude, order.pickupLongitude),
    merchantLocation: order.merchant
      ? point(order.merchant.latitude, order.merchant.longitude)
      : null,
  });
  const dropoff = point(order.dropoffLatitude, order.dropoffLongitude);
  const status = deliveryStatus(order.status);
  if (!status) throw new Error(`Unsupported courier order status: ${order.status}`);
  return {
    deliveryId: order.id,
    orderNumber: publicOrderNumber({ ...order, sectorSequence: await sectorSequenceForOrder(order) }),
    status,
    isOnHold: order.isOnHold,
    fareAmd: order.fareAmd,
    driverPayoutAmd: Math.round(
      (
        order.merchantId
          ? order.deliveryFeeAmd
          : order.fareAmd
      ) * 0.86,
    ) + order.driverTipAmd + order.waitingChargeAmd,
    distanceMeters: distanceMeters(pickup, dropoff),
    restaurant: order.merchant?.businessName ?? order.pickupLabel,
    packageCategory: order.merchant?.category ?? order.type,
    packageWeightKg: weightKg(order),
    pickup: { label: order.merchant?.address ?? order.pickupLabel, location: pickup },
    dropoff: { label: order.dropoffLabel, location: dropoff },
    pickupVerificationRequired: order.merchantId !== null,
    pickupVerified: order.pickupVerifiedAt !== null,
    itemSummary: order.items.map((item) => `${item.quantity} × ${item.itemName}`).join(", "),
  };
}

const idParams = z.object({ deliveryId: orderIdSchema }).strict();
const statusBody = z.object({
  status: z.enum(["en_route_pickup", "arrived", "collected", "in_transit", "delivered"]),
}).strict();

const courierDocumentRoot = fileURLToPath(
  new URL("../../private-uploads/courier-documents/", import.meta.url)
);

const mopedDocumentKinds: Record<string, DriverDocumentType> = {
  identity_front: DriverDocumentType.GOVERNMENT_ID_FRONT,
  identity_back: DriverDocumentType.GOVERNMENT_ID_BACK,
  license_front: DriverDocumentType.DRIVER_LICENSE,
  license_back: DriverDocumentType.DRIVER_LICENSE,
  vehicle_registration: DriverDocumentType.VEHICLE_REGISTRATION,
  insulated_bag_photo: DriverDocumentType.DELIVERY_BAG,
};

const mopedLicenseCategories = new Set(["A", "AM", "A1"]);

function mopedDocumentFormat(buffer: Buffer, mimeType: string): "jpg" | "png" | "pdf" {
  const type = mimeType.toLowerCase();
  if (
    type === "image/jpeg" &&
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return "jpg";
  if (
    type === "image/png" &&
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  if (
    type === "application/pdf" &&
    buffer.subarray(0, 5).toString("ascii") === "%PDF-"
  )
    return "pdf";
  throw new ApiError(
    400,
    "DOCUMENT_FORMAT_NOT_SUPPORTED",
    "Upload a valid JPEG, PNG, or PDF document."
  );
}

export async function mopedCourierRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => app.authenticate(request));

  app.post("/applications", async (request, reply) => {
    const driver = await requireCourier(request.user.sub, request.user.roles);
    let applicationId: string | undefined;
    let licenseCategory: string | undefined;
    let licensePlate: string | undefined;
    let insulatedBagVerified: string | undefined;
    const uploads = new Map<
      string,
      { buffer: Buffer; mimeType: string }
    >();
    for await (const part of request.parts()) {
      if (part.type === "file") {
        const documentType = mopedDocumentKinds[part.fieldname];
        if (!documentType || uploads.has(part.fieldname)) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Provide each courier document once."
          );
        }
        let buffer: Buffer;
        try {
          buffer = await part.toBuffer();
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "FST_REQ_FILE_TOO_LARGE"
          ) {
            throw new ApiError(
              413,
              "DOCUMENT_TOO_LARGE",
              "Courier documents must be 10 MB or smaller."
            );
          }
          throw error;
        }
        if (buffer.length === 0) {
          throw new ApiError(
            400,
            "INVALID_DOCUMENT_UPLOAD",
            "Document files must not be empty."
          );
        }
        uploads.set(part.fieldname, {
          buffer,
          mimeType: part.mimetype.toLowerCase(),
        });
      } else if (typeof part.value === "string") {
        if (part.fieldname === "applicationId") applicationId = part.value.trim();
        else if (part.fieldname === "licenseCategory") licenseCategory = part.value.trim().toUpperCase();
        else if (part.fieldname === "licensePlate") licensePlate = part.value.trim();
        else if (part.fieldname === "insulatedBagVerified") insulatedBagVerified = part.value;
        else {
          throw new ApiError(400, "INVALID_APPLICATION", "Application fields are invalid.");
        }
      }
    }
    if (!applicationId || applicationId !== driver.id) {
      throw new ApiError(404, "APPLICATION_NOT_FOUND", "Courier application not found.");
    }
    if (!licenseCategory || !mopedLicenseCategories.has(licenseCategory)) {
      throw new ApiError(400, "INVALID_LICENSE_CATEGORY", "Choose licence category A, AM, or A1.");
    }
    if (!licensePlate || licensePlate.length > 32) {
      throw new ApiError(400, "INVALID_LICENSE_PLATE", "A valid number plate is required.");
    }
    if (insulatedBagVerified !== "true") {
      throw new ApiError(400, "BAG_CONFIRMATION_REQUIRED", "Confirm you have an insulated delivery bag.");
    }
    const requiredKinds = Object.keys(mopedDocumentKinds);
    const missing = requiredKinds.filter((kind) => !uploads.has(kind));
    if (missing.length > 0) {
      throw new ApiError(
        400,
        "DOCUMENTS_INCOMPLETE",
        `Missing courier documents: ${missing.join(", ")}.`
      );
    }

    const directory = resolve(courierDocumentRoot, driver.id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const storedKeys: { type: DriverDocumentType; objectKey: string }[] = [];
    for (const [kind, upload] of uploads) {
      const extension = mopedDocumentFormat(upload.buffer, upload.mimeType);
      const filename = `${randomUUID()}.${extension}`;
      const absolutePath = join(directory, filename);
      await writeFile(absolutePath, upload.buffer, { flag: "wx", mode: 0o600 });
      storedKeys.push({
        type: mopedDocumentKinds[kind]!,
        objectKey: `courier-documents/${driver.id}/${filename}`,
      });
    }
    await prisma.$transaction(async (tx) => {
      for (const stored of storedKeys) {
        await tx.driverDocument.create({
          data: {
            driverProfileId: driver.id,
            type: stored.type,
            objectKey: stored.objectKey,
          },
        });
      }
      await tx.driverProfile.update({
        where: { id: driver.id },
        data: {
          vehicleType: VehicleType.MOPED,
          serviceTier: ServiceTier.MOPED_EXPRESS,
          vehicleRegistration: licensePlate,
          thermalBagVerified: true,
          mopedLicenseCategory: licenseCategory,
          isVerified: false,
          isOnline: false,
          verificationStatus: "PENDING_REVIEW",
        },
      });
    });
    return reply.code(201).send({
      applicationId: driver.id,
      status: "pending",
    });
  });

  app.get("/dashboard", async (request) => {
    const driver = await requireCourier(request.user.sub, request.user.roles);
    if (!driver.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Courier verification is required before viewing operational data.",
      );
    }
    const qualificationValue = qualification(driver);
    const [activeOrder, pendingOrders] = await Promise.all([
      prisma.order.findFirst({
        where: {
          driverProfileId: driver.id,
          isQueued: false,
          status: {
            in: [
              OrderStatus.ACCEPTED,
              OrderStatus.DRIVER_EN_ROUTE,
              OrderStatus.ARRIVED_AT_PICKUP,
              OrderStatus.READY_FOR_DELIVERY,
              OrderStatus.PICKED_UP,
              OrderStatus.IN_TRANSIT,
            ],
          },
        },
        select: orderSelect,
        orderBy: { updatedAt: "desc" },
      }),
      driver.isOnline &&
      driver.isVerified &&
      driver.cashDebtAmd < DRIVER_CASH_DEBT_LIMIT_AMD &&
      (!driver.dispatchBlockedUntil ||
        driver.dispatchBlockedUntil.getTime() <= Date.now())
        ? prisma.order.findMany({
            where: {
              status: OrderStatus.REQUESTED,
              isOnHold: false,
              driverProfileId: null,
              type: { in: [...deliveryTypes] },
              OR: [
                { merchantId: null },
                { storeStatus: StoreOrderStatus.READY_FOR_PICKUP },
                {
                  merchantId: { not: null },
                  dispatchScheduledAt: { lte: new Date() },
                },
              ],
            },
            select: orderSelect,
            orderBy: { createdAt: "asc" },
            take: 100,
          })
        : Promise.resolve([]),
    ]);
    const candidates = (activeOrder ? [] : pendingOrders)
      .filter((order) => canDriverServeOrder(qualificationValue, order))
      .map((order) => ({
        order,
        pickup: dispatchOriginForOrder({
          type: order.type,
          pickup: point(order.pickupLatitude, order.pickupLongitude),
          merchantLocation: order.merchant
            ? point(order.merchant.latitude, order.merchant.longitude)
            : null,
        }),
      }));
    let offers: Omit<Awaited<ReturnType<typeof toDelivery>>, "status">[] = [];
    const globalWinners = new Map<string, string>();
    const offerExpiresAtByOrder = new Map<string, string>();
    const currentLocation =
      driver.latitude !== null && driver.longitude !== null
        ? point(driver.latitude, driver.longitude)
        : null;
    if (currentLocation && candidates.length) {
      const inRadar = await searchNearbyDrivers({
        latitude: currentLocation.lat,
        longitude: currentLocation.lng,
        radiusMeters: 5_000,
      });
      if (!inRadar.some((candidate) => candidate.driverId === driver.id)) {
        return {
          online: driver.isOnline,
          documentsStatus: reviewStatus(driver),
          courierLocation: currentLocation,
          offers: [],
          activeDelivery: activeOrder ? await toDelivery(activeOrder) : null,
        };
      }
      const orderRadar = await Promise.all(
        candidates.map(async ({ order, pickup }) => ({
          order,
          pickup,
          nearby: await searchNearbyDrivers({
            latitude: pickup.lat,
            longitude: pickup.lng,
            radiusMeters: MOPED_DELIVERY_DISPATCH_RADIUS_METERS,
            limit: 1_000,
          }),
        })),
      );
      const nearbyDriverIds = [...new Set(
        orderRadar.flatMap(({ nearby }) => nearby.map(({ driverId }) => driverId)),
      )];
      const availableDrivers = await prisma.driverProfile.findMany({
        where: {
          id: { in: nearbyDriverIds },
          isOnline: true,
          isVerified: true,
          cashDebtAmd: { lt: DRIVER_CASH_DEBT_LIMIT_AMD },
          OR: [
            { dispatchBlockedUntil: null },
            { dispatchBlockedUntil: { lte: new Date() } },
          ],
          activeOrders: {
            none: {
              isQueued: false,
              status: {
                in: [
                  OrderStatus.ACCEPTED,
                  OrderStatus.DRIVER_EN_ROUTE,
                  OrderStatus.ARRIVED_AT_PICKUP,
                  OrderStatus.READY_FOR_DELIVERY,
                  OrderStatus.PICKED_UP,
                  OrderStatus.IN_TRANSIT,
                ],
              },
            },
          },
          latitude: { not: null },
          longitude: { not: null },
          user: {
            is: {
              roles: { has: Role.MOPED_COURIER },
            },
          },
        },
        select: profileSelect,
      });
      const metricData = await Promise.all(
        availableDrivers.map(async (candidate) => {
          const [accepted, rejected] = await redis.hmget(
            `driver:dispatch:metrics:${candidate.id}`,
            "accepted",
            "rejected",
          );
          const acceptedCount = Number(accepted ?? 0);
          const rejectedCount = Number(rejected ?? 0);
          return {
            candidate,
            acceptanceRate:
              acceptedCount + rejectedCount > 0
                ? acceptedCount / (acceptedCount + rejectedCount)
                : 1,
          };
        }),
      );
      for (const { order, pickup, nearby } of orderRadar) {
        let currentOffer = await getMopedDispatchOffer(order.id);
        if (currentOffer.targetDriverId) {
          const targetIsAvailable = metricData.some(
            ({ candidate }) => candidate.id === currentOffer.targetDriverId,
          );
          if (!targetIsAvailable) {
            await rejectMopedDispatchOffer(
              order.id,
              currentOffer.targetDriverId,
            );
            currentOffer = {
              targetDriverId: null,
              startedAtMs: null,
              expiresAt: null,
            };
          } else {
            globalWinners.set(order.id, currentOffer.targetDriverId);
            if (currentOffer.expiresAt) {
              offerExpiresAtByOrder.set(order.id, currentOffer.expiresAt);
            }
            continue;
          }
        }
        const eligibleDrivers = await Promise.all(
          metricData.map(async (entry) => ({
            ...entry,
            servesOrder: canDriverServeOrder(
              qualification(entry.candidate),
              order,
            ),
            rejected: await redis.sismember(
              `driver:rejected:${entry.candidate.id}`,
              order.id,
            ),
          })),
        );
        const ranked = await rankNearbyDispatchCandidates(
          pickup,
          eligibleDrivers
            .filter(
              ({ candidate, rejected, servesOrder }) =>
                servesOrder &&
                rejected === 0 &&
                candidate.latitude !== null &&
                candidate.longitude !== null,
            )
            .map(({ candidate, acceptanceRate }) => ({
              id: candidate.id,
              latitude: Number(candidate.latitude),
              longitude: Number(candidate.longitude),
              completedOrdersCount: candidate.completedTrips,
              acceptanceRate,
              rating: Number(candidate.rating),
            })),
          nearby,
          MOPED_DISPATCH_MAX_ETA_SECONDS,
        );
        if (ranked[0]) {
          const offer = await claimMopedDispatchOffer(order.id, ranked[0].id);
          if (offer.targetDriverId && offer.expiresAt) {
            globalWinners.set(order.id, offer.targetDriverId);
            offerExpiresAtByOrder.set(order.id, offer.expiresAt);
          }
        }
      }
      const etaSeconds = await getRoadEtaSeconds(
        currentLocation,
        candidates.map(({ pickup }) => pickup),
      );
      const metrics = await redis.hmget(
        `driver:dispatch:metrics:${driver.id}`,
        "accepted",
        "rejected",
      );
      const acceptedCount = Number(metrics[0] ?? 0);
      const rejectedCount = Number(metrics[1] ?? 0);
      const acceptanceRate =
        acceptedCount + rejectedCount > 0
          ? acceptedCount / (acceptedCount + rejectedCount)
          : 1;
      offers = (
        await Promise.all(
          candidates.map(async ({ order }, index) => {
          if (globalWinners.get(order.id) !== driver.id) return null;
          const eta = etaSeconds[index];
          if (eta === undefined || eta > MOPED_DISPATCH_MAX_ETA_SECONDS) return null;
          const { status: _status, ...offer } = await toDelivery({
            ...order,
            status: OrderStatus.ACCEPTED,
          });
          return {
            offer: {
              ...offer,
              pickupEtaSeconds: Math.ceil(eta),
              offerExpiresAt: offerExpiresAtByOrder.get(order.id),
            },
            score: calculateDriverDispatchScore({
              completedOrdersCount: driver.completedTrips,
              etaSeconds: eta,
              distanceMeters: distanceMeters(
                currentLocation,
                offer.pickup.location,
              ),
              acceptanceRate,
              rating: Number(driver.rating),
            }, MOPED_DISPATCH_MAX_ETA_SECONDS),
          };
          }),
        )
      )
        .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
        .sort((left, right) => right.score - left.score)
        .map(({ offer }) => offer);
    }
    return {
      online: driver.isOnline,
      documentsStatus: reviewStatus(driver),
      courierLocation:
        driver.latitude !== null && driver.longitude !== null
          ? {
              lat: Number(driver.latitude),
              lng: Number(driver.longitude),
            }
          : null,
      offers,
      activeDelivery: activeOrder ? await toDelivery(activeOrder) : null,
    };
  });

  app.patch("/availability", async (request) => {
    const { online } = z.object({ online: z.boolean() }).strict().parse(request.body);
    const driver = await requireCourier(request.user.sub, request.user.roles);
    if (online && !driver.isVerified) {
      throw new ApiError(403, "DRIVER_NOT_VERIFIED", "Courier verification is required before going online.");
    }
    if (online && (!driver.vehicleType || !driver.serviceTier)) {
      throw new ApiError(409, "VEHICLE_REQUIRED", "Set an eligible vehicle before going online.");
    }
    if (online && driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
      throw new ApiError(409, "CASH_SETTLEMENT_REQUIRED", "Settle cash commission debt before going online.");
    }
    await assertDebtAllowsDispatch(request.user.sub);
    if (
      online &&
      driver.dispatchBlockedUntil !== null &&
      driver.dispatchBlockedUntil.getTime() > Date.now()
    ) {
      throw new ApiError(409, "DRIVER_SUSPENDED", "Dispatch is temporarily suspended.");
    }
    await prisma.driverProfile.update({
      where: { id: driver.id },
      data: { isOnline: online },
    });
    if (online && driver.latitude !== null && driver.longitude !== null) {
      await redis.geoadd(
        "drivers:locations",
        Number(driver.longitude),
        Number(driver.latitude),
        driver.id,
      );
    } else if (!online) {
      await redis.zrem("drivers:locations", driver.id);
    }
    return { online };
  });

  app.post("/deliveries/:deliveryId/accept", async (request) => {
    const { deliveryId } = idParams.parse(request.params);
    await requireIdempotencyKey(request, `courier-delivery-accept:${deliveryId}`);
    const driver = await requireCourier(request.user.sub, request.user.roles);
    if (!driver.isOnline || !driver.isVerified) {
      throw new ApiError(403, "COURIER_NOT_AVAILABLE", "Verified couriers must be online to accept deliveries.");
    }
    if (driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
      throw new ApiError(409, "CASH_SETTLEMENT_REQUIRED", "Settle cash commission debt before accepting deliveries.");
    }
    await assertDebtAllowsDispatch(request.user.sub);
    if (
      driver.dispatchBlockedUntil !== null &&
      driver.dispatchBlockedUntil.getTime() > Date.now()
    ) {
      throw new ApiError(403, "DRIVER_SUSPENDED", "Dispatch is temporarily suspended.");
    }
    const currentOffer = await getMopedDispatchOffer(deliveryId);
    if (
      currentOffer.targetDriverId !== driver.id ||
      !currentOffer.expiresAt ||
      Date.parse(currentOffer.expiresAt) <= Date.now()
    ) {
      throw new ApiError(
        409,
        "DELIVERY_OFFER_EXPIRED",
        "This delivery offer expired or was assigned to another courier.",
      );
    }
    const lockToken = randomUUID();
    const lockAcquired = await acquireOrderOfferLock(
      deliveryId,
      driver.id,
      lockToken,
    );
    if (!lockAcquired) {
      throw new ApiError(409, "DELIVERY_ALREADY_CLAIMED", "Another courier is claiming this delivery.");
    }
    try {
    const accepted = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "DriverProfile" WHERE "id" = ${driver.id} FOR UPDATE`;
      const currentDriver = await tx.driverProfile.findUniqueOrThrow({
        where: { id: driver.id },
        select: { cashDebtAmd: true, dispatchBlockedUntil: true },
      });
      if (currentDriver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
        throw new ApiError(409, "CASH_SETTLEMENT_REQUIRED", "Settle cash commission debt before accepting deliveries.");
      }
      if (
        currentDriver.dispatchBlockedUntil &&
        currentDriver.dispatchBlockedUntil.getTime() > Date.now()
      ) {
        throw new ApiError(403, "DRIVER_SUSPENDED", "Dispatch is temporarily suspended.");
      }
      const [existing, order] = await Promise.all([
        tx.order.findFirst({
          where: {
            driverProfileId: driver.id,
            isQueued: false,
            status: {
              in: [
                OrderStatus.ACCEPTED,
                OrderStatus.DRIVER_EN_ROUTE,
                OrderStatus.ARRIVED_AT_PICKUP,
                OrderStatus.READY_FOR_DELIVERY,
                OrderStatus.PICKED_UP,
                OrderStatus.IN_TRANSIT,
              ],
            },
          },
          select: { id: true },
        }),
        tx.order.findUnique({ where: { id: deliveryId }, select: orderSelect }),
      ]);
      if (existing) {
        throw new ApiError(409, "COURIER_BUSY", "Complete your current delivery before accepting another.");
      }
      if (
        !order ||
        order.status !== OrderStatus.REQUESTED ||
        order.isOnHold ||
        !canDriverServeOrder(qualification(driver), order)
      ) {
        throw new ApiError(409, "DELIVERY_UNAVAILABLE", "This delivery is no longer available for this vehicle.");
      }
      const result = await tx.order.updateMany({
        where: {
          id: deliveryId,
          status: OrderStatus.REQUESTED,
          isOnHold: false,
          driverProfileId: null,
        },
        data: {
          driverProfileId: driver.id,
          status: OrderStatus.DRIVER_EN_ROUTE,
        },
      });
      if (result.count !== 1) {
        throw new ApiError(409, "DELIVERY_ALREADY_ASSIGNED", "Another courier accepted this delivery first.");
      }
      return tx.order.findUniqueOrThrow({
        where: { id: deliveryId },
        select: orderSelect,
      });
    });
    await redis.set(`tracking:assignment:${request.user.sub}:${deliveryId}`, driver.id, "EX", 24 * 60 * 60);
    await releaseMopedDispatchOffer(deliveryId);
    await publishOrderStatus(accepted.id, accepted.status, new Date());
    wakeDriverRecoveryScan();
    return await toDelivery(accepted);
    } finally {
      await releaseOrderOfferLock(deliveryId, driver.id, lockToken);
    }
  });

  app.patch("/deliveries/:deliveryId/status", async (request) => {
    const { deliveryId } = idParams.parse(request.params);
    const { status } = statusBody.parse(request.body);
    const driver = await requireCourier(request.user.sub, request.user.roles);
    const order = await prisma.order.findFirst({
      where: { id: deliveryId, driverProfileId: driver.id, isQueued: false },
      select: orderSelect,
    });
    if (!order) throw new ApiError(404, "DELIVERY_NOT_FOUND", "Active delivery not found.");

    let nextStatus: OrderStatus;
    if (status === "en_route_pickup" && order.status === OrderStatus.ACCEPTED) {
      nextStatus = OrderStatus.DRIVER_EN_ROUTE;
    } else if (
      status === "arrived" &&
      (order.status === OrderStatus.ACCEPTED || order.status === OrderStatus.DRIVER_EN_ROUTE)
    ) {
      if (!isTrustedArrivalLocation({
        driver:
          driver.latitude !== null && driver.longitude !== null
            ? {
                latitude: Number(driver.latitude),
                longitude: Number(driver.longitude),
              }
            : null,
        target: {
          latitude: Number(order.pickupLatitude),
          longitude: Number(order.pickupLongitude),
        },
        accuracyM: driver.locationAccuracyM,
        recordedAt: driver.locationRecordedAt,
        now: new Date(),
      })) {
        throw new ApiError(
          409,
          "PICKUP_GEOFENCE_REQUIRED",
          "A fresh, accurate GPS fix within 50 meters of pickup is required to arrive.",
        );
      }
      nextStatus = OrderStatus.ARRIVED_AT_PICKUP;
    } else if (status === "collected" && order.status === OrderStatus.ARRIVED_AT_PICKUP) {
      if (order.merchantId && !order.pickupVerifiedAt) {
        throw new ApiError(409, "PICKUP_VERIFICATION_REQUIRED", "Scan the store pickup QR code before confirming collection.");
      }
      nextStatus = OrderStatus.READY_FOR_DELIVERY;
    } else if (
      status === "in_transit" &&
      (order.status === OrderStatus.READY_FOR_DELIVERY || order.status === OrderStatus.PICKED_UP)
    ) {
      nextStatus = OrderStatus.IN_TRANSIT;
    } else if (status === "delivered" && order.status === OrderStatus.IN_TRANSIT) {
      nextStatus = OrderStatus.DELIVERED;
    } else {
      throw new ApiError(409, "INVALID_DELIVERY_TRANSITION", "This delivery cannot move to the requested status.");
    }

    const updatedAt = new Date();
    const updated = await prisma.$transaction(async (transaction) => {
      const result = await transaction.order.updateMany({
        where: { id: order.id, driverProfileId: driver.id, status: order.status },
        data: {
          status: nextStatus,
          ...(nextStatus === OrderStatus.ARRIVED_AT_PICKUP && !order.pickupArrivedAt
            ? { pickupArrivedAt: updatedAt }
            : {}),
          ...(
            (
              nextStatus === OrderStatus.READY_FOR_DELIVERY ||
              nextStatus === OrderStatus.IN_TRANSIT
            ) && !order.pickupDepartedAt
              ? { pickupDepartedAt: updatedAt }
              : {}
          ),
          ...(nextStatus === OrderStatus.DELIVERED
            ? { completedAt: updatedAt }
            : {}),
        },
      });
      if (result.count === 1 && nextStatus === OrderStatus.DELIVERED && !order.settledAt) {
        await settleCompletedOrder(transaction, order, updatedAt);
      }
      return result;
    });
    if (updated.count !== 1) {
      throw new ApiError(409, "DELIVERY_STATUS_CHANGED", "The delivery status changed; refresh and try again.");
    }
    await publishOrderStatus(order.id, nextStatus);
    const updatedOrder = await prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: orderSelect,
    });
    return await toDelivery(updatedOrder);
  });
}
