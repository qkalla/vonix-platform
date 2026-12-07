import {
  OrderStatus,
  OrderType,
  Prisma,
  Role,
  ServiceTier,
  StoreOrderStatus,
  VehicleType,
} from "@prisma/client";
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { requireIdempotencyKey } from "../idempotency.js";
import { publicOrderNumber, sectorSequenceForOrder, withSectorSequences } from "../entityIds.js";
import { prisma } from "../db.js";
import {
  DRIVER_DISPATCH_CHANNEL,
  acquireOrderOfferLock,
  claimDispatchOfferTarget,
  dispatchAttemptedDriversKey,
  dispatchSearchStartedAtKey,
  getDispatchOfferTarget,
  publishDriverOrderCreated,
  publishDriverLocationUpdate,
  publishDriverPresenceUpdate,
  redis,
  redisSubscriber,
  releaseDispatchOfferTarget,
  releaseOrderOfferLock,
  searchNearbyDrivers,
} from "../redis.js";
import {
  publishChainRoutes,
  publishOrderStatus,
  recordDriverLocation,
} from "../websocket/tracking.js";
import { isAllowedWebSocketOrigin } from "../websocket/originPolicy.js";
import {
  distanceBetweenMeters,
  validateDriverTelemetry,
} from "../locationIntegrity.js";
import { recordAntiFraudFlag } from "../security/antiFraud.js";
import { recordTrafficSample } from "../dispatch/trafficEngine.js";
import type { AccessClaims } from "../types.js";
import { driverIdSchema, orderIdSchema } from "../entityIds.js";
import {
  DRIVER_CASH_DEBT_LIMIT_AMD,
  driverCashDispatchStatus,
} from "../driverCashDebt.js";
import {
  authenticateAccessToken,
  DRIVER_ROLES,
  requireAnyRole,
  rolesMatchCurrentAccount,
} from "../accessControl.js";
import { env } from "../config.js";
import { generateDriverWeeklySettlement } from "../driverWeeklySettlement.js";
import { calculateProviderPayoutAmd } from "../pricing.js";
import {
  calculateDriverDispatchScore,
  dispatchElapsedMs,
  dispatchRadiusForElapsedMs,
  DISPATCH_MAX_ETA_SECONDS,
  MOPED_ORDER_QUANTITY_LIMIT,
  MOPED_ORDER_VOLUME_LIMIT_LITERS,
  MOPED_ORDER_WEIGHT_LIMIT_KG,
  MOPED_ORDER_MAX_DIMENSION_CM,
  canDriverServeHighCapacityOrder,
  dispatchCapacityForOrder,
  distanceFromPointToRouteMeters,
  orderCapacityMetrics,
  totalOrderQuantity,
  calculateChainRoutes,
  canDriverServeOrder,
  dispatchOriginForOrder,
  eligibleOrderTypes,
  getRoadEtaSeconds,
  getChainEligibility,
  rankNearbyDispatchCandidates,
  type ChainRouteMetadata,
} from "../dispatchService.js";

const activeStatuses: OrderStatus[] = [
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.READY_FOR_DELIVERY,
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
];
const mopedDeliveryTypes = new Set<OrderType>([
  OrderType.EXPRESS_MOPED,
  OrderType.FOOD_DELIVERY,
  OrderType.GROCERY_PICKUP,
  OrderType.PHARMA_PRESCRIPTION,
]);
const MAX_MOPED_CHAIN_DETOUR_METERS = 1_500;
const DRIVER_DISPATCH_METRIC_TTL_SECONDS = 365 * 24 * 60 * 60;

async function incrementDriverDispatchMetric(
  driverId: string,
  metric: "accepted" | "rejected",
): Promise<void> {
  const result = await redis.eval(
    `
      local count = redis.call("HINCRBY", KEYS[1], ARGV[1], 1)
      local ttl = redis.call("TTL", KEYS[1])
      if count == 1 or ttl < 0 then
        redis.call("EXPIRE", KEYS[1], ARGV[2])
      end
      return count
    `,
    1,
    `driver:dispatch:metrics:${driverId}`,
    metric,
    DRIVER_DISPATCH_METRIC_TTL_SECONDS,
  );
  if (typeof result !== "number") {
    throw new Error("Redis returned an invalid driver dispatch metric count.");
  }
}

const driverOrderSelect = {
  id: true,
  orderNumber: true,
  merchantId: true,
  merchant: {
    select: {
      businessName: true,
      address: true,
      latitude: true,
      longitude: true,
    },
  },
  type: true,
  serviceTier: true,
  isQueued: true,
  chainRoutes: true,
  rejectedDriverIds: true,
  status: true,
  isOnHold: true,
  pickupLabel: true,
  pickupLatitude: true,
  pickupLongitude: true,
  dropoffLabel: true,
  dropoffLatitude: true,
  dropoffLongitude: true,
  routeStops: true,
  rideOptions: true,
  pickupArrivedAt: true,
  fareAmd: true,
  deliveryFeeAmd: true,
  driverTipAmd: true,
  waitingChargeAmd: true,
  deliveryDetails: true,
  dispatchScheduledAt: true,
  createdAt: true,
  completedAt: true,
  updatedAt: true,
  items: {
    select: {
      itemName: true,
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
} satisfies Prisma.OrderSelect;

type DriverOrder = Prisma.OrderGetPayload<{ select: typeof driverOrderSelect }>;
type DriverService = "taxi" | "moped" | "cargo";
type DriverJobStatus = "accepted" | "en_route_pickup" | "in_progress";
const DRIVER_LOCATION_PERSIST_INTERVAL_MS = 3_000;

const driverSelect = {
  id: true,
  vehicleType: true,
  serviceTier: true,
  vehicleMake: true,
  vehicleModel: true,
  vehicleYear: true,
  vehicleColor: true,
  vehicleRegistration: true,
  isVerified: true,
  verificationStatus: true,
  livenessStatus: true,
  isOnline: true,
  cashDebtAmd: true,
  promoCommissionFreeUntil: true,
  dispatchBlockedUntil: true,
  latitude: true,
  longitude: true,
  locationAccuracyM: true,
  locationRecordedAt: true,
  rating: true,
  completedTrips: true,
  activeFleetVehicleId: true,
  fleetAssignment: { select: { fleetPartnerId: true } },
  user: { select: { id: true, firstName: true, lastName: true, roles: true } },
} satisfies Prisma.DriverProfileSelect;

type DriverAccount = Prisma.DriverProfileGetPayload<{ select: typeof driverSelect }>;
const dispatchListeners = new Set<() => void>();
let dispatchSubscription: Promise<void> | null = null;

redisSubscriber.on("message", (channel: string) => {
  if (channel !== DRIVER_DISPATCH_CHANNEL) return;
  for (const notify of dispatchListeners) notify();
});

export const driverLocationSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  mocked: z.boolean().optional(),
  accuracyM: z.number().finite().min(0).max(10_000).optional(),
  recordedAt: z.iso.datetime().optional(),
  headingDeg: z.number().finite().min(0).max(360).optional(),
  speedMps: z.number().finite().min(0).max(150).optional(),
}).strict().transform((location) => ({
  lat: location.lat,
  lng: location.lng,
  mocked: location.mocked ?? false,
  accuracyM: location.accuracyM ?? 10_000,
  recordedAt: location.recordedAt ?? new Date().toISOString(),
  ...(location.headingDeg === undefined ? {} : { headingDeg: location.headingDeg }),
  ...(location.speedMps === undefined ? {} : { speedMps: location.speedMps }),
}));

const availabilitySchema = z.object({
  online: z.boolean(),
  location: driverLocationSchema.optional(),
}).strict();
const rejectParamsSchema = z.object({ requestId: orderIdSchema }).strict();
const locationMessageSchema = z.object({
  type: z.literal("driver.location"),
  location: driverLocationSchema,
}).strict();
const authMessageSchema = z.object({
  type: z.literal("authenticate"),
  accessToken: z.string().min(16).max(8192),
}).strict();
const cashSettlementWebhookSchema = z.object({
  driverProfileId: driverIdSchema,
  amountAmd: z.number().int().positive().max(10_000_000),
  externalReference: z.string().trim().min(8).max(200),
}).strict();
const cancellationDebtWebhookSchema = z.object({
  customerAccountId: z.string().min(1).max(128),
  amountAmd: z.number().int().positive().max(10_000_000),
  externalReference: z.string().trim().min(8).max(200),
}).strict();

type DriverSocket = {
  readyState: number;
  send(message: string): void;
  close(code?: number, reason?: string): void;
  on(event: "message", listener: (data: Buffer | string) => void): void;
  on(event: "close", listener: () => void): void;
};

const isDriverRole = (roles: Role[]) =>
  roles.some((role) =>
    role === Role.RIDE_DRIVER ||
    role === Role.MOPED_COURIER ||
    role === Role.CARGO_DRIVER,
  );

function defaultServiceTierForVehicle(vehicleType: VehicleType): ServiceTier {
  if (vehicleType === VehicleType.CAR) return ServiceTier.START;
  if (vehicleType === VehicleType.MOPED || vehicleType === VehicleType.MOTORCYCLE) {
    return ServiceTier.MOPED_EXPRESS;
  }
  return ServiceTier.CARGO;
}

function defaultVehicleForRoles(
  roles: Role[],
): { vehicleType: VehicleType; serviceTier: ServiceTier } | null {
  if (roles.includes(Role.RIDE_DRIVER)) {
    return { vehicleType: VehicleType.CAR, serviceTier: ServiceTier.START };
  }
  if (roles.includes(Role.MOPED_COURIER)) {
    return { vehicleType: VehicleType.MOPED, serviceTier: ServiceTier.MOPED_EXPRESS };
  }
  if (roles.includes(Role.CARGO_DRIVER)) {
    return { vehicleType: VehicleType.VAN, serviceTier: ServiceTier.CARGO };
  }
  return null;
}

function serviceForOrder(type: OrderType): DriverService {
  if (type === OrderType.RIDE) return "taxi";
  if (type === OrderType.CARGO) return "cargo";
  return "moped";
}

function driverServiceForOrder(order: DriverOrder): DriverService {
  if (
    order.type === OrderType.EXPRESS_MOPED ||
    order.type === OrderType.FOOD_DELIVERY ||
    order.type === OrderType.GROCERY_PICKUP ||
    order.type === OrderType.PHARMA_PRESCRIPTION
  ) {
    const capacity = dispatchCapacityForOrder(order);
    if (capacity === "cargo") return "cargo";
    if (capacity === "car") return "taxi";
  }
  return serviceForOrder(order.type);
}

function asCoordinate(latitude: Prisma.Decimal, longitude: Prisma.Decimal) {
  return { lat: Number(latitude), lng: Number(longitude) };
}

function distanceMeters(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latDelta = radians(to.lat - from.lat);
  const lngDelta = radians(to.lng - from.lng);
  const value =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(lngDelta / 2) ** 2;
  return Math.round(
    6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)),
  );
}

function toOffer(
  order: DriverOrder,
  driver?: DriverAccount,
  chain?: { distanceMeters: number; etaSeconds: number },
  sectorSequence?: number,
) {
  const pickup = dispatchOriginForOrder({
    type: order.type,
    pickup: asCoordinate(order.pickupLatitude, order.pickupLongitude),
    merchantLocation: order.merchant
      ? asCoordinate(order.merchant.latitude, order.merchant.longitude)
      : null,
  });
  const dropoff = asCoordinate(order.dropoffLatitude, order.dropoffLongitude);
  const driverLocation =
    driver?.latitude !== null &&
    driver?.latitude !== undefined &&
    driver.longitude !== null &&
    driver.longitude !== undefined
      ? asCoordinate(driver.latitude, driver.longitude)
      : pickup;
  const distanceToPickup = distanceMeters(driverLocation, pickup);
  const storedChain =
    order.isQueued &&
    typeof order.chainRoutes === "object" &&
    order.chainRoutes !== null &&
    !Array.isArray(order.chainRoutes)
      ? order.chainRoutes
      : null;
  const queuedChain =
    storedChain &&
    typeof storedChain.dropoffToPickupMeters === "number" &&
    Number.isFinite(storedChain.dropoffToPickupMeters) &&
    typeof storedChain.approachEtaSeconds === "number" &&
    Number.isFinite(storedChain.approachEtaSeconds) &&
    typeof storedChain.currentTripEtaSeconds === "number" &&
    Number.isFinite(storedChain.currentTripEtaSeconds)
      ? {
          distanceMeters: storedChain.dropoffToPickupMeters,
          etaSeconds:
            storedChain.currentTripEtaSeconds +
            storedChain.approachEtaSeconds,
        }
      : undefined;
  const chainEstimate = chain ?? queuedChain;
  return {
    requestId: order.id,
    orderNumber: publicOrderNumber({
      id: order.id,
      type: order.type,
      orderNumber: order.orderNumber,
      sectorSequence,
    }),
    service: driverServiceForOrder(order),
    serviceTier: order.serviceTier,
    pickup: {
      label: order.merchant?.address || order.pickupLabel,
      location: pickup,
    },
    dropoff: { label: order.dropoffLabel, location: dropoff },
    itemSummary: order.items.map((item) => `${item.quantity} × ${item.itemName}`).join(", "),
    pickupVerificationRequired: order.merchantId !== null,
    fareAmd: order.fareAmd,
    driverPayoutAmd: (() => {
      const service = driverServiceForOrder(order);
      const isStoreDelivery =
        order.type === OrderType.FOOD_DELIVERY ||
        order.type === OrderType.GROCERY_PICKUP ||
        order.type === OrderType.PHARMA_PRESCRIPTION;
      const standardCommissionRate =
        service === "taxi" ? 0.13 : service === "moped" ? 0.14 : 0.1;
      const commissionRate =
        driver?.promoCommissionFreeUntil &&
        driver.promoCommissionFreeUntil.getTime() > Date.now()
          ? 0
          : standardCommissionRate;
      const commissionableFareAmd = isStoreDelivery
        ? order.deliveryFeeAmd
        : order.fareAmd;
      return calculateProviderPayoutAmd({
        grossAmd:
          commissionableFareAmd +
          order.driverTipAmd +
          order.waitingChargeAmd,
        commissionableAmd: commissionableFareAmd,
        commissionRate,
      });
    })(),
    distanceMeters: distanceMeters(pickup, dropoff),
    pickupEtaSeconds: chainEstimate
      ? chainEstimate.etaSeconds
      : Math.max(60, Math.round((distanceToPickup * 1.4) / 5 + 30)),
    ...(chainEstimate
      ? { chainDistanceMeters: chainEstimate.distanceMeters }
      : {}),
    createdAt: order.createdAt.toISOString(),
  };
}

async function toJob(
  order: DriverOrder,
  driver?: DriverAccount,
  sectorSequence?: number,
) {
  const offer = toOffer(order, driver, undefined, sectorSequence ?? (await sectorSequenceForOrder(order)));
  const status: DriverJobStatus =
    order.status === OrderStatus.READY_FOR_DELIVERY ||
    order.status === OrderStatus.PICKED_UP ||
    order.status === OrderStatus.IN_TRANSIT
      ? "in_progress"
      : order.status === OrderStatus.DRIVER_EN_ROUTE ||
          order.status === OrderStatus.ARRIVED_AT_PICKUP ||
          order.status === OrderStatus.READY_FOR_PICKUP
        ? "en_route_pickup"
        : "accepted";
  return {
    ...offer,
    isOnHold: order.isOnHold,
    status,
    orderStatus: order.status,
    routeCoordinates: [
      offer.pickup.location,
      asCoordinate(order.dropoffLatitude, order.dropoffLongitude),
    ],
    stops: z.array(z.object({
      location: z.object({
        lat: z.number().finite().min(-90).max(90),
        lng: z.number().finite().min(-180).max(180),
      }).strict(),
      label: z.string().min(1).max(200),
    }).strict()).parse(order.routeStops ?? []),
    ...(order.rideOptions === null ? {} : { rideOptions: order.rideOptions }),
    pickupArrivedAt: order.pickupArrivedAt?.toISOString() ?? null,
    ...(order.chainRoutes === null
      ? {}
      : { chainRoutes: order.chainRoutes as ChainRouteMetadata }),
  };
}

function toTrip(order: DriverOrder) {
  return {
    requestId: order.id,
    service: driverServiceForOrder(order),
    fareAmd: order.fareAmd,
    completedAt: (order.completedAt ?? order.updatedAt).toISOString(),
    pickupLabel: order.pickupLabel,
    dropoffLabel: order.dropoffLabel,
  };
}

function yerevanDayStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yerevan",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  if (!date || date.includes("undefined")) {
    throw new Error("Unable to calculate the Yerevan business day.");
  }
  return new Date(`${date}T00:00:00+04:00`);
}

function yerevanWeekStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Yerevan",
    weekday: "short",
  }).formatToParts(now);
  const weekday = parts.find((item) => item.type === "weekday")?.value ?? "Mon";
  const index = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
  const dayStart = yerevanDayStart(now);
  const mondayOffset = index === 0 ? 6 : index - 1;
  return new Date(dayStart.getTime() - mondayOffset * 86_400_000);
}

function validPaymentSignature(
  body: unknown,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const supplied = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", secret)
    .update(JSON.stringify(body))
    .digest();
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

async function requireDriver(userId: string, roles: Role[]): Promise<DriverAccount> {
  if (!isDriverRole(roles)) {
    throw new ApiError(403, "DRIVER_ACCESS_REQUIRED", "Driver access is required.");
  }
  const driver = await prisma.driverProfile.findUnique({
    where: { userId },
    select: driverSelect,
  });
  if (!driver) {
    throw new ApiError(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found.");
  }
  if (!driverIdSchema.safeParse(driver.id).success) {
    throw new ApiError(500, "DRIVER_PROFILE_ID_INVALID", "Driver profile identity is invalid.");
  }
  if (!rolesMatchCurrentAccount(roles, driver.user.roles)) {
    throw new ApiError(403, "ROLE_CLAIMS_STALE", "Sign in again to refresh account permissions.");
  }
  return driver;
}

async function getActiveOrder(driverProfileId: string): Promise<DriverOrder | null> {
  return prisma.order.findFirst({
    where: {
      driverProfileId,
      isQueued: false,
      status: { in: activeStatuses },
    },
    select: driverOrderSelect,
    orderBy: { updatedAt: "desc" },
  });
}

async function getQueuedOrder(driverProfileId: string): Promise<DriverOrder | null> {
  return prisma.order.findFirst({
    where: {
      driverProfileId,
      isQueued: true,
      status: { in: activeStatuses },
    },
    select: driverOrderSelect,
    orderBy: { createdAt: "asc" },
  });
}

async function getOffers(driver: DriverAccount, logger?: FastifyBaseLogger) {
  if (
    !driver.isOnline ||
    !driver.isVerified ||
    driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD ||
    (driver.dispatchBlockedUntil !== null &&
      driver.dispatchBlockedUntil.getTime() > Date.now()) ||
    driver.latitude === null ||
    driver.longitude === null
  ) {
    return [];
  }
  const types = eligibleOrderTypes({
    roles: driver.user.roles,
    vehicleType: driver.vehicleType,
    serviceTier: driver.serviceTier,
  });
  const qualification = {
    roles: driver.user.roles,
    vehicleType: driver.vehicleType,
    serviceTier: driver.serviceTier,
  };
  const canServeHighCapacity = canDriverServeHighCapacityOrder(qualification);
  const candidateTypes = new Set(types);
  if (canServeHighCapacity) {
    candidateTypes.add(OrderType.EXPRESS_MOPED);
    candidateTypes.add(OrderType.FOOD_DELIVERY);
    candidateTypes.add(OrderType.GROCERY_PICKUP);
    candidateTypes.add(OrderType.PHARMA_PRESCRIPTION);
  }
  if (!candidateTypes.size) return [];
  const currentLocation = asCoordinate(driver.latitude, driver.longitude);
  const indexedDrivers = await searchNearbyDrivers({
    latitude: currentLocation.lat,
    longitude: currentLocation.lng,
    radiusMeters: 5_000,
  });
  if (!indexedDrivers.some(({ driverId }) => driverId === driver.id)) return [];
  const activeOrder = await getActiveOrder(driver.id);
  const queuedOrder = await getQueuedOrder(driver.id);
  if (queuedOrder) return [];
  let chainEtaSeconds = 0;
  let searchCenter = currentLocation;
  if (activeOrder) {
    if (
      activeOrder.status !== OrderStatus.IN_TRANSIT &&
      activeOrder.status !== OrderStatus.PICKED_UP
    ) {
      return [];
    }
    const pickup = asCoordinate(
      activeOrder.pickupLatitude,
      activeOrder.pickupLongitude,
    );
    const dropoff = asCoordinate(
      activeOrder.dropoffLatitude,
      activeOrder.dropoffLongitude,
    );
    let progress: Awaited<ReturnType<typeof getChainEligibility>>;
    try {
      progress = await getChainEligibility(
        activeOrder.id,
        pickup,
        currentLocation,
        dropoff,
      );
    } catch (error) {
      logger?.warn(
        {
          driverId: driver.id,
          orderId: activeOrder.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "OSRM chain eligibility could not be calculated; chain offers are withheld.",
      );
      return [];
    }
    if (!progress.eligible) return [];
    searchCenter = dropoff;
    chainEtaSeconds = progress.dropoffEtaSeconds;
  }
  const latitudeDelta = 5_000 / 111_320;
  const longitudeDelta =
    latitudeDelta / Math.max(0.01, Math.cos((searchCenter.lat * Math.PI) / 180));
  const orders = await prisma.order.findMany({
    where: {
      status: OrderStatus.REQUESTED,
      isOnHold: false,
      driverProfileId: null,
      NOT: { rejectedDriverIds: { has: driver.id } },
      type: { in: [...candidateTypes] },
      OR: [
        { merchantId: null },
        { storeStatus: StoreOrderStatus.READY_FOR_PICKUP },
        {
          merchantId: { not: null },
          dispatchScheduledAt: { lte: new Date() },
        },
      ],
      AND: [
        {
          OR: [
            {
              merchantId: null,
              pickupLatitude: {
                gte: searchCenter.lat - latitudeDelta,
                lte: searchCenter.lat + latitudeDelta,
              },
              pickupLongitude: {
                gte: searchCenter.lng - longitudeDelta,
                lte: searchCenter.lng + longitudeDelta,
              },
            },
            {
              merchant: {
                is: {
                  latitude: {
                    gte: searchCenter.lat - latitudeDelta,
                    lte: searchCenter.lat + latitudeDelta,
                  },
                  longitude: {
                    gte: searchCenter.lng - longitudeDelta,
                    lte: searchCenter.lng + longitudeDelta,
                  },
                },
              },
            },
          ],
        },
      ],
    },
    select: driverOrderSelect,
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  const rejectedKey = `driver:rejected:${driver.id}`;
  const visible: DriverOrder[] = [];
  for (const order of orders) {
    if (!(await redis.sismember(rejectedKey, order.id))) visible.push(order);
  }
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
  const eligibleOrders = visible
    .map((order) => {
      const radarOrigin = dispatchOriginForOrder({
        type: order.type,
        pickup: asCoordinate(order.pickupLatitude, order.pickupLongitude),
        merchantLocation: order.merchant
          ? asCoordinate(order.merchant.latitude, order.merchant.longitude)
          : null,
      });
      const distanceFromSearchCenter = distanceMeters(searchCenter, radarOrigin);
      return { order, distanceFromSearchCenter };
    })
    .filter(({ distanceFromSearchCenter }) => distanceFromSearchCenter <= 5_000)
    .filter(({ order }) => canDriverServeOrder(qualification, order));
  if (!eligibleOrders.length) return [];
  const globalWinners = new Map<string, string>();
  if (!activeOrder) {
    const orderRadar = await Promise.all(
      eligibleOrders.map(async ({ order }) => {
        const origin = dispatchOriginForOrder({
          type: order.type,
          pickup: asCoordinate(order.pickupLatitude, order.pickupLongitude),
          merchantLocation: order.merchant
            ? asCoordinate(order.merchant.latitude, order.merchant.longitude)
            : null,
        });
        const rematchStartedAt = Number(
          await redis.get(dispatchSearchStartedAtKey(order.id)),
        );
        const nearby = await searchNearbyDrivers({
          latitude: origin.lat,
          longitude: origin.lng,
          radiusMeters: dispatchRadiusForElapsedMs(
            dispatchElapsedMs(
              Date.now(),
              order.createdAt.getTime(),
              Number.isFinite(rematchStartedAt) && rematchStartedAt > 0
                ? rematchStartedAt
                : undefined,
            ),
          ),
          limit: 1_000,
        });
        return { order, origin, nearby };
      }),
    );
    const nearbyDriverIds = [...new Set(
      orderRadar.flatMap(({ nearby }) => nearby.map(({ driverId }) => driverId)),
    )];
    const onlineDrivers = await prisma.driverProfile.findMany({
      where: {
        id: { in: nearbyDriverIds },
        isOnline: true,
        isVerified: true,
        locationRecordedAt: {
          gte: new Date(Date.now() - 3 * 60_000),
        },
        activeOrders: { none: { status: { in: activeStatuses } } },
        latitude: { not: null },
        longitude: { not: null },
        user: {
          is: {
            roles: {
              hasSome: [Role.RIDE_DRIVER, Role.MOPED_COURIER, Role.CARGO_DRIVER],
            },
          },
        },
      },
      select: driverSelect,
    });
    const rankingData = await Promise.all(onlineDrivers.map(async (candidate) => {
      const [accepted, rejected] = await redis.hmget(
        `driver:dispatch:metrics:${candidate.id}`,
        "accepted",
        "rejected",
      );
      const acceptedCount = Number(accepted ?? 0);
      const rejectedCount = Number(rejected ?? 0);
      return {
        driver: candidate,
        acceptedCount,
        rejectedCount,
        acceptanceRate: acceptedCount + rejectedCount > 0
          ? acceptedCount / (acceptedCount + rejectedCount)
          : 1,
      };
    }));
    for (const { order, origin, nearby } of orderRadar) {
      const currentTarget = await getDispatchOfferTarget(order.id);
      if (currentTarget) {
        const currentDriver = rankingData.find(
          ({ driver: candidate }) => candidate.id === currentTarget,
        )?.driver;
        if (
          currentDriver &&
          !order.rejectedDriverIds.includes(currentTarget) &&
          canDriverServeOrder({
            roles: currentDriver.user.roles,
            vehicleType: currentDriver.vehicleType,
            serviceTier: currentDriver.serviceTier,
          }, order)
        ) {
          globalWinners.set(order.id, currentTarget);
          continue;
        }
        await releaseDispatchOfferTarget(order.id, currentTarget);
      }
      const attemptedKey = dispatchAttemptedDriversKey(order.id);
      const eligibleDrivers = await Promise.all(rankingData.map(async (entry) => ({
        ...entry,
        servesOrder: canDriverServeOrder({
          roles: entry.driver.user.roles,
          vehicleType: entry.driver.vehicleType,
          serviceTier: entry.driver.serviceTier,
        }, order),
        rejected:
          (await redis.sismember(
            `driver:rejected:${entry.driver.id}`,
            order.id,
          )) !== 0 || order.rejectedDriverIds.includes(entry.driver.id),
        attempted: await redis.sismember(attemptedKey, entry.driver.id),
      })));
      const ranked = await rankNearbyDispatchCandidates(
        origin,
        eligibleDrivers
          .filter(({ servesOrder, rejected, attempted, driver }) =>
            servesOrder && !rejected && attempted === 0 &&
            driver.latitude !== null && driver.longitude !== null)
          .map(({ driver, acceptanceRate }) => ({
            id: driver.id,
            latitude: Number(driver.latitude),
            longitude: Number(driver.longitude),
            completedOrdersCount: driver.completedTrips,
            acceptanceRate,
            rating: Number(driver.rating),
          })),
        nearby,
      );
      if (ranked[0]) {
        const target = await claimDispatchOfferTarget(order.id, ranked[0].id);
        globalWinners.set(order.id, target);
      }
    }
  }
  let roadEtas: number[];
  try {
    roadEtas = await getRoadEtaSeconds(
      searchCenter,
      eligibleOrders.map(({ order }) =>
        dispatchOriginForOrder({
          type: order.type,
          pickup: asCoordinate(order.pickupLatitude, order.pickupLongitude),
          merchantLocation: order.merchant
            ? asCoordinate(order.merchant.latitude, order.merchant.longitude)
            : null,
        }),
      ),
    );
  } catch (error) {
    logger?.warn(
      {
        driverId: driver.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "OSRM ETA matrix failed; falling back to straight-line dispatch ETAs.",
    );
    roadEtas = eligibleOrders.map(({ distanceFromSearchCenter }) =>
      Math.ceil((distanceFromSearchCenter / (25_000 / 3_600)) * 1.3),
    );
  }
  return eligibleOrders
    .map(({ order, distanceFromSearchCenter }, index) => {
      if (!activeOrder && globalWinners.get(order.id) !== driver.id) return null;
      const roadEta = roadEtas[index];
      if (roadEta === undefined) return null;
      const etaSeconds = chainEtaSeconds + roadEta;
      if (etaSeconds > DISPATCH_MAX_ETA_SECONDS) return null;
      const offer = toOffer(
        order,
        driver,
        activeOrder
          ? { distanceMeters: distanceFromSearchCenter, etaSeconds }
          : undefined,
      );
      offer.pickupEtaSeconds = Math.ceil(etaSeconds);
      return {
        offer,
        score: calculateDriverDispatchScore({
          completedOrdersCount: driver.completedTrips,
          etaSeconds: offer.pickupEtaSeconds,
          distanceMeters: distanceFromSearchCenter,
          acceptanceRate,
          rating: Number(driver.rating),
        }),
      };
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .sort((left, right) => right.score - left.score)
    .map(({ offer }) => offer);
}

async function getDashboard(driver: DriverAccount, logger?: FastifyBaseLogger) {
  const dayStart = yerevanDayStart();
  const weekStart = yerevanWeekStart();
  const completedOrderWhere = {
    status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
    completedAt: { gte: dayStart },
  };
  const weekOrderWhere = {
    status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
    completedAt: { gte: weekStart },
  };
  const allTimeOrderWhere = {
    status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
    completedAt: { not: null },
  };
  const completedWhere = {
    driverProfileId: driver.id,
    ...completedOrderWhere,
  };
  const weekWhere = {
    driverProfileId: driver.id,
    ...weekOrderWhere,
  };
  const [activeOrder, queuedOrder, driverPayouts, dailyTips, weekPayouts, weekTips, allTimePayouts, allTimeTips, completedTripsToday, recentOrders, offers] =
    await Promise.all([
      getActiveOrder(driver.id),
      getQueuedOrder(driver.id),
      prisma.orderLedgerEntry.aggregate({
        where: {
          driverProfileId: driver.id,
          party: "DRIVER",
          order: { is: completedOrderWhere },
        },
        _sum: { payoutAmd: true },
      }),
      prisma.order.aggregate({
        where: completedWhere,
        _sum: { driverTipAmd: true },
      }),
      prisma.orderLedgerEntry.aggregate({
        where: {
          driverProfileId: driver.id,
          party: "DRIVER",
          order: { is: weekOrderWhere },
        },
        _sum: { payoutAmd: true },
      }),
      prisma.order.aggregate({
        where: weekWhere,
        _sum: { driverTipAmd: true },
      }),
      prisma.orderLedgerEntry.aggregate({
        where: {
          driverProfileId: driver.id,
          party: "DRIVER",
          order: { is: allTimeOrderWhere },
        },
        _sum: { payoutAmd: true },
      }),
      prisma.order.aggregate({
        where: { driverProfileId: driver.id, ...allTimeOrderWhere },
        _sum: { driverTipAmd: true },
      }),
      prisma.order.count({ where: completedWhere }),
      prisma.order.findMany({
        where: {
          driverProfileId: driver.id,
          status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
          completedAt: { not: null },
        },
        select: driverOrderSelect,
        orderBy: { completedAt: "desc" },
        take: 5,
      }),
      getOffers(driver, logger),
    ]);
  return {
    driver: {
      id: driver.id,
      name: `${driver.user.firstName} ${driver.user.lastName}`.trim(),
      vehicle: driver.vehicleType ?? "Not set",
      vehicleType: driver.vehicleType,
      vehicleMake: driver.vehicleMake,
      vehicleModel: driver.vehicleModel,
      vehicleYear: driver.vehicleYear,
      vehicleColor: driver.vehicleColor,
      vehicleRegistration: driver.vehicleRegistration,
      serviceTier: driver.serviceTier,
      online: driver.isOnline,
      rating: Number(driver.rating),
      verificationStatus: driver.verificationStatus,
      livenessStatus: driver.livenessStatus,
    },
    earningsTodayAmd:
      (driverPayouts._sum.payoutAmd ?? 0) +
      (dailyTips._sum.driverTipAmd ?? 0),
    earningsWeekAmd:
      (weekPayouts._sum.payoutAmd ?? 0) + (weekTips._sum.driverTipAmd ?? 0),
    earningsAllTimeAmd:
      (allTimePayouts._sum.payoutAmd ?? 0) +
      (allTimeTips._sum.driverTipAmd ?? 0),
    completedTripsToday,
    recentTrips: recentOrders.map(toTrip),
    activeJob: activeOrder ? await toJob(activeOrder, driver) : null,
    queuedJob: queuedOrder ? await toJob(queuedOrder, driver) : null,
    offers,
  };
}

async function updateDriverPosition(
  driver: DriverAccount,
  roles: Role[],
  location: {
    lat: number;
    lng: number;
    mocked: boolean;
    accuracyM: number;
    recordedAt: string;
    headingDeg?: number | undefined;
    speedMps?: number | undefined;
  },
  isOnline?: boolean,
  ip?: string,
): Promise<{ driver: DriverAccount; tracking: boolean }> {
  if (!driver.isVerified) {
    throw new ApiError(
      403,
      "DRIVER_NOT_VERIFIED",
      "Driver verification is required before sending location telemetry.",
    );
  }
  const now = new Date();
  const updatedDriver = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "DriverProfile" WHERE "id" = ${driver.id} FOR UPDATE`;
    const current = await transaction.driverProfile.findUnique({
      where: { id: driver.id },
      select: {
        isVerified: true,
        vehicleType: true,
        latitude: true,
        longitude: true,
        locationRecordedAt: true,
        user: { select: { roles: true } },
      },
    });
    if (!current) throw new ApiError(404, "DRIVER_NOT_FOUND", "Driver profile not found.");
    if (!rolesMatchCurrentAccount(roles, current.user.roles)) {
      throw new ApiError(403, "ROLE_CLAIMS_STALE", "Sign in again to refresh account permissions.");
    }
    requireAnyRole(current.user.roles, DRIVER_ROLES, "Driver access is required.");
    if (!current.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Driver verification is required before sending location telemetry.",
      );
    }
    const failure = validateDriverTelemetry({
      mocked: location.mocked,
      accuracyM: location.accuracyM,
      recordedAt: new Date(location.recordedAt),
      ...(location.speedMps === undefined
        ? {}
        : { reportedSpeedMps: location.speedMps }),
      vehicleType: current.vehicleType,
      previousPoint:
        current.latitude !== null && current.longitude !== null
          ? {
              latitude: Number(current.latitude),
              longitude: Number(current.longitude),
            }
          : null,
      previousRecordedAt: current.locationRecordedAt,
      nextPoint: { latitude: location.lat, longitude: location.lng },
      now,
    });
    if (failure === "mocked") {
      void recordAntiFraudFlag({
        kind: "MOCK_GPS",
        subjectType: "DriverProfile",
        subjectId: driver.id,
        userId: driver.user.id,
        ip: ip ?? null,
        metadata: { lat: location.lat, lng: location.lng },
      });
      throw new ApiError(400, "MOCK_LOCATION_REJECTED", "Mocked GPS locations are not accepted.");
    }
    if (failure === "accuracy") {
      throw new ApiError(400, "GPS_ACCURACY_INVALID", "GPS accuracy must be valid.");
    }
    if (failure === "stale") {
      throw new ApiError(400, "GPS_FIX_STALE", "A recent GPS fix is required.");
    }
    if (failure === "velocity") {
      void recordAntiFraudFlag({
        kind: "VELOCITY_JUMP",
        subjectType: "DriverProfile",
        subjectId: driver.id,
        userId: driver.user.id,
        ip: ip ?? null,
        metadata: { lat: location.lat, lng: location.lng, recordedAt: location.recordedAt },
      });
      throw new ApiError(400, "GPS_VELOCITY_INVALID", "GPS movement exceeds the vehicle's safe speed limit.");
    }
    if (
      isOnline === undefined &&
      current.locationRecordedAt &&
      now.getTime() - current.locationRecordedAt.getTime() <
        DRIVER_LOCATION_PERSIST_INTERVAL_MS
    ) {
      return driver;
    }
    const updated = await transaction.driverProfile.update({
      where: { id: driver.id },
      data: {
        latitude: location.lat,
        longitude: location.lng,
        locationAccuracyM: location.accuracyM,
        locationRecordedAt: new Date(location.recordedAt),
        ...(isOnline === undefined ? {} : { isOnline }),
      },
      select: driverSelect,
    });
    await transaction.$executeRaw`
      UPDATE "DriverProfile"
      SET "location" = ST_SetSRID(ST_MakePoint(${location.lng}, ${location.lat}), 4326)::geometry
      WHERE "id" = ${driver.id}
    `;
    return updated;
  });
  const latitude = location.lat;
  const longitude = location.lng;
  await publishDriverLocationUpdate({
    driverId: driver.id,
    latitude,
    longitude,
    recordedAt: new Date().toISOString(),
    isOnline: isOnline ?? driver.isOnline,
    serviceTier: driver.serviceTier ?? undefined,
    vehicleType: driver.vehicleType ?? undefined,
  });
  const [activeOrder, queuedOrder] = await Promise.all([
    getActiveOrder(driver.id),
    getQueuedOrder(driver.id),
  ]);
  const trackingOrders = [activeOrder, queuedOrder].filter(
    (order): order is DriverOrder => order !== null,
  );
  const hasArrivalAccuracy = location.accuracyM <= 50;
  if (activeOrder && hasArrivalAccuracy) {
    const at = { latitude, longitude };
    const pickup = {
      latitude: Number(activeOrder.pickupLatitude),
      longitude: Number(activeOrder.pickupLongitude),
    };
    if (
      (
        activeOrder.status === OrderStatus.ACCEPTED ||
        activeOrder.status === OrderStatus.DRIVER_EN_ROUTE ||
        activeOrder.status === OrderStatus.ARRIVED_AT_PICKUP
      ) &&
      distanceBetweenMeters(at, pickup) <= 50
    ) {
      await prisma.order.updateMany({
        where: {
          id: activeOrder.id,
          driverProfileId: driver.id,
          status: activeOrder.status,
          pickupArrivedAt: null,
        },
        data: { pickupArrivedAt: new Date(location.recordedAt) },
      });
    }
    if (
      activeOrder.type === OrderType.CARGO &&
      activeOrder.status === OrderStatus.IN_TRANSIT &&
      distanceBetweenMeters(at, {
        latitude: Number(activeOrder.dropoffLatitude),
        longitude: Number(activeOrder.dropoffLongitude),
      }) <= 50
    ) {
      await prisma.order.updateMany({
        where: {
          id: activeOrder.id,
          driverProfileId: driver.id,
          status: OrderStatus.IN_TRANSIT,
          dropoffArrivedAt: null,
        },
        data: { dropoffArrivedAt: new Date(location.recordedAt) },
      });
    }
  }
  if (location.speedMps !== undefined && location.speedMps >= 0) {
    void recordTrafficSample({
      lat: location.lat,
      lng: location.lng,
      speedKmh: location.speedMps * 3.6,
      headingDeg: location.headingDeg ?? null,
      timestamp: new Date(location.recordedAt),
    });
  }
  await Promise.all(
    trackingOrders.map((order) =>
      recordDriverLocation(driver.user.id, roles, {
        orderId: order.id,
        latitude,
        longitude,
        accuracyM: location.accuracyM,
        recordedAt: new Date(location.recordedAt).toISOString(),
        ...(location.headingDeg === undefined
          ? {}
          : { headingDeg: location.headingDeg }),
        ...(location.speedMps === undefined
          ? {}
          : { speedMps: location.speedMps }),
        mocked: location.mocked,
      }),
    ),
  );
  return { driver: updatedDriver, tracking: trackingOrders.length > 0 };
}

function send(socket: DriverSocket, value: unknown): void {
  if (socket.readyState === 1) socket.send(JSON.stringify(value));
}

export async function driverAppRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    if (
      request.raw.url?.split("?")[0]?.endsWith("/events") ||
      request.raw.url?.split("?")[0]?.endsWith("/wallet/cash-settlements/webhook") ||
      request.raw.url?.split("?")[0]?.endsWith("/wallet/cancellation-debt/webhook")
    ) return;
    await app.authenticate(request);
    requireAnyRole(request.user.roles, DRIVER_ROLES, "Driver access is required.");
  });

  app.get("/dashboard", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    if (!driver.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Driver verification is required before viewing operational data.",
      );
    }
    return getDashboard(driver, app.log);
  });

  app.get("/active-ride", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    if (!driver.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Driver verification is required before viewing active orders.",
      );
    }
    return getDashboard(driver, app.log);
  });

  app.get("/me/zone-status", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const FALLBACK_ZONES = [
      { name: "Zvartnots Airport", latitude: 40.1472, longitude: 44.3959, radiusMeters: 4000, baseMultiplier: 1.4 },
      { name: "Kentron", latitude: 40.1792, longitude: 44.5151, radiusMeters: 3000, baseMultiplier: 1.15 },
      { name: "Abovyan", latitude: 40.1845, longitude: 44.522, radiusMeters: 1800, baseMultiplier: 1.05 },
    ] as const;
    const dbZones = await prisma.pricingZone.findMany({
      where: { isActive: true },
      select: { name: true, latitude: true, longitude: true, radiusMeters: true, baseMultiplier: true },
    });
    const zones = (dbZones.length ? dbZones : FALLBACK_ZONES).map((z) => ({
      name: z.name,
      latitude: Number(z.latitude),
      longitude: Number(z.longitude),
      radiusMeters: z.radiusMeters,
      baseMultiplier: Number(z.baseMultiplier ?? 1),
    }));
    const driverLat = driver.latitude === null ? null : Number(driver.latitude);
    const driverLng = driver.longitude === null ? null : Number(driver.longitude);
    const zone = driverLat !== null && driverLng !== null
      ? zones
          .map((z) => ({
            zone: z,
            distance: distanceBetweenMeters(
              { latitude: driverLat, longitude: driverLng },
              { latitude: z.latitude, longitude: z.longitude },
            ),
          }))
          .filter(({ zone: z, distance }) => distance <= z.radiusMeters)
          .sort((a, b) => a.distance - b.distance)[0]?.zone ?? null
      : zones[0] ?? null;

    const pendingStatuses = [
      OrderStatus.REQUESTED,
      OrderStatus.ACCEPTED,
      OrderStatus.DRIVER_EN_ROUTE,
      OrderStatus.PREPARING,
      OrderStatus.READY_FOR_PICKUP,
    ];
    const pendingWhere = zone
      ? {
          status: { in: pendingStatuses },
          OR: [
            {
              pickupLatitude: {
                gte: zone.latitude - zone.radiusMeters / 111_320,
                lte: zone.latitude + zone.radiusMeters / 111_320,
              },
              pickupLongitude: {
                gte: zone.longitude - zone.radiusMeters / (111_320 * Math.max(0.2, Math.cos((zone.latitude * Math.PI) / 180))),
                lte: zone.longitude + zone.radiusMeters / (111_320 * Math.max(0.2, Math.cos((zone.latitude * Math.PI) / 180))),
              },
            },
          ],
        }
      : { status: { in: pendingStatuses } };
    const [pendingOrders, onlineDrivers, tierGroups, dayStart] = await Promise.all([
      prisma.order.findMany({
        where: pendingWhere,
        select: { serviceTier: true, driverProfileId: true },
        take: 500,
      }),
      prisma.driverProfile.count({ where: { isOnline: true } }),
      prisma.order.groupBy({
        by: ["serviceTier"],
        where: pendingWhere,
        _count: { _all: true },
      }),
      Promise.resolve(yerevanDayStart()),
    ]);
    const unassigned = pendingOrders.filter((o) => o.driverProfileId === null).length;
    const queueDepth = pendingOrders.length;
    const ratio = queueDepth / Math.max(1, onlineDrivers);
    const surgeMultiplier = Math.min(2.5, zone?.baseMultiplier ?? 1) *
      (ratio <= 1 ? 1 : Math.min(1.5, 1 + (ratio - 1) * 0.4));
    const estWaitMinutes = Math.max(
      1,
      Math.round((unassigned / Math.max(1, onlineDrivers)) * 8 + ratio * 2),
    );
    const tierStanding: Record<string, number> = {};
    for (const g of tierGroups) {
      tierStanding[g.serviceTier ?? "UNKNOWN"] = g._count._all;
    }
    const rating = Number(driver.rating);
    const completedToday = await prisma.order.count({
      where: {
        driverProfileId: driver.id,
        status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
        completedAt: { gte: dayStart },
      },
    });
    const priorityScore = Math.min(
      100,
      Math.round(rating * 14 + Math.min(completedToday, 12) * 3 + (driver.isOnline ? 10 : 0)),
    );
    return {
      zone: zone?.name ?? "Yerevan",
      zoneId: zone?.name ?? null,
      surgeMultiplier: Math.round(surgeMultiplier * 100) / 100,
      queueDepth,
      unassignedOrders: unassigned,
      onlineDrivers,
      estimatedWaitMinutes: estWaitMinutes,
      tierStanding,
      priorityScore,
      driverOnline: driver.isOnline,
      serviceTier: driver.serviceTier ?? null,
    };
  });

  app.get("/history", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const { limit, cursor } = z
      .object({
        limit: z.coerce.number().int().min(1).max(100).default(20),
        cursor: orderIdSchema.optional(),
      })
      .strict()
      .parse(request.query);
    if (cursor) {
      const cursorOrder = await prisma.order.findFirst({
        where: { id: cursor, driverProfileId: driver.id },
        select: { id: true },
      });
      if (!cursorOrder) {
        throw new ApiError(400, "INVALID_HISTORY_CURSOR", "Order history cursor is invalid.");
      }
    }
    const orders = await prisma.order.findMany({
      where: {
        driverProfileId: driver.id,
        status: { in: [OrderStatus.DELIVERED, OrderStatus.COMPLETED] },
        completedAt: { not: null },
      },
      select: driverOrderSelect,
      orderBy: [{ completedAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = orders.length > limit;
    const page = hasMore ? orders.slice(0, limit) : orders;
    return {
      trips: page.map(toTrip),
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
    };
  });

  app.get("/wallet", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const wallet = await prisma.driverWallet.findUnique({
      where: { driverProfileId: driver.id },
      select: {
        escrowBalanceAmd: true,
        cashDebtAmd: true,
        updatedAt: true,
      },
    });
    const cashDebtAmd = wallet?.cashDebtAmd ?? driver.cashDebtAmd;
    return {
      cashDebtAmd,
      escrowBalanceAmd: wallet?.escrowBalanceAmd ?? 0,
      cashDebtLimitAmd: DRIVER_CASH_DEBT_LIMIT_AMD,
      dispatchStatus: driverCashDispatchStatus(
        cashDebtAmd,
        driver.isOnline,
        driver.dispatchBlockedUntil,
      ),
      dispatchBlocked: cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD ||
        (driver.dispatchBlockedUntil !== null &&
          driver.dispatchBlockedUntil.getTime() > Date.now()),
      settlementEnabled: Boolean(env.DRIVER_CASH_SETTLEMENT_WEBHOOK_SECRET),
      dispatchBlockedUntil: driver.dispatchBlockedUntil?.toISOString() ?? null,
      updatedAt: wallet?.updatedAt.toISOString() ?? null,
    };
  });

  app.get("/wallet/cash-receipts.csv", async (request, reply) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const receipts = await prisma.orderFiscalReceipt.findMany({
      where: {
        kind: "CASH_SUMMARY",
        order: {
          driverProfileId: driver.id,
          paymentMethod: "CASH",
          status: { in: [OrderStatus.COMPLETED, OrderStatus.DELIVERED] },
        },
      },
      select: {
        receiptReference: true,
        issuedAt: true,
        stateDutyBaseAmd: true,
        stateDutyFeeAmd: true,
        platformCommissionAmd: true,
        order: { select: { id: true, fareAmd: true } },
      },
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      take: 10_000,
    });
    const csvCell = (value: string | number) =>
      `"${String(value).replaceAll('"', '""')}"`;
    const rows = [
      [
        "receipt_reference",
        "completed_at_utc",
        "order_id",
        "gross_amount_amd",
        "platform_commission_amd",
        "state_duty_base_vonix_commission_amd",
        "state_duty_fee_amd",
        "receipt_status",
      ],
      ...receipts.map((receipt) => [
        receipt.receiptReference,
        receipt.issuedAt.toISOString(),
        receipt.order.id,
        receipt.order.fareAmd,
        receipt.platformCommissionAmd,
        receipt.stateDutyBaseAmd,
        receipt.stateDutyFeeAmd,
        "INTERNAL_SUMMARY_NOT_SRC_ISSUED",
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    return reply
      .header("Content-Type", "text/csv; charset=utf-8")
      .header("Content-Disposition", 'attachment; filename="vonix-cash-order-summaries.csv"')
      .send(csv);
  });

  app.get("/wallet/weekly-statement", async (request) => {
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const statement = await generateDriverWeeklySettlement(driver.id);
    return {
      ...statement,
      periodStart: statement.periodStart.toISOString().slice(0, 10),
      periodEnd: statement.periodEnd.toISOString().slice(0, 10),
      status: statement.status,
      distanceMethod: "STRAIGHT_LINE_ESTIMATE",
      transferNote: "Statement prepared; bank transfer requires a configured payout provider.",
    };
  });

  app.post("/wallet/cash-settlements/webhook", async (request) => {
    const secret = env.DRIVER_CASH_SETTLEMENT_WEBHOOK_SECRET;
    if (!secret) {
      throw new ApiError(
        503,
        "CASH_SETTLEMENT_PROVIDER_UNCONFIGURED",
        "Cash settlement confirmation is unavailable until a signed payment provider is configured.",
      );
    }
    const input = cashSettlementWebhookSchema.parse(request.body);
    if (!validPaymentSignature(
      input,
      typeof request.headers["x-vonix-signature"] === "string"
        ? request.headers["x-vonix-signature"]
        : undefined,
      secret,
    )) {
      throw new ApiError(401, "INVALID_PAYMENT_SIGNATURE", "The payment signature is invalid.");
    }
    const result = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id" FROM "DriverProfile" WHERE "id" = ${input.driverProfileId} FOR UPDATE
      `;
      const prior = await transaction.driverWalletEntry.findUnique({
        where: { externalReference: input.externalReference },
        select: { driverProfileId: true, amountAmd: true, type: true },
      });
      if (prior) {
        if (
          prior.driverProfileId !== input.driverProfileId ||
          prior.amountAmd !== input.amountAmd ||
          prior.type !== "CASH_DEBT_SETTLEMENT"
        ) {
          throw new ApiError(409, "PAYMENT_REFERENCE_REUSED", "This payment reference was already used.");
        }
        const wallet = await transaction.driverWallet.findUnique({
          where: { driverProfileId: input.driverProfileId },
          select: { cashDebtAmd: true },
        });
        const profile = await transaction.driverProfile.findUniqueOrThrow({
          where: { id: input.driverProfileId },
          select: { isOnline: true, dispatchBlockedUntil: true },
        });
        const cashDebtAmd = wallet?.cashDebtAmd ?? 0;
        return {
          alreadyProcessed: true,
          cashDebtAmd,
          dispatchStatus: driverCashDispatchStatus(
            cashDebtAmd,
            profile.isOnline,
            profile.dispatchBlockedUntil,
          ),
        };
      }
      const wallet = await transaction.driverWallet.upsert({
        where: { driverProfileId: input.driverProfileId },
        create: { driverProfileId: input.driverProfileId },
        update: {},
        select: { cashDebtAmd: true },
      });
      if (input.amountAmd > wallet.cashDebtAmd) {
        throw new ApiError(409, "PAYMENT_EXCEEDS_DEBT", "The confirmed payment exceeds the outstanding cash debt.");
      }
      const cashDebtAmd = wallet.cashDebtAmd - input.amountAmd;
      await transaction.driverWallet.update({
        where: { driverProfileId: input.driverProfileId },
        data: { cashDebtAmd },
      });
      const profile = await transaction.driverProfile.update({
        where: { id: input.driverProfileId },
        data: { cashDebtAmd },
        select: { isOnline: true, dispatchBlockedUntil: true },
      });
      await transaction.driverWalletEntry.create({
        data: {
          driverProfileId: input.driverProfileId,
          type: "CASH_DEBT_SETTLEMENT",
          amountAmd: input.amountAmd,
          balanceAfterAmd: cashDebtAmd,
          externalReference: input.externalReference,
        },
      });
      return {
        alreadyProcessed: false,
        cashDebtAmd,
        dispatchStatus: driverCashDispatchStatus(
          cashDebtAmd,
          profile.isOnline,
          profile.dispatchBlockedUntil,
        ),
      };
    });
    await redis.publish(
      DRIVER_DISPATCH_CHANNEL,
      JSON.stringify({
        type: "driver.cash_settlement_processed",
        driverProfileId: input.driverProfileId,
      }),
    );
    return {
      ...result,
      canGoOnline: result.dispatchStatus !== "BLOCKED_PENDING_CASH_SETTLEMENT" &&
        result.dispatchStatus !== "SUSPENDED",
    };
  });

  app.post("/wallet/cancellation-debt/webhook", async (request) => {
    const secret = env.DRIVER_CASH_SETTLEMENT_WEBHOOK_SECRET;
    if (!secret) {
      throw new ApiError(
        503,
        "CANCELLATION_DEBT_PROVIDER_UNCONFIGURED",
        "Cancellation debt settlement is unavailable until a signed payment provider is configured.",
      );
    }
    const input = cancellationDebtWebhookSchema.parse(request.body);
    if (!validPaymentSignature(
      input,
      typeof request.headers["x-vonix-signature"] === "string"
        ? request.headers["x-vonix-signature"]
        : undefined,
      secret,
    )) {
      throw new ApiError(401, "INVALID_PAYMENT_SIGNATURE", "The payment signature is invalid.");
    }
    return prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw<{ locked: boolean }[]>`
        WITH debt_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(
            hashtext('cancel-debt:' || ${input.customerAccountId})::bigint
          )
        )
        SELECT TRUE AS locked FROM debt_lock
      `;
      const prior = await transaction.customerCancellationDebtEntry.findUnique({
        where: { externalReference: input.externalReference },
        select: { userId: true, amountAmd: true },
      });
      if (prior) {
        if (
          prior.userId !== input.customerAccountId ||
          prior.amountAmd !== input.amountAmd
        ) {
          throw new ApiError(409, "PAYMENT_REFERENCE_REUSED", "This payment reference was already used.");
        }
        const customer = await transaction.user.findUniqueOrThrow({
          where: { id: input.customerAccountId },
          select: { cancellationDebtAmd: true },
        });
        return {
          alreadyProcessed: true,
          cancellationDebtAmd: customer.cancellationDebtAmd,
        };
      }
      const customer = await transaction.user.findUnique({
        where: { id: input.customerAccountId },
        select: { cancellationDebtAmd: true },
      });
      if (!customer) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer account was not found.");
      if (input.amountAmd > customer.cancellationDebtAmd) {
        throw new ApiError(409, "PAYMENT_EXCEEDS_DEBT", "The confirmed payment exceeds the cancellation debt.");
      }
      const updated = await transaction.user.update({
        where: { id: input.customerAccountId },
        data: { cancellationDebtAmd: { decrement: input.amountAmd } },
        select: { cancellationDebtAmd: true },
      });
      await transaction.customerCancellationDebtEntry.create({
        data: {
          userId: input.customerAccountId,
          type: "SETTLEMENT",
          amountAmd: input.amountAmd,
          balanceAfterAmd: updated.cancellationDebtAmd,
          externalReference: input.externalReference,
        },
      });
      return {
        alreadyProcessed: false,
        cancellationDebtAmd: updated.cancellationDebtAmd,
      };
    });
  });

  app.patch("/availability", async (request) => {
    const { online, location } = availabilitySchema.parse(request.body);
    const driver = await requireDriver(request.user.sub, request.user.roles);
    if (online && !driver.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Driver verification is required before going online.",
      );
    }
    if (online && !driver.vehicleType) {
      const fallback = defaultVehicleForRoles(request.user.roles);
      if (!fallback) {
        throw new ApiError(
          409,
          "VEHICLE_REQUIRED",
          "Set your vehicle type in your driver profile before going online.",
        );
      }
      await prisma.driverProfile.update({
        where: { id: driver.id },
        data: {
          vehicleType: fallback.vehicleType,
          serviceTier: fallback.serviceTier,
        },
      });
      driver.vehicleType = fallback.vehicleType;
      driver.serviceTier = fallback.serviceTier;
    } else if (online && driver.vehicleType && !driver.serviceTier) {
      const serviceTier = defaultServiceTierForVehicle(driver.vehicleType);
      await prisma.driverProfile.update({
        where: { id: driver.id },
        data: { serviceTier },
      });
      driver.serviceTier = serviceTier;
    }
    if (online && driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
      throw new ApiError(
        409,
        "CASH_SETTLEMENT_REQUIRED",
        "Settle your outstanding cash commission before going online.",
      );
    }
    // Fleet drivers must lock a vehicle shift before going online so the
    // exact car/moped/truck is bound to their active shift.
    if (online) {
      const hasFleetVehicles =
        driver.fleetAssignment !== null ||
        (await prisma.fleetVehicle.count({
          where: { soloDriverId: driver.id, isActive: true },
        })) > 0;
      if (hasFleetVehicles && !driver.activeFleetVehicleId) {
        const activeShift = await prisma.driverVehicleShift.findFirst({
          where: { driverProfileId: driver.id, status: "ACTIVE" },
          select: { id: true },
        });
        if (!activeShift) {
          throw new ApiError(
            409,
            "VEHICLE_SHIFT_REQUIRED",
            "Select your vehicle (Go Online → Choose vehicle) before coming online.",
          );
        }
      }
    }
    if (
      online &&
      driver.dispatchBlockedUntil !== null &&
      driver.dispatchBlockedUntil.getTime() > Date.now()
    ) {
      throw new ApiError(
        409,
        "DRIVER_SUSPENDED",
        "Dispatch is suspended due to repeated accepted-trip cancellations.",
      );
    }
    if (online && location) {
      await updateDriverPosition(
        driver,
        request.user.roles,
        location,
        true,
        request.ip,
      );
      return { online: true };
    }
    if (online && (driver.latitude === null || driver.longitude === null)) {
      throw new ApiError(
        409,
        "DRIVER_LOCATION_REQUIRED",
        "A current location is required before going online.",
      );
    }
    await prisma.driverProfile.update({
      where: { id: driver.id },
      data: { isOnline: online },
    });
    if (online && driver.latitude !== null && driver.longitude !== null) {
      await publishDriverLocationUpdate({
        driverId: driver.id,
        latitude: Number(driver.latitude),
        longitude: Number(driver.longitude),
        recordedAt: new Date().toISOString(),
        isOnline: true,
        serviceTier: driver.serviceTier ?? undefined,
        vehicleType: driver.vehicleType ?? undefined,
      });
    } else {
      await publishDriverPresenceUpdate({
        driverId: driver.id,
        isOnline: online,
        serviceTier: driver.serviceTier ?? undefined,
        vehicleType: driver.vehicleType ?? undefined,
      });
      if (!online) {
        await redis.zrem("drivers:locations", driver.id);
      }
    }
    return { online };
  });

  app.post("/requests/:requestId/accept", async (request) => {
    const { requestId } = rejectParamsSchema.parse(request.params);
    await requireIdempotencyKey(request, `driver-order-accept:${requestId}`);
    const driver = await requireDriver(request.user.sub, request.user.roles);
    if (!driver.isOnline) {
      throw new ApiError(409, "DRIVER_OFFLINE", "Go online before accepting an order.");
    }
    if (driver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
      throw new ApiError(
        409,
        "CASH_SETTLEMENT_REQUIRED",
        "Settle your outstanding cash commission before accepting orders.",
      );
    }
    if (
      driver.dispatchBlockedUntil !== null &&
      driver.dispatchBlockedUntil.getTime() > Date.now()
    ) {
      throw new ApiError(403, "DRIVER_SUSPENDED", "Dispatch is temporarily suspended.");
    }
    if (!driver.isVerified) {
      throw new ApiError(
        403,
        "DRIVER_NOT_VERIFIED",
        "Driver verification is required before accepting orders.",
      );
    }
    const order = await prisma.order.findUnique({
      where: { id: requestId },
      select: driverOrderSelect,
    });
    if (!order || order.status !== OrderStatus.REQUESTED) {
      throw new ApiError(409, "ORDER_UNAVAILABLE", "This request is no longer available.");
    }
    if (order.rejectedDriverIds.includes(driver.id)) {
      throw new ApiError(409, "ORDER_UNAVAILABLE", "This request is no longer available to this driver.");
    }
    if (!canDriverServeOrder(
      {
        roles: driver.user.roles,
        vehicleType: driver.vehicleType,
        serviceTier: driver.serviceTier,
      },
      order,
    )) {
      throw new ApiError(
        403,
        "VEHICLE_NOT_ELIGIBLE",
        "This vehicle cannot accept this order type.",
      );
    }
    const activeOrder = await getActiveOrder(driver.id);
    const queuedOrder = await getQueuedOrder(driver.id);
    if (queuedOrder) {
      throw new ApiError(
        409,
        "DRIVER_QUEUE_FULL",
        "Complete your queued request before accepting another.",
      );
    }
    let chainRoutes: ChainRouteMetadata | undefined;
    if (activeOrder) {
      if (
        activeOrder.status !== OrderStatus.IN_TRANSIT &&
        activeOrder.status !== OrderStatus.PICKED_UP
      ) {
        throw new ApiError(
          409,
          "DRIVER_TRIP_NOT_CHAINABLE",
          "Finish the active pickup phase before accepting another request.",
        );
      }
      if (driver.latitude === null || driver.longitude === null) {
        throw new ApiError(
          409,
          "DRIVER_LOCATION_REQUIRED",
          "A current driver location is required to accept a chained request.",
        );
      }
      try {
        const eligibility = await getChainEligibility(
            activeOrder.id,
            asCoordinate(activeOrder.pickupLatitude, activeOrder.pickupLongitude),
            asCoordinate(driver.latitude, driver.longitude),
            asCoordinate(activeOrder.dropoffLatitude, activeOrder.dropoffLongitude),
        );
        if (!eligibility.eligible) {
          throw new ApiError(
            409,
            "DRIVER_TRIP_NOT_CHAINABLE",
            "This request can only be chained when the current trip is near completion.",
          );
        }
        chainRoutes = await calculateChainRoutes(
          asCoordinate(driver.latitude, driver.longitude),
          asCoordinate(activeOrder.dropoffLatitude, activeOrder.dropoffLongitude),
          asCoordinate(order.pickupLatitude, order.pickupLongitude),
        );
        if (driver.vehicleType === "MOPED") {
          if (
            !mopedDeliveryTypes.has(activeOrder.type) ||
            !mopedDeliveryTypes.has(order.type)
          ) {
            throw new ApiError(
              409,
              "MOPED_CHAIN_TYPE_UNSUPPORTED",
              "Moped couriers can only stack delivery orders.",
            );
          }
          const sameMerchant =
            activeOrder.merchantId !== null &&
            activeOrder.merchantId === order.merchantId;
          if (
            !sameMerchant &&
            distanceFromPointToRouteMeters(
              asCoordinate(order.pickupLatitude, order.pickupLongitude),
              chainRoutes.currentTrip,
            ) > MAX_MOPED_CHAIN_DETOUR_METERS
          ) {
            throw new ApiError(
              409,
              "MOPED_CHAIN_OUTSIDE_CORRIDOR",
              "The next pickup is more than 1.5 km from the current delivery corridor.",
            );
          }
          const activeCapacity = orderCapacityMetrics(activeOrder);
          const nextCapacity = orderCapacityMetrics(order);
          const combinedQuantity =
            totalOrderQuantity(activeOrder.items) + totalOrderQuantity(order.items);
          if (
            combinedQuantity > MOPED_ORDER_QUANTITY_LIMIT ||
            activeCapacity.weightKg + nextCapacity.weightKg >
              MOPED_ORDER_WEIGHT_LIMIT_KG ||
            activeCapacity.volumeLiters + nextCapacity.volumeLiters >
              MOPED_ORDER_VOLUME_LIMIT_LITERS ||
            Math.max(
              activeCapacity.largestDimensionCm,
              nextCapacity.largestDimensionCm,
            ) > MOPED_ORDER_MAX_DIMENSION_CM ||
            dispatchCapacityForOrder({
              type: activeOrder.type,
              items: [...activeOrder.items, ...order.items],
            }) !== "moped"
          ) {
            throw new ApiError(
              409,
              "MOPED_CHAIN_CAPACITY_EXCEEDED",
              "These deliveries exceed the moped's safe combined capacity.",
            );
          }
        }
      } catch (error) {
        if (error instanceof ApiError) throw error;
        app.log.error(
          {
            driverId: driver.id,
            activeOrderId: activeOrder.id,
            requestId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "OSRM could not calculate chained dispatch routes.",
        );
        throw new ApiError(
          503,
          "CHAIN_ROUTING_UNAVAILABLE",
          "Chained routing is temporarily unavailable. Try again shortly.",
        );
      }
    }
    const offerLockToken = randomUUID();
    const offerLockAcquired = await acquireOrderOfferLock(
      requestId,
      driver.id,
      offerLockToken,
    );
    if (!offerLockAcquired) {
      throw new ApiError(409, "ORDER_ALREADY_CLAIMED", "Another driver is claiming this request.");
    }
    let assigned: { count: number };
    try {
      try {
      assigned = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw(
          Prisma.sql`SELECT "id" FROM "DriverProfile" WHERE "id" = ${driver.id} FOR UPDATE`,
        );
        const currentDriver = await tx.driverProfile.findUniqueOrThrow({
          where: { id: driver.id },
          select: { cashDebtAmd: true, dispatchBlockedUntil: true },
        });
        if (currentDriver.cashDebtAmd >= DRIVER_CASH_DEBT_LIMIT_AMD) {
          throw new ApiError(
            409,
            "CASH_SETTLEMENT_REQUIRED",
            "Settle your outstanding cash commission before accepting orders.",
          );
        }
        if (
          currentDriver.dispatchBlockedUntil &&
          currentDriver.dispatchBlockedUntil.getTime() > Date.now()
        ) {
          throw new ApiError(403, "DRIVER_SUSPENDED", "Dispatch is temporarily suspended.");
        }
        const [currentActive, currentQueued] = await Promise.all([
          tx.order.findFirst({
            where: {
              driverProfileId: driver.id,
              isQueued: false,
              status: { in: activeStatuses },
            },
            select: { id: true },
          }),
          tx.order.findFirst({
            where: {
              driverProfileId: driver.id,
              isQueued: true,
              status: { in: activeStatuses },
            },
            select: {
              id: true,
              type: true,
              serviceTier: true,
              deliveryDetails: true,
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
          }),
        ]);
        if (currentQueued) {
          throw new ApiError(
            409,
            "DRIVER_QUEUE_FULL",
            "Another request was already added to your queue.",
          );
        }
        if ((currentActive?.id ?? null) !== (activeOrder?.id ?? null)) {
          throw new ApiError(
            409,
            "DRIVER_STATE_CHANGED",
            "The active trip changed. Refresh requests before accepting another.",
          );
        }
        return tx.order.updateMany({
          where: {
            id: requestId,
            status: OrderStatus.REQUESTED,
            isOnHold: false,
            driverProfileId: null,
            NOT: { rejectedDriverIds: { has: driver.id } },
          },
          data: {
            status: OrderStatus.ACCEPTED,
            driverProfileId: driver.id,
            isQueued: Boolean(currentActive),
            ...(chainRoutes ? { chainRoutes } : {}),
          },
        });
      });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new ApiError(
            409,
            "DRIVER_QUEUE_FULL",
            "Another request was already added to your queue.",
          );
        }
        throw error;
      }
    } finally {
      await releaseOrderOfferLock(requestId, driver.id, offerLockToken);
    }
    if (assigned.count !== 1) {
      throw new ApiError(409, "ORDER_ALREADY_ASSIGNED", "This request has already been assigned.");
    }
    await releaseDispatchOfferTarget(requestId, driver.id);
    await redis.set(
      `tracking:assignment:${request.user.sub}:${requestId}`,
      driver.id,
      "EX",
      24 * 60 * 60,
    );
    await incrementDriverDispatchMetric(driver.id, "accepted");
    const acceptedOrder = await prisma.order.findUnique({
      where: { id: requestId },
      select: driverOrderSelect,
    });
    if (!acceptedOrder) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "The assigned order could not be loaded.");
    }
    try {
      await publishOrderStatus(
        acceptedOrder.id,
        acceptedOrder.status,
        acceptedOrder.updatedAt,
      );
    } catch (error) {
      request.log.warn(
        {
          orderId: acceptedOrder.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Could not publish the driver's order acceptance; client polling will recover the state.",
      );
    }
    if (chainRoutes) {
      try {
        await publishChainRoutes(
          acceptedOrder.id,
          driver.user.id,
          chainRoutes,
        );
      } catch (error) {
        app.log.error(
          {
            orderId: acceptedOrder.id,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "Could not publish chained route metadata; passenger clients can reload it from the order API.",
        );
      }
    }
    return await toJob(acceptedOrder, driver);
  });

  app.post("/requests/:requestId/reject", async (request, reply) => {
    const { requestId } = rejectParamsSchema.parse(request.params);
    const driver = await requireDriver(request.user.sub, request.user.roles);
    const order = await prisma.order.findFirst({
      where: {
        id: requestId,
        status: OrderStatus.REQUESTED,
        isOnHold: false,
        driverProfileId: null,
        type: {
            in: [
              OrderType.RIDE,
              OrderType.CARGO,
              OrderType.EXPRESS_MOPED,
              OrderType.FOOD_DELIVERY,
              OrderType.GROCERY_PICKUP,
              OrderType.PHARMA_PRESCRIPTION,
            ],
          },
      },
      select: {
          id: true,
          type: true,
          serviceTier: true,
          deliveryDetails: true,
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
    if (
        !order ||
        !canDriverServeOrder(
          {
            roles: driver.user.roles,
            vehicleType: driver.vehicleType,
            serviceTier: driver.serviceTier,
          },
          {
            type: order.type,
            serviceTier: order.serviceTier,
            items: order.items,
            deliveryDetails: order.deliveryDetails,
          },
        )
    ) {
      throw new ApiError(404, "ORDER_NOT_AVAILABLE", "This request is no longer available.");
    }
    const rejection = await prisma.order.updateMany({
      where: {
        id: order.id,
        status: OrderStatus.REQUESTED,
        driverProfileId: null,
      },
      data: { rejectedDriverIds: { push: driver.id } },
    });
    if (rejection.count !== 1) {
      throw new ApiError(409, "ORDER_UNAVAILABLE", "This request is no longer available.");
    }
    const rejectedKey = `driver:rejected:${driver.id}`;
    await redis.eval(
      `
        local added = redis.call("SADD", KEYS[1], ARGV[1])
        local ttl = redis.call("TTL", KEYS[1])
        if added == 1 or ttl < 0 then
          redis.call("EXPIRE", KEYS[1], ARGV[2])
        end
        return added
      `,
      1,
      rejectedKey,
      order.id,
      24 * 60 * 60,
    );
    await releaseDispatchOfferTarget(order.id, driver.id);
    try {
      await publishDriverOrderCreated(order.id);
    } catch (error) {
      app.log.error(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "Could not wake the next driver after an offer rejection; connected drivers will recover via polling.",
      );
    }
    await incrementDriverDispatchMetric(driver.id, "rejected");
    return reply.code(204).send();
  });

  app.put("/location", updateDriverLocation);
  app.post("/location", updateDriverLocation);

  app.get(
    "/events",
    {
      websocket: true,
      preValidation: async (request) => {
        const origin = request.headers.origin;
        if (!isAllowedWebSocketOrigin(origin, env.CORS_ORIGINS, env.NODE_ENV)) {
          throw new ApiError(
            403,
            "ORIGIN_NOT_ALLOWED",
            "This WebSocket origin is not allowed.",
          );
        }

      },
    },
    (socket: DriverSocket, request) => {
      let authenticated = false;
      let driver: DriverAccount | null = null;
      let roles: Role[] = [];
      let offerIds = new Set<string>();
      let activeSnapshot: DriverOrder | null = null;
      let queuedSnapshot: DriverOrder | null = null;
      let pollTimer: NodeJS.Timeout | undefined;
      let heartbeatTimer: NodeJS.Timeout | undefined;
      let polling = false;
      let closed = false;
      let removeDispatchListener: (() => void) | undefined;
      const unauthorizedSocket = () => socket.close(1008, "Authentication required");

      const poll = async () => {
        if (!driver || closed || polling) return;
        polling = true;
        try {
          driver = await requireDriver(driver.user.id, roles);
          const [offers, active, queued] = await Promise.all([
            getOffers(driver, app.log),
            getActiveOrder(driver.id),
            getQueuedOrder(driver.id),
          ]);
          const nextOfferIds = new Set(offers.map((offer) => offer.requestId));
          if (
            activeSnapshot &&
            (!active || activeSnapshot.id !== active.id)
          ) {
            const finalOrder = await prisma.order.findUnique({
              where: { id: activeSnapshot.id },
              select: driverOrderSelect,
            });
            if (
              finalOrder?.status === OrderStatus.COMPLETED ||
              finalOrder?.status === OrderStatus.DELIVERED
            ) {
              const dashboard = await getDashboard(driver, app.log);
              const trip = dashboard.recentTrips.find(
                (item) => item.requestId === finalOrder.id,
              );
              if (trip) {
                send(socket, {
                  type: "job.completed",
                  requestId: finalOrder.id,
                  trip,
                  earningsTodayAmd: dashboard.earningsTodayAmd,
                  completedTripsToday: dashboard.completedTripsToday,
                });
              }
            } else if (finalOrder?.status === OrderStatus.CANCELLED) {
              send(socket, { type: "job.cancelled", requestId: finalOrder.id });
            } else if (finalOrder?.status === OrderStatus.REQUESTED) {
              send(socket, { type: "job.cancelled", requestId: finalOrder.id });
            }
          }
          if (
            active &&
            (!activeSnapshot ||
              activeSnapshot.id !== active.id ||
              activeSnapshot.status !== active.status ||
              activeSnapshot.isOnHold !== active.isOnHold ||
              activeSnapshot.updatedAt.getTime() !== active.updatedAt.getTime() ||
              activeSnapshot.pickupArrivedAt?.getTime() !==
                active.pickupArrivedAt?.getTime())
          ) {
            send(socket, { type: "job.updated", job: await toJob(active, driver) });
          }
          if (
            queued &&
            (!queuedSnapshot ||
              queuedSnapshot.id !== queued.id ||
              queuedSnapshot.status !== queued.status ||
              queuedSnapshot.isOnHold !== queued.isOnHold ||
              queuedSnapshot.updatedAt.getTime() !== queued.updatedAt.getTime() ||
              queuedSnapshot.pickupArrivedAt?.getTime() !==
                queued.pickupArrivedAt?.getTime())
          ) {
            send(socket, { type: "job.updated", job: await toJob(queued, driver) });
          } else if (queuedSnapshot && !queued) {
            const finalQueuedOrder = await prisma.order.findUnique({
              where: { id: queuedSnapshot.id },
              select: driverOrderSelect,
            });
            if (
              finalQueuedOrder?.status === OrderStatus.CANCELLED ||
              finalQueuedOrder?.status === OrderStatus.DELIVERED ||
              finalQueuedOrder?.status === OrderStatus.COMPLETED
            ) {
              if (finalQueuedOrder.status === OrderStatus.CANCELLED) {
                send(socket, {
                  type: "job.cancelled",
                  requestId: finalQueuedOrder.id,
                });
              }
            }
          }
          for (const offer of offers) {
            if (!offerIds.has(offer.requestId)) {
              send(socket, { type: "offer.created", offer });
            }
          }
          for (const requestId of offerIds) {
            if (!nextOfferIds.has(requestId)) {
              send(socket, { type: "offer.withdrawn", requestId });
            }
          }
          offerIds = nextOfferIds;
          activeSnapshot = active;
          queuedSnapshot = queued;
        } catch (error) {
          app.log.error(
            { errorName: error instanceof Error ? error.name : "UnknownError" },
            "Could not refresh the driver event feed.",
          );
          send(socket, {
            type: "driver.error",
            code: "FEED_UNAVAILABLE",
            message: "Live updates are temporarily unavailable.",
          });
        } finally {
          polling = false;
        }
      };

      const handleMessage = async (data: Buffer | string) => {
        let value: unknown;
        try {
          value = JSON.parse(data.toString());
        } catch {
          unauthorizedSocket();
          return;
        }
        if (!authenticated) {
          const auth = authMessageSchema.safeParse(value);
          if (!auth.success) {
            unauthorizedSocket();
            return;
          }
          let claims: AccessClaims;
          try {
            claims = await authenticateAccessToken(app, auth.data.accessToken);
          } catch {
            unauthorizedSocket();
            return;
          }
          try {
            driver = await requireDriver(claims.sub, claims.roles);
          } catch {
            unauthorizedSocket();
            return;
          }
          roles = claims.roles;
          authenticated = true;
          send(socket, { type: "driver.authenticated" });
          const [offers, active, queued] = await Promise.all([
            getOffers(driver, app.log),
            getActiveOrder(driver.id),
            getQueuedOrder(driver.id),
          ]);
          offerIds = new Set(offers.map((offer) => offer.requestId));
          activeSnapshot = active;
          queuedSnapshot = queued;
          send(socket, {
            type: "driver.ready",
            offers,
            ...(active ? { activeJob: await toJob(active, driver) } : {}),
            ...(queued ? { queuedJob: await toJob(queued, driver) } : {}),
          });
          if (!dispatchSubscription) {
                dispatchSubscription = redisSubscriber
                  .subscribe(DRIVER_DISPATCH_CHANNEL)
              .then(() => undefined)
              .catch((error: unknown) => {
                dispatchSubscription = null;
                throw error;
              });
          }
          await dispatchSubscription;
          const notify = () => void poll();
          dispatchListeners.add(notify);
          removeDispatchListener = () => dispatchListeners.delete(notify);
          pollTimer = setInterval(() => void poll(), 1_500);
          pollTimer.unref();
          heartbeatTimer = setInterval(() => {
            send(socket, { type: "ping" });
          }, 5_000);
          heartbeatTimer.unref();
          return;
        }
        const heartbeat = z.object({ type: z.literal("ping") }).strict().safeParse(value);
        if (heartbeat.success) {
          send(socket, { type: "pong" });
          return;
        }
        const location = locationMessageSchema.safeParse(value);
        if (!location.success || !driver) return;
        try {
          const position = await updateDriverPosition(
            driver,
            roles,
            location.data.location,
          );
          driver = position.driver;
          void poll();
        } catch (error) {
          app.log.warn(
            { errorName: error instanceof Error ? error.name : "UnknownError" },
            "Could not persist an authenticated driver position.",
          );
          send(socket, {
            type: "driver.error",
            code: error instanceof ApiError ? error.code : "LOCATION_UPDATE_REJECTED",
            message: error instanceof ApiError
              ? error.message
              : "The location update could not be accepted.",
          });
        }

      };

      socket.on("message", (data) => {
        void handleMessage(data).catch((error: unknown) => {
          app.log.error(
            { errorName: error instanceof Error ? error.name : "UnknownError" },
            "Could not process a driver event message.",
          );
          unauthorizedSocket();
        });
      });
      socket.on("close", () => {
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        removeDispatchListener?.();
      });
      setTimeout(() => {
        if (!authenticated && !closed) unauthorizedSocket();
      }, 10_000).unref();
    },
  );
}

async function updateDriverLocation(request: FastifyRequest) {
  const location = driverLocationSchema.parse(request.body);
  const driver = await requireDriver(request.user.sub, request.user.roles);
  const result = await updateDriverPosition(
    driver,
    request.user.roles,
    location,
    undefined,
    request.ip,
  );
  return { updated: true, tracking: result.tracking };
}

export async function mopedLocationCompatibilityRoutes(
  app: FastifyInstance,
): Promise<void> {
  app.addHook("preHandler", app.authenticate);
  app.post("/location", updateDriverLocation);
}
