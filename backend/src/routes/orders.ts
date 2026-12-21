import {
  OrderStatus,
  OrderType,
  OrderItemAvailability,
  Prisma,
  Role,
  ServiceTier,
  StoreOrderStatus,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { orderCreateSchema } from "../schemas.js";
import {
  dispatchSearchStartedAtKey,
  publishDriverOrderCreated,
  redis,
  releaseDispatchOfferTarget,
} from "../redis.js";
import {
  flushTrackingTrail,
  publishCourierStoreVerified,
  publishOrderStatus,
} from "../websocket/tracking.js";
import {
  canDriverServeOrder,
  dispatchCapacityForOrder,
  serviceTierForOrder,
} from "../dispatchService.js";
import { pickupVerificationMatches } from "../pickupVerification.js";
import { requireIdempotencyKey } from "../idempotency.js";
import { env } from "../config.js";
import { isTrustedArrivalLocation } from "../locationIntegrity.js";
import { settleCompletedOrder } from "../orderSettlement.js";
import { dispatchMerchantWebhook } from "./fleetVehicles.js";
import {
  calculatePricingReceipt,
  isPricingReceipt,
  MERCHANT_COMMISSION_RATE,
  publicReceiptLines,
  type PricingReceipt,
} from "../pricing.js";
import { foodStoreCategory } from "../foodOrderTracking.js";
import { applyOrderCompletionRewards } from "../retentionLadder.js";
import { orderIdSchema } from "../entityIds.js";
import { wakeDriverRecoveryScan, wakeOrderRequestScans } from "../scanFlags.js";
import { publicOrderNumber, sectorSequenceForOrder, withSectorSequences } from "../entityIds.js";
import {
  cancelOrderWithDeferredFee,
  createOrderWithPendingCancellationFees,
  isDeferredCancellationFeeDue,
  DEFERRED_CANCELLATION_FEE_AMD,
} from "../deferredCancellationFees.js";
import { routeQuoteKey, routeQuoteLockKey } from "./routeQuoteKeys.js";
import { assertPointsInActiveServiceRegions } from "../geo/serviceAreas.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { redeemPromoForOrder, releasePromoRedemption } from "../promoPricing.js";

const statusSchema = z.object({ status: z.enum(OrderStatus) }).strict();
const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: orderIdSchema.optional(),
}).strict();
const orderIdParams = z.object({ orderId: orderIdSchema }).strict();
const cancellationDebtStatuses = new Set<OrderStatus>([
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
]);
const cancellableStatuses = new Set<OrderStatus>([
  OrderStatus.REQUESTED,
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
]);

function customerCancellationDebtAmd(
  order: {
    createdAt: Date;
    status: OrderStatus;
    deliveryDetails: Prisma.JsonValue | null;
    deliveryFeeAmd: number;
    items: {
      unitPriceAmd: number;
      quantity: number;
      availability: OrderItemAvailability;
    }[];
  },
  now: Date,
): number {
  if (
    now.getTime() - order.createdAt.getTime() < 60_000 ||
    !cancellationDebtStatuses.has(order.status)
  ) {
    return 0;
  }
  const itemsTotal = order.items.reduce(
    (sum, item) =>
      sum +
      (item.availability === "AVAILABLE"
        ? item.unitPriceAmd * item.quantity
        : 0),
    0,
  );
  const details =
    typeof order.deliveryDetails === "object" &&
    order.deliveryDetails !== null &&
    !Array.isArray(order.deliveryDetails)
      ? order.deliveryDetails
      : null;
  const baseDeliveryFee =
    details && typeof details.baseDeliveryFeeAmd === "number"
      ? details.baseDeliveryFeeAmd
      : order.deliveryFeeAmd;
  return itemsTotal + baseDeliveryFee;
}

const reviewSchema = z.object({
  subject: z.enum(["driver", "merchant"]),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  tipAmd: z.number().int().min(0).max(1_000_000).optional(),
}).strict();
const foodFeedbackSchema = z.object({
  deliveryRating: z.number().int().min(1).max(5),
  merchantRating: z.number().int().min(1).max(5),
}).strict();
const orderControlSchema = z.object({
  action: z.enum(["hold", "resume"]),
}).strict();
const orderEditSchema = z.object({
  items: z.array(z.object({
    itemId: z.string().cuid(),
    quantity: z.number().int().min(0).max(99),
  }).strict()).min(1).max(100),
  notes: z.string().trim().max(1000),
}).strict();
type StoredRouteQuote = {
  id: string;
  customerId?: string | null;
  service: "taxi" | "moped" | "cargo";
  rideClass?: "start" | "comfort" | "comfort_plus" | "electro" | "multi_place" | "business";
  dispatchCapacity?: "moped" | "car" | "cargo" | "standard";
  deliveryCapacity?: {
    packageType: "envelope" | "small_box" | "thermal_bag";
    packageWeightKg?: number;
    packageDimensionsCm?: { length: number; width: number; height: number };
  };
  cargoDetails?: {
    vehicleClass: "small_van" | "medium_truck" | "heavy_mover";
    movers: 0 | 1 | 2;
    packingMaterials: boolean;
  };
  cargoAddOnFareAmd?: number;
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  stops?: { lat: number; lng: number }[];
  fareAmd: number;
  welcomeDiscountAmd?: number;
  promoDiscountAmd?: number;
  promoCodeId?: string | null;
  pricingReceipt: PricingReceipt;
};

function isStoredRouteQuote(value: unknown): value is StoredRouteQuote {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const quote = value as Partial<StoredRouteQuote>;
  const pointIsValid = (point: unknown) =>
    Boolean(
      point &&
      typeof point === "object" &&
      !Array.isArray(point) &&
      typeof (point as { lat?: unknown }).lat === "number" &&
      typeof (point as { lng?: unknown }).lng === "number",
    );
  return typeof quote.id === "string" &&
    ["taxi", "moped", "cargo"].includes(quote.service ?? "") &&
    pointIsValid(quote.origin) &&
    pointIsValid(quote.destination) &&
    Number.isSafeInteger(quote.fareAmd) &&
    (quote.fareAmd ?? 0) > 0 &&
    (quote.stops === undefined ||
      (Array.isArray(quote.stops) && quote.stops.every(pointIsValid))) &&
    isPricingReceipt(quote.pricingReceipt);
}

function routeQuoteServiceForOrder(
  type: OrderType,
): StoredRouteQuote["service"] | null {
  if (type === OrderType.RIDE) return "taxi";
  if (type === OrderType.EXPRESS_MOPED) return "moped";
  if (type === OrderType.CARGO) return "cargo";
  return null;
}

function sameRouteDeliveryDetails(
  quote: StoredRouteQuote,
  received: unknown,
): boolean {
  if (quote.service === "taxi") return received === undefined;
  if (!received || typeof received !== "object" || Array.isArray(received)) {
    return false;
  }
  const details = received as Record<string, unknown>;
  if (quote.service === "moped") {
    const dimensions =
      typeof details.packageDimensionsCm === "object" &&
      details.packageDimensionsCm !== null &&
      !Array.isArray(details.packageDimensionsCm)
        ? details.packageDimensionsCm as Record<string, unknown>
        : null;
    const normalized = details.service === "moped"
      ? {
          packageType: details.packageType,
          ...(typeof details.packageWeightKg === "number"
            ? { packageWeightKg: details.packageWeightKg }
            : {}),
          ...(dimensions
            ? {
                packageDimensionsCm: {
                  length: dimensions.length,
                  width: dimensions.width,
                  height: dimensions.height,
                },
              }
            : {}),
        }
      : undefined;
    return JSON.stringify(quote.deliveryCapacity) === JSON.stringify(normalized);
  }
  return details.service === "cargo" &&
    quote.cargoDetails !== undefined &&
    quote.cargoDetails.vehicleClass === details.vehicleClass &&
    quote.cargoDetails.movers === details.movers &&
    quote.cargoDetails.packingMaterials === details.packingMaterials &&
    quote.cargoAddOnFareAmd === details.addOnFareAmd;
}

async function loadRouteQuoteForOrder(input: {
  quoteId: string;
  type: OrderType;
  origin: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  stops: { location: { lat: number; lng: number } }[] | undefined;
  customerId: string;
  deliveryDetails: unknown;
}): Promise<StoredRouteQuote> {
  const rawQuote = await redis.get(routeQuoteKey(input.quoteId));
  if (!rawQuote) {
    throw new ApiError(409, "QUOTE_EXPIRED", "This fare quote expired. Recalculate the fare and try again.");
  }
  let parsedQuote: unknown;
  try {
    parsedQuote = JSON.parse(rawQuote) as unknown;
  } catch {
    await redis.del(routeQuoteKey(input.quoteId));
    throw new ApiError(502, "INVALID_QUOTE", "The fare quote is invalid.");
  }
  if (
    !isStoredRouteQuote(parsedQuote) ||
    parsedQuote.id !== input.quoteId ||
    (parsedQuote.customerId && parsedQuote.customerId !== input.customerId) ||
    parsedQuote.service !== routeQuoteServiceForOrder(input.type) ||
    !sameRoutePoint(parsedQuote.origin, input.origin) ||
    !sameRoutePoint(parsedQuote.destination, input.destination) ||
    (parsedQuote.stops ?? []).length !== (input.stops ?? []).length ||
    (parsedQuote.stops ?? []).some((point, index) => {
      const received = input.stops?.[index]?.location;
      return !received || !sameRoutePoint(point, received);
    }) ||
    !sameRouteDeliveryDetails(parsedQuote, input.deliveryDetails)
  ) {
    throw new ApiError(409, "QUOTE_MISMATCH", "The fare quote does not match this order.");
  }
  assertPointsInActiveServiceRegions([
    parsedQuote.origin,
    ...(parsedQuote.stops ?? []),
    parsedQuote.destination,
  ]);
  return parsedQuote;
}

function sameRoutePoint(
  expected: { lat: number; lng: number },
  received: { lat: number; lng: number },
): boolean {
  return expected.lat === received.lat && expected.lng === received.lng;
}

export function shouldRedispatchDriverCancellation(status: OrderStatus): boolean {
  return (
    status === OrderStatus.ACCEPTED ||
    status === OrderStatus.DRIVER_EN_ROUTE ||
    status === OrderStatus.ARRIVED_AT_PICKUP
  );
}

const transitions: Record<OrderStatus, OrderStatus[]> = {
  REQUESTED: [OrderStatus.ACCEPTED, OrderStatus.CANCELLED],
  PAYMENT_FAILED_PENDING_RETRY: [
    OrderStatus.REQUESTED,
    OrderStatus.CANCELLED,
  ],
  ACCEPTED: [
    OrderStatus.DRIVER_EN_ROUTE,
    OrderStatus.PREPARING,
    OrderStatus.CANCELLED,
  ],
  DRIVER_EN_ROUTE: [OrderStatus.ARRIVED_AT_PICKUP, OrderStatus.CANCELLED],
  ARRIVED_AT_PICKUP: [
    OrderStatus.PREPARING,
    OrderStatus.PICKED_UP,
    OrderStatus.CANCELLED,
  ],
  PREPARING: [OrderStatus.READY_FOR_PICKUP, OrderStatus.CANCELLED],
  READY_FOR_PICKUP: [OrderStatus.PICKED_UP, OrderStatus.CANCELLED],
  READY_FOR_DELIVERY: [OrderStatus.IN_TRANSIT],
  PICKED_UP: [OrderStatus.IN_TRANSIT],
  IN_TRANSIT: [OrderStatus.DELIVERED, OrderStatus.COMPLETED],
  DELIVERED: [OrderStatus.COMPLETED],
  COMPLETED: [],
  CANCELLED: [],
};

function foodTrackingStage(order: {
  status: OrderStatus;
  storeStatus: StoreOrderStatus | null;
  pickupVerifiedAt?: Date | null;
}): number {
  if (order.status === OrderStatus.DELIVERED || order.status === OrderStatus.COMPLETED) return 5;
  if (order.status === OrderStatus.IN_TRANSIT) return 4;
  if (
    order.pickupVerifiedAt ||
    order.status === OrderStatus.PICKED_UP ||
    order.status === OrderStatus.READY_FOR_DELIVERY
  ) return 3;
  if (
    order.status === OrderStatus.DRIVER_EN_ROUTE ||
    order.status === OrderStatus.ARRIVED_AT_PICKUP
  ) return 2;
  if (
    order.storeStatus === StoreOrderStatus.ACCEPTED ||
    order.storeStatus === StoreOrderStatus.PREPARING ||
    order.storeStatus === StoreOrderStatus.READY_FOR_PICKUP ||
    order.status === OrderStatus.ACCEPTED ||
    order.status === OrderStatus.PREPARING ||
    order.status === OrderStatus.READY_FOR_PICKUP
  ) return 1;
  return 0;
}

function yerevanCalendarDate(now = new Date()): Date {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yerevan",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime())) {
    throw new Error("Unable to determine the Yerevan business date.");
  }
  return parsed;
}

async function getCustomerOrderHistory(customerId: string, query: unknown) {
  const { limit, cursor } = historyQuerySchema.parse(query);
  if (cursor) {
    const cursorOrder = await prisma.order.findFirst({
      where: { id: cursor, customerId },
      select: { id: true },
    });
    if (!cursorOrder) {
      throw new ApiError(400, "INVALID_HISTORY_CURSOR", "Order history cursor is invalid.");
    }

  }
  const orders = await prisma.order.findMany({
    // Include merchant delivery-only orders where this user is the recipient.
    where: { OR: [{ customerId }, { recipientUserId: customerId }] },
    select: {
      id: true,
      type: true,
      status: true,
      isOnHold: true,
      pickupVerifiedAt: true,
      pickupLabel: true,
      pickupLatitude: true,
      pickupLongitude: true,
      dropoffLabel: true,
      dropoffLatitude: true,
      dropoffLongitude: true,
      fareAmd: true,
      deferredCancellationFeeAmd: true,
      driverTipAmd: true,
      waitingChargeAmd: true,
      pricingReceipt: true,
      fiscalReceipt: {
        select: {
          kind: true,
          receiptReference: true,
          currency: true,
          payload: true,
          qrData: true,
          stateDutyBaseAmd: true,
          stateDutyFeeAmd: true,
          platformCommissionAmd: true,
          issuedAt: true,
          externalProvider: true,
        },
      },
      pickupArrivedAt: true,
      pickupDepartedAt: true,
      dropoffArrivedAt: true,
      settledAt: true,
      paymentMethod: true,
      deliveryDetails: true,
      driver: {
        select: {
          latitude: true,
          longitude: true,
          vehicleType: true,
          serviceTier: true,
          vehicleMake: true,
          vehicleModel: true,
          vehicleYear: true,
          vehicleColor: true,
          vehicleRegistration: true,
          rating: true,
          activeFleetVehicle: {
            select: {
              makeModel: true,
              color: true,
              plateNumber: true,
              vehicleClass: true,
            },
          },
          fleetAssignment: {
            select: {
              fleetPartner: { select: { name: true } },
            },
          },
          user: { select: { firstName: true, lastName: true, phone: true } },
        },
      },
      merchant: {
        select: {
          businessName: true,
          category: true,
          imageUrl: true,
          latitude: true,
          longitude: true,
          user: { select: { phone: true } },
        },
      },
      currency: true,
      createdAt: true,
      updatedAt: true,
      completedAt: true,
      items: {
        select: {
          id: true,
          itemName: true,
          quantity: true,
          unitPriceAmd: true,
          availability: true,
        },
      },
      storeStatus: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const hasMore = orders.length > limit;
  const page = hasMore ? orders.slice(0, limit) : orders;
  const sequencedPage = await withSectorSequences(page);
  return {
    orders: sequencedPage.map(({ pricingReceipt, sectorSequence, ...order }) => ({
      ...order,
      pickupLatitude: Number(order.pickupLatitude),
      pickupLongitude: Number(order.pickupLongitude),
      dropoffLatitude: Number(order.dropoffLatitude),
      dropoffLongitude: Number(order.dropoffLongitude),
      isOnHold: order.isOnHold,
      orderNumber: publicOrderNumber({ ...order, sectorSequence }),
      ...(order.merchant
        ? {
            storeCategory: foodStoreCategory(order.merchant.category),
            ...(order.merchant.imageUrl
              ? { merchantImageUrl: order.merchant.imageUrl }
              : {}),
            ...(order.merchant.user.phone
              ? { merchantPhone: order.merchant.user.phone }
              : {}),
          }
        : {}),
      receiptLines: publicReceiptLines(pricingReceipt),
      ...(typeof order.deliveryDetails === "object" &&
      order.deliveryDetails !== null &&
      !Array.isArray(order.deliveryDetails) &&
      typeof order.deliveryDetails.notes === "string"
        ? { notes: order.deliveryDetails.notes }
        : {}),
      trackingStage: foodTrackingStage(order),
      pickupLocation: {
        lat: Number(order.merchant?.latitude ?? order.pickupLatitude),
        lng: Number(order.merchant?.longitude ?? order.pickupLongitude),
      },
      dropoffLocation: {
        lat: Number(order.dropoffLatitude),
        lng: Number(order.dropoffLongitude),
      },
      ...(order.driver &&
      order.driver.latitude !== null &&
      order.driver.longitude !== null
        ? {
            courierLocation: {
              lat: Number(order.driver.latitude),
              lng: Number(order.driver.longitude),
            },
          }
        : {}),
      ...(order.driver
        ? {
            courierProfile: {
              fullName: `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim(),
              phone: order.driver.user.phone ?? null,
              driverPhoto: null,
              rating: Number(order.driver.rating),
              vehicleType: order.driver.vehicleType,
              vehicleMake: order.driver.vehicleMake,
              vehicleModel: order.driver.vehicleModel,
              vehicleYear: order.driver.vehicleYear,
              vehicleColor: order.driver.activeFleetVehicle?.color ?? order.driver.vehicleColor,
              vehicleMakeModel:
                order.driver.activeFleetVehicle?.makeModel ??
                ([
                  order.driver.vehicleYear,
                  order.driver.vehicleMake,
                  order.driver.vehicleModel,
                ]
                  .filter((v) => v != null && String(v).trim() !== "")
                  .join(" ") || null),
              vehicleClass:
                order.driver.activeFleetVehicle?.vehicleClass ?? order.driver.serviceTier,
              plateNumber:
                order.driver.activeFleetVehicle?.plateNumber ?? order.driver.vehicleRegistration,
              fleetCompanyName: order.driver.fleetAssignment?.fleetPartner.name ?? null,
              vehicleRegistration: order.driver.vehicleRegistration,
            },
          }
        : {}),
      items: order.items.map((item) => ({
        id: item.id,
        name: item.itemName,
        quantity: item.quantity,
        unitPriceAmd: item.unitPriceAmd,
        availability: item.availability,
      })),
    })),
    nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
  };
}

export async function orderRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.post("/", async (request, reply) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CLIENT_ACCESS_REQUIRED", "A customer account is required.");
    }
    if (request.user.isGuest) {
      throw new ApiError(401, "AUTH_REQUIRED", "Create an account or sign in to place orders.");
    }
    const input = orderCreateSchema.parse(request.body);
    await requireIdempotencyKey(request, "order-create");
    const isMobilityOrder = routeQuoteServiceForOrder(input.type) !== null;
    const quote = isMobilityOrder
      ? await loadRouteQuoteForOrder({
          quoteId: input.quoteId!,
          type: input.type,
          origin: { lat: input.pickupLatitude, lng: input.pickupLongitude },
          destination: { lat: input.dropoffLatitude, lng: input.dropoffLongitude },
          stops: input.stops,
          customerId: request.user.sub,
          deliveryDetails: input.deliveryDetails,
        })
      : null;
    if (quote) {
      const priorOrder = await prisma.order.findUnique({
        where: { routeQuoteId: quote.id },
        select: { id: true },
      });
      if (priorOrder) {
        throw new ApiError(409, "QUOTE_ALREADY_USED", "This fare quote was already used.");
      }
      const lock = await redis.set(
        routeQuoteLockKey(quote.id),
        request.user.sub,
        "EX",
        30,
        "NX",
      );
      if (lock !== "OK") {
        throw new ApiError(409, "QUOTE_ALREADY_BOOKING", "This fare is already being submitted.");
      }
    }
    if (
      input.type === OrderType.PHARMA_PRESCRIPTION &&
      !input.prescriptionObjectKey
    ) {
      throw new ApiError(400, "PRESCRIPTION_REQUIRED", "A prescription document is required.");
    }
    if (
      input.prescriptionObjectKey &&
      !input.prescriptionObjectKey.startsWith(`prescriptions/${request.user.sub}/`)
    ) {
      throw new ApiError(400, "INVALID_PRESCRIPTION_REFERENCE", "Prescription reference is invalid.");
    }
    let promoRedemptionId: string | null = null;
    try {
      if (quote?.promoCodeId && (quote.promoDiscountAmd ?? 0) > 0) {
        const promo = await prisma.promoCode.findUnique({
          where: { id: quote.promoCodeId },
          select: { maxUses: true, maxUsesPerUser: true },
        });
        const redemption = await prisma.$transaction((transaction) =>
          redeemPromoForOrder(transaction, {
            promoId: quote.promoCodeId!,
            userId: request.user.sub,
            maxUses: promo?.maxUses ?? null,
            maxUsesPerUser: promo?.maxUsesPerUser ?? null,
            installId: getInstallIdFromRequest(request),
            discountAmd: quote.promoDiscountAmd!,
            subtotalAmd:
              quote.fareAmd +
              (quote.welcomeDiscountAmd ?? 0) +
              (quote.promoDiscountAmd ?? 0),
          }),
        );
        promoRedemptionId = redemption.redemptionId;
      }
      const serviceTier = quote
        ? quote.service === "moped" &&
            (quote.dispatchCapacity === "car" || quote.dispatchCapacity === "cargo")
          ? quote.dispatchCapacity === "cargo"
            ? ServiceTier.CARGO
            : ServiceTier.START
          : serviceTierForOrder(
              input.type,
              quote.rideClass === "comfort" ||
                  quote.rideClass === "comfort_plus" ||
                  quote.rideClass === "electro"
                ? ServiceTier.COMFORT
                : quote.rideClass === "multi_place" ||
                    quote.rideClass === "business"
                  ? ServiceTier.BUSINESS
                  : ServiceTier.START,
            )
        : serviceTierForOrder(input.type);
      const order = await createOrderWithPendingCancellationFees(request.user.sub, {
        customerId: request.user.sub,
        type: input.type,
        serviceTier,
        pickupLabel: input.pickupLabel,
        pickupLatitude: input.pickupLatitude,
        pickupLongitude: input.pickupLongitude,
        dropoffLabel: input.dropoffLabel,
        dropoffLatitude: input.dropoffLatitude,
        dropoffLongitude: input.dropoffLongitude,
        fareAmd: quote?.fareAmd ?? input.fareAmd,
        ...(quote
          ? {
              routeQuoteId: quote.id,
              pricingReceipt: quote.pricingReceipt as Prisma.InputJsonValue,
              welcomeDiscountAmd: quote.welcomeDiscountAmd ?? 0,
              promoDiscountAmd: quote.promoDiscountAmd ?? 0,
              promoCodeId: quote.promoCodeId ?? null,
            }
          : {}),
        ...(input.deliveryDetails
          ? {
              deliveryDetails: input.deliveryDetails as Prisma.InputJsonValue,
            }
          : {}),
        ...(input.stops?.length ? { routeStops: input.stops } : {}),
        ...(input.merchantId ? { merchantId: input.merchantId } : {}),
        ...(input.prescriptionObjectKey
          ? { prescriptionObjectKey: input.prescriptionObjectKey }
          : {}),
        ...(input.notes ? { notes: input.notes } : {}),
      }, {
        id: true,
        type: true,
        status: true,
        fareAmd: true,
        deferredCancellationFeeAmd: true,
        pricingReceipt: true,
        createdAt: true,
      });
      if (promoRedemptionId) {
        await prisma.promoRedemption.update({
          where: { id: promoRedemptionId },
          data: { orderId: order.id },
        });
      }
      if (quote) await redis.del(routeQuoteKey(quote.id));
      await publishOrderStatus(order.id, order.status, order.createdAt);
      wakeOrderRequestScans();
      return reply.code(201).send({ order });
    } catch (cause) {
      if (promoRedemptionId) {
        await releasePromoRedemption(promoRedemptionId);
      }
      throw cause;
    } finally {
      if (quote) await redis.del(routeQuoteLockKey(quote.id));
    }
  });

  app.get("/", async (request) =>
    getCustomerOrderHistory(request.user.sub, request.query));

  app.get("/history", async (request) =>
    getCustomerOrderHistory(request.user.sub, request.query));

  app.get("/cancellation-debt", async (request) => {
    const customer = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: {
        cancellationDebtAmd: true,
        consecutiveCancellations: true,
        cancellationDebtEntries: {
          select: {
            type: true,
            amountAmd: true,
            balanceAfterAmd: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });
    if (!customer) throw new ApiError(404, "CUSTOMER_NOT_FOUND", "Customer account was not found.");
    return {
      balanceAmd: customer.cancellationDebtAmd,
      consecutiveCancellations: customer.consecutiveCancellations,
      cashPaymentRestricted: false,
      entries: customer.cancellationDebtEntries,
    };
  });

  app.post("/:orderId/verify-pickup", async (request) => {
    const { orderId } = orderIdParams.parse(request.params);
    const { payload } = z.object({
      payload: z.string().trim().min(1).max(4096),
    }).strict().parse(request.body);
    let decodedPayload: unknown;
    try {
      decodedPayload = JSON.parse(payload);
    } catch {
      throw new ApiError(400, "INVALID_PICKUP_QR", "Store pickup QR code is invalid.");
    }
    const qr = z.object({
      orderId: orderIdSchema,
      orderVerificationPin: z.string().regex(/^\d{8}$/),
    }).strict().safeParse(decodedPayload);
    if (!qr.success) {
      throw new ApiError(400, "INVALID_PICKUP_QR", "Store pickup QR code is invalid.");
    }
    if (qr.data.orderId !== orderId) {
      throw new ApiError(
        400,
        "PICKUP_QR_ORDER_MISMATCH",
        "This pickup QR code belongs to a different order.",
      );
    }
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        driverProfileId: true,
        merchantId: true,
        pickupVerificationPinHash: true,
        pickupVerifiedAt: true,
        driver: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (!order.merchantId) {
      throw new ApiError(409, "STORE_PICKUP_NOT_REQUIRED", "This order does not require store pickup verification.");
    }
    if (!order.driverProfileId || order.driver?.userId !== request.user.sub) {
      throw new ApiError(403, "FORBIDDEN", "Only the assigned courier can verify this store pickup.");
    }
    if (order.status !== OrderStatus.ARRIVED_AT_PICKUP || order.pickupVerifiedAt) {
      throw new ApiError(409, "PICKUP_NOT_VERIFIABLE", "This order is not awaiting store pickup verification.");
    }
    if (!order.pickupVerificationPinHash) {
      throw new ApiError(409, "PICKUP_QR_NOT_ISSUED", "The store has not issued a pickup QR code.");
    }
    const attemptsKey = `order:pickup:verify-attempts:${orderId}:${order.driverProfileId}`;
    const attempts = await redis.incr(attemptsKey);
    if (attempts === 1) await redis.expire(attemptsKey, 15 * 60);
    if (attempts > 5) {
      throw new ApiError(429, "PICKUP_VERIFICATION_RATE_LIMITED", "Too many pickup verification attempts.");
    }
    if (!pickupVerificationMatches(
      orderId,
      qr.data.orderVerificationPin,
      order.pickupVerificationPinHash,
    )) {
      throw new ApiError(400, "PICKUP_QR_MISMATCH", "This pickup QR code does not match the order.");
    }
    const verifiedAt = new Date();
    const updated = await prisma.order.updateMany({
      where: {
        id: order.id,
        driverProfileId: order.driverProfileId,
        status: OrderStatus.ARRIVED_AT_PICKUP,
        pickupVerificationPinHash: order.pickupVerificationPinHash,
        pickupVerifiedAt: null,
      },
      data: {
        status: OrderStatus.READY_FOR_DELIVERY,
        pickupVerifiedAt: verifiedAt,
      },
    });
    if (!updated.count) {
      throw new ApiError(409, "PICKUP_ALREADY_VERIFIED", "This store pickup was already verified.");
    }
    await publishOrderStatus(order.id, OrderStatus.READY_FOR_DELIVERY, verifiedAt);
    await publishCourierStoreVerified(order.id, verifiedAt);
    return {
      orderId: order.id,
      status: OrderStatus.READY_FOR_DELIVERY,
      verifiedAt: verifiedAt.toISOString(),
    };
  });

  app.post("/:orderId/control", async (request) => {
    if (request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "MERCHANT_CONTROL_ONLY", "Only the organization receiving this order can pause or resume it.");
    }
    const { orderId } = orderIdParams.parse(request.params);
    const { action } = orderControlSchema.parse(request.body);
    const order = await prisma.order.findFirst({
      where: { id: orderId, customerId: request.user.sub },
      select: {
        id: true,
        type: true,
        status: true,
        storeStatus: true,
        isOnHold: true,
        pickupVerifiedAt: true,
        driverProfileId: true,
        driver: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    const storeOrder =
      order.type === OrderType.FOOD_DELIVERY ||
      order.type === OrderType.GROCERY_PICKUP ||
      order.type === OrderType.PHARMA_PRESCRIPTION;
    if (!storeOrder) {
      throw new ApiError(409, "ORDER_CONTROL_UNAVAILABLE", "Hold is available for store orders.");
    }
    if (
      order.status !== OrderStatus.REQUESTED ||
      order.storeStatus !== StoreOrderStatus.PENDING ||
      order.pickupVerifiedAt
    ) {
      throw new ApiError(409, "ORDER_CONTROL_LOCKED", "Orders can only be held before merchant preparation and courier pickup.");
    }
    if (action === "hold" && order.isOnHold) return { isOnHold: true };
    if (action === "resume" && !order.isOnHold) return { isOnHold: false };
    const changed = await prisma.order.updateMany({
      where: {
        id: order.id,
        customerId: request.user.sub,
        status: OrderStatus.REQUESTED,
        storeStatus: StoreOrderStatus.PENDING,
        isOnHold: order.isOnHold,
      },
      data: { isOnHold: action === "hold" },
    });
    if (changed.count !== 1) {
      throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were updating it.");
    }
    if (action === "hold") {
      if (order.driverProfileId) {
        await releaseDispatchOfferTarget(order.id, order.driverProfileId);
      }
      await redis.del(dispatchSearchStartedAtKey(order.id));
    } else {
      await publishDriverOrderCreated(order.id);
      wakeOrderRequestScans();
    }
    await publishOrderStatus(order.id, order.status);
    return { isOnHold: action === "hold" };
  });

  app.patch("/:orderId/edit", async (request) => {
    if (request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "MERCHANT_CONTROL_ONLY", "Only the organization receiving this order can edit it.");
    }
    const { orderId } = orderIdParams.parse(request.params);
    const input = orderEditSchema.parse(request.body);
    const edited = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw(
        Prisma.sql`SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE`,
      );
      const current = await transaction.order.findFirst({
        where: { id: orderId, customerId: request.user.sub },
        select: {
          id: true,
          type: true,
          status: true,
          storeStatus: true,
          pickupVerifiedAt: true,
          fareAmd: true,
          deliveryFeeAmd: true,
          serviceFeeAmd: true,
          waitingChargeAmd: true,
          driverTipAmd: true,
          pricingReceipt: true,
          deliveryDetails: true,
          items: {
            select: {
              id: true,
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
        },
      });
      if (!current) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
      const storeOrder =
        current.type === OrderType.FOOD_DELIVERY ||
        current.type === OrderType.GROCERY_PICKUP ||
        current.type === OrderType.PHARMA_PRESCRIPTION;
      if (
        !storeOrder ||
        current.status !== OrderStatus.REQUESTED ||
        current.storeStatus !== StoreOrderStatus.PENDING ||
        current.pickupVerifiedAt
      ) {
        throw new ApiError(409, "ORDER_EDIT_LOCKED", "Orders can only be edited before merchant preparation begins.");
      }
      if (!isPricingReceipt(current.pricingReceipt)) {
        throw new ApiError(409, "ORDER_RECEIPT_UNAVAILABLE", "The order receipt cannot be recalculated.");
      }
      const requestedItems = new Map(input.items.map((item) => [item.itemId, item.quantity]));
      if (
        requestedItems.size !== current.items.length ||
        current.items.some((item) => !requestedItems.has(item.id))
      ) {
        throw new ApiError(400, "INVALID_ORDER_ITEMS", "Edit all existing order items without adding new catalog items.");
      }
      const details =
        typeof current.deliveryDetails === "object" &&
        current.deliveryDetails !== null &&
        !Array.isArray(current.deliveryDetails)
          ? current.deliveryDetails as Record<string, Prisma.JsonValue>
          : {};
      const selectedCapacity =
        details.dispatchCapacity === "moped" ||
        details.dispatchCapacity === "car" ||
        details.dispatchCapacity === "cargo"
          ? details.dispatchCapacity
          : dispatchCapacityForOrder({
              type: current.type,
              items: current.items,
              deliveryDetails: details,
            });
      const capacityDetails = { ...details, dispatchCapacity: undefined };
      const editedCapacity = dispatchCapacityForOrder({
        type: current.type,
        items: current.items.map((item) => ({
          quantity: requestedItems.get(item.id) ?? 0,
          catalogItem: item.catalogItem,
        })),
        deliveryDetails: capacityDetails,
      });
      if (editedCapacity !== selectedCapacity) {
        throw new ApiError(
          409,
          "ORDER_CAPACITY_CHANGE_REQUIRES_REQUOTE",
          "This change requires a different delivery vehicle. Place a new order to get an updated delivery quote.",
        );
      }
      const itemSubtotalAmd = current.items.reduce(
        (sum, item) => sum + item.unitPriceAmd * (requestedItems.get(item.id) ?? 0),
        0,
      );
      if (itemSubtotalAmd <= 0) {
        throw new ApiError(400, "ORDER_REQUIRES_ITEMS", "An order must contain at least one item.");
      }
      const oldSubtotal = current.items.reduce(
        (sum, item) => sum + item.unitPriceAmd * item.quantity,
        0,
      );
      const serviceFeeRate = oldSubtotal > 0
        ? current.serviceFeeAmd / oldSubtotal
        : 0.05;
      const serviceFeeAmd = Math.max(100, Math.round(itemSubtotalAmd * serviceFeeRate));
      const driverSettlement = current.pricingReceipt.settlements.find((share) => share.party === "driver");
      const merchantSettlement = current.pricingReceipt.settlements.find((share) => share.party === "merchant");
      const driverCommissionRate = driverSettlement && driverSettlement.grossAmd > 0
        ? driverSettlement.commissionAmd / driverSettlement.grossAmd
        : 0.14;
      const merchantCommissionRate = merchantSettlement && merchantSettlement.grossAmd > 0
        ? merchantSettlement.commissionAmd / merchantSettlement.grossAmd
        : MERCHANT_COMMISSION_RATE;
      const pricingReceipt = calculatePricingReceipt({
        service: "food",
        baseFareAmd: itemSubtotalAmd + current.deliveryFeeAmd + serviceFeeAmd +
          current.waitingChargeAmd + current.driverTipAmd,
        itemSubtotalAmd,
        deliveryFeeAmd: current.deliveryFeeAmd,
        serviceFeeAmd,
        waitingChargeAmd: current.waitingChargeAmd,
        driverTipAmd: current.driverTipAmd,
        driverCommissionRate,
        merchantCommissionRate,
      });
      for (const item of current.items) {
        const quantity = requestedItems.get(item.id) ?? 0;
        if (quantity === 0) {
          await transaction.orderItem.delete({ where: { id: item.id } });
        } else {
          await transaction.orderItem.update({
            where: { id: item.id },
            data: { quantity },
          });
        }
      }
      const changed = await transaction.order.updateMany({
        where: {
          id: current.id,
          customerId: request.user.sub,
          status: OrderStatus.REQUESTED,
          storeStatus: StoreOrderStatus.PENDING,
          pickupVerifiedAt: null,
        },
        data: {
          fareAmd: pricingReceipt.totalAmd,
          serviceFeeAmd,
          pricingReceipt: pricingReceipt as Prisma.InputJsonValue,
          deliveryDetails: {
            ...details,
            notes: input.notes,
          } as Prisma.InputJsonValue,
        },
      });
      if (changed.count !== 1) {
        throw new ApiError(409, "ORDER_CHANGED", "The order changed while you were editing it.");
      }
      return current.id;
    });
    await publishOrderStatus(edited, OrderStatus.REQUESTED);
    return { orderId: edited, updated: true };
  });

  app.get("/:orderId/cancellation-preview", async (request) => {
    const { orderId } = orderIdParams.parse(request.params);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customerId: true,
        status: true,
        pickupArrivedAt: true,
        createdAt: true,
        driverProfileId: true,
        deliveryFeeAmd: true,
        deliveryDetails: true,
        items: {
          select: {
            unitPriceAmd: true,
            quantity: true,
            availability: true,
          },
        },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (order.customerId !== request.user.sub) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (
      order.status !== OrderStatus.CANCELLED &&
      !cancellableStatuses.has(order.status)
    ) {
      throw new ApiError(409, "ORDER_NOT_CANCELLABLE", "This order can no longer be cancelled.");
    }
    const now = new Date();
    const customerDebtAmd =
      order.status === OrderStatus.CANCELLED
        ? 0
        : customerCancellationDebtAmd(order, now);
    const deferredFeeAmd =
      order.status !== OrderStatus.CANCELLED &&
      customerDebtAmd === 0 &&
      order.driverProfileId !== null &&
      isDeferredCancellationFeeDue(
        order.status,
        order.pickupArrivedAt,
        now,
      ) &&
      now.getTime() - order.createdAt.getTime() >= 60_000
        ? DEFERRED_CANCELLATION_FEE_AMD
        : 0;
    return {
      cancellationFeeAmd: customerDebtAmd + deferredFeeAmd,
      cancellationDebtAmd: customerDebtAmd,
      deferredCancellationFeeAmd: deferredFeeAmd,
    };
  });

  app.post("/:orderId/cancel", async (request) => {
    const { orderId } = orderIdParams.parse(request.params);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customerId: true,
        status: true,
        pickupArrivedAt: true,
        createdAt: true,
        driverProfileId: true,
        type: true,
        storeStatus: true,
        fareAmd: true,
        deliveryFeeAmd: true,
        items: {
          select: {
            unitPriceAmd: true,
            quantity: true,
            availability: true,
          },
        },
        deliveryDetails: true,
        driver: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (order.customerId !== request.user.sub) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status === OrderStatus.CANCELLED) return { status: OrderStatus.CANCELLED };
    const isStoreOrder =
      order.type === OrderType.FOOD_DELIVERY ||
      order.type === OrderType.GROCERY_PICKUP ||
      order.type === OrderType.PHARMA_PRESCRIPTION;
    if (!cancellableStatuses.has(order.status)) {
      throw new ApiError(409, "ORDER_NOT_CANCELLABLE", "This order can no longer be cancelled.");
    }
    const now = new Date();
    const cancellation = await cancelOrderWithDeferredFee({
      orderId: order.id,
      customerAccountId: request.user.sub,
      expectedStatus: order.status,
      customerCancellationDebtAmd: customerCancellationDebtAmd(order, now),
      ...(isStoreOrder && order.storeStatus
        ? { expectedStoreStatus: order.storeStatus }
        : {}),
      changedErrorCode: "ORDER_CHANGED",
      changedErrorMessage: "Order was updated by another request.",
    });
    if (cancellation.alreadyCancelled) {
      return {
        status: OrderStatus.CANCELLED,
        deferredCancellationFeeAmd: 0,
      };
    }
    if (order.driver?.userId) {
      await redis.del(`tracking:assignment:${order.driver.userId}:${order.id}`);
    }
    await flushTrackingTrail(order.id);
    await publishOrderStatus(order.id, OrderStatus.CANCELLED);
    return {
      status: OrderStatus.CANCELLED,
      deferredCancellationFeeAmd: cancellation.feeAmd,
      cancellationDebtAmd: cancellation.cancellationDebtAmd,
    };
  });

  app.post("/:orderId/reviews", async (request, reply) => {
    const { orderId } = orderIdParams.parse(request.params);
    const input = reviewSchema.parse(request.body);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customerId: true,
        status: true,
        fareAmd: true,
        driverTipAmd: true,
        driverProfileId: true,
        pricingReceipt: true,
        driver: { select: { userId: true } },
        merchant: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (order.customerId !== request.user.sub) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status !== OrderStatus.DELIVERED && order.status !== OrderStatus.COMPLETED) {
      throw new ApiError(409, "ORDER_NOT_COMPLETED", "Reviews are available after delivery.");
    }
    if (input.tipAmd !== undefined && input.subject !== "driver") {
      throw new ApiError(400, "TIP_REQUIRES_DRIVER_REVIEW", "Tips can only be submitted with a driver review.");
    }
    const subjectId = input.subject === "driver"
      ? order.driver?.userId
      : order.merchant?.userId;
    if (!subjectId) {
      throw new ApiError(409, "REVIEW_SUBJECT_UNAVAILABLE", "This order has no eligible review subject.");
    }
    try {
      const review = await prisma.$transaction(async (transaction) => {
        if (input.tipAmd !== undefined) {
          await transaction.$queryRaw`
            SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE
          `;
          const currentTipAmd = order.driverTipAmd;
          if (input.tipAmd < currentTipAmd) {
            throw new ApiError(
              400,
              "TIP_CANNOT_DECREASE",
              "A submitted driver tip cannot be reduced.",
            );
          }
          const additionalTipAmd = input.tipAmd - currentTipAmd;
          if (additionalTipAmd > 0) {
            if (!isPricingReceipt(order.pricingReceipt)) {
              throw new ApiError(
                409,
                "ORDER_SETTLEMENT_NOT_FOUND",
                "The settled receipt is unavailable for tip processing.",
              );
            }
            if (!order.driverProfileId) {
              throw new ApiError(
                409,
                "REVIEW_SUBJECT_UNAVAILABLE",
                "This order has no eligible driver settlement.",
              );
            }
            const driverShare = order.pricingReceipt.settlements.find(
              (share) => share.party === "driver",
            );
            const ledgerEntry = await transaction.orderLedgerEntry.findUnique({
              where: {
                orderId_party_entryType: {
                  orderId: order.id,
                  party: "DRIVER",
                  entryType: "SETTLEMENT",
                },
              },
              select: { id: true },
            });
            const financials = await transaction.orderFinancials.findUnique({
              where: { orderId: order.id },
              select: { id: true },
            });
            if (!driverShare || !ledgerEntry || !financials) {
              throw new ApiError(
                409,
                "ORDER_SETTLEMENT_NOT_FOUND",
                "The driver settlement is unavailable for tip processing.",
              );
            }
            const updatedReceipt = {
              ...order.pricingReceipt,
              totalAmd: order.pricingReceipt.totalAmd + additionalTipAmd,
              driverPayoutAmd:
                order.pricingReceipt.driverPayoutAmd + additionalTipAmd,
              lines: [
                ...order.pricingReceipt.lines.filter((line) => line.label !== "Tip"),
                { label: "Tip", amountAmd: input.tipAmd },
              ],
              settlements: order.pricingReceipt.settlements.map((share) =>
                share.party === "driver"
                  ? {
                      ...share,
                      grossAmd: share.grossAmd + additionalTipAmd,
                      payoutAmd: share.payoutAmd + additionalTipAmd,
                    }
                  : share,
              ),
            };
            await transaction.order.update({
              where: { id: order.id },
              data: {
                driverTipAmd: input.tipAmd,
                fareAmd: { increment: additionalTipAmd },
                pricingReceipt: updatedReceipt as Prisma.InputJsonValue,
              },
            });
            await transaction.orderFinancials.update({
              where: { orderId: order.id },
              data: {
                grossFare: { increment: additionalTipAmd },
                driverPayout: { increment: additionalTipAmd },
              },
            });
            await transaction.orderLedgerEntry.update({
              where: {
                orderId_party_entryType: {
                  orderId: order.id,
                  party: "DRIVER",
                  entryType: "SETTLEMENT",
                },
              },
              data: {
                grossAmd: { increment: additionalTipAmd },
                payoutAmd: { increment: additionalTipAmd },
              },
            });
          }
        }
        const created = await transaction.review.create({
          data: {
            orderId: order.id,
            authorId: request.user.sub,
            subjectId,
            rating: input.rating,
            ...(input.comment ? { comment: input.comment } : {}),
          },
          select: { id: true, orderId: true, subjectId: true, rating: true, comment: true, createdAt: true },
        });
        return created;
      });
      return reply.code(201).send({ review });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "A review has already been submitted for this order.");
      }
      throw error;
    }
  });

  app.post("/:orderId/feedback", async (request, reply) => {
    const { orderId } = orderIdParams.parse(request.params);
    const input = foodFeedbackSchema.parse(request.body);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customerId: true,
        type: true,
        status: true,
        driver: { select: { userId: true } },
        merchant: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (order.customerId !== request.user.sub) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (
      order.status !== OrderStatus.DELIVERED &&
      order.status !== OrderStatus.COMPLETED
    ) {
      throw new ApiError(409, "ORDER_NOT_COMPLETED", "Reviews are available after delivery.");
    }
    if (
      order.type !== OrderType.FOOD_DELIVERY &&
      order.type !== OrderType.GROCERY_PICKUP &&
      order.type !== OrderType.PHARMA_PRESCRIPTION
    ) {
      throw new ApiError(409, "FOOD_FEEDBACK_UNAVAILABLE", "This order does not support delivery feedback.");
    }
    if (!order.driver?.userId || !order.merchant?.userId) {
      throw new ApiError(409, "REVIEW_SUBJECT_UNAVAILABLE", "This order has no eligible delivery or merchant review subject.");
    }
    try {
      const reviews = await prisma.$transaction([
        prisma.review.create({
          data: {
            orderId: order.id,
            authorId: order.customerId,
            subjectId: order.driver.userId,
            rating: input.deliveryRating,
          },
          select: { id: true, subjectId: true, rating: true },
        }),
        prisma.review.create({
          data: {
            orderId: order.id,
            authorId: order.customerId,
            subjectId: order.merchant.userId,
            rating: input.merchantRating,
          },
          select: { id: true, subjectId: true, rating: true },
        }),
      ]);
      return reply.code(201).send({ reviews });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "P2002"
      ) {
        throw new ApiError(409, "REVIEW_ALREADY_SUBMITTED", "Feedback has already been submitted for this order.");
      }
      throw error;
    }
  });

  app.get("/:orderId", async (request) => {
    const { orderId } = orderIdParams.parse(request.params);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customerId: true,
        driverProfileId: true,
        recipientUserId: true,
        driver: {
          select: {
            userId: true,
            vehicleType: true,
            serviceTier: true,
            vehicleMake: true,
            vehicleModel: true,
            vehicleYear: true,
            vehicleColor: true,
            vehicleRegistration: true,
            latitude: true,
            longitude: true,
            rating: true,
            activeFleetVehicle: {
              select: {
                makeModel: true,
                color: true,
                plateNumber: true,
                vehicleClass: true,
              },
            },
            fleetAssignment: {
              select: {
                fleetPartner: { select: { name: true } },
              },
            },
            user: { select: { firstName: true, lastName: true, phone: true } },
          },
        },
        merchant: { select: { userId: true } },
        type: true,
        status: true,
        chainRoutes: true,
        pickupLabel: true,
        pickupLatitude: true,
        pickupLongitude: true,
        dropoffLabel: true,
        dropoffLatitude: true,
        dropoffLongitude: true,
        fareAmd: true,
        createdAt: true,
        updatedAt: true,
        waitingChargeAmd: true,
        pricingReceipt: true,
        fiscalReceipt: {
          select: {
            kind: true,
            receiptReference: true,
            currency: true,
            payload: true,
            qrData: true,
            stateDutyBaseAmd: true,
            stateDutyFeeAmd: true,
            platformCommissionAmd: true,
            issuedAt: true,
            externalProvider: true,
          },
        },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    const permitted = [
      order.customerId,
      order.recipientUserId,
      order.driver?.userId,
      order.merchant?.userId,
    ].includes(request.user.sub) || request.user.roles.includes(Role.ADMIN);
    if (!permitted) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    const driver = order.driver
      ? {
          ...order.driver,
          fullName: `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim(),
          phone: order.driver.user.phone ?? null,
          vehicleMakeModel:
            order.driver.activeFleetVehicle?.makeModel ??
            ([
              order.driver.vehicleYear,
              order.driver.vehicleMake,
              order.driver.vehicleModel,
            ]
              .filter((v) => v != null && String(v).trim() !== "")
              .join(" ") || null),
          vehicleClass:
            order.driver.activeFleetVehicle?.vehicleClass ?? order.driver.serviceTier,
          plateNumber:
            order.driver.activeFleetVehicle?.plateNumber ?? order.driver.vehicleRegistration,
          fleetCompanyName: order.driver.fleetAssignment?.fleetPartner.name ?? null,
          driverPhoto: null,
          driverRating: Number(order.driver.rating),
          driverPhone: order.driver.user.phone ?? null,
          latitude:
            order.driver.latitude === null
              ? null
              : Number(order.driver.latitude),
          longitude:
            order.driver.longitude === null
              ? null
              : Number(order.driver.longitude),
          rating: Number(order.driver.rating),
        }
      : null;
    return { order: { ...order, driver } };
  });

  const updateOrderStatus = async (request: FastifyRequest) => {
    const { orderId } = z.object({ orderId: orderIdSchema }).strict().parse(request.params);
    const { status } = statusSchema.parse(request.body);
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, status: true, type: true, serviceTier: true, customerId: true,
        paymentMethod: true, driverTipAmd: true, deliveryDetails: true,
        pickupProofKey: true, dropoffProofKey: true,
        driverProfileId: true, merchantId: true, storeStatus: true,
        fareAmd: true, waitingChargeAmd: true, deliveryFeeAmd: true,
        coinRedemptionAmd: true,
        welcomeDiscountAmd: true,
        serviceFeeAmd: true, deferredCancellationFeeAmd: true,
        pickupArrivedAt: true, pickupDepartedAt: true,
        dropoffArrivedAt: true, settledAt: true, completedAt: true,
        pickupLatitude: true, pickupLongitude: true,
        items: {
          select: {
            unitPriceAmd: true,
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
        driver: {
          select: {
            userId: true,
            latitude: true,
            longitude: true,
            locationAccuracyM: true,
            locationRecordedAt: true,
          },
        },
        merchant: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");

    const isDriver = order.driver?.userId === request.user.sub;
    const isMerchant = order.merchant?.userId === request.user.sub;
    const isAdmin = request.user.roles.includes(Role.ADMIN);
    const hasDriverRole = request.user.roles.some((role) =>
      role === Role.RIDE_DRIVER ||
      role === Role.MOPED_COURIER ||
      role === Role.CARGO_DRIVER,
    );
    const isDriverCandidate =
      status === OrderStatus.ACCEPTED &&
      order.status === OrderStatus.REQUESTED &&
      hasDriverRole &&
      (!order.merchantId ||
        order.storeStatus === "READY_FOR_PICKUP");
    if (!isDriver && !isMerchant && !isAdmin && !isDriverCandidate) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (!transitions[order.status].includes(status)) {
      throw new ApiError(409, "INVALID_ORDER_TRANSITION", "This order status transition is not allowed.");
    }
    if (status === OrderStatus.ARRIVED_AT_PICKUP && isDriver) {
      const trustedArrival = isTrustedArrivalLocation({
        driver:
          order.driver?.latitude !== null &&
          order.driver?.latitude !== undefined &&
          order.driver.longitude !== null &&
          order.driver.longitude !== undefined
            ? {
                latitude: Number(order.driver.latitude),
                longitude: Number(order.driver.longitude),
              }
            : null,
        target: {
          latitude: Number(order.pickupLatitude),
          longitude: Number(order.pickupLongitude),
        },
        accuracyM: order.driver?.locationAccuracyM ?? null,
        recordedAt: order.driver?.locationRecordedAt ?? null,
        now: new Date(),
      });
      if (!trustedArrival) {
        throw new ApiError(
          409,
          "PICKUP_GEOFENCE_REQUIRED",
          "A fresh, accurate GPS fix within 50 meters of pickup is required to arrive.",
        );
      }
    }

    if (
      isDriver &&
      status === OrderStatus.CANCELLED &&
      shouldRedispatchDriverCancellation(order.status) &&
      order.driverProfileId
    ) {
      const redispatchDriverId = order.driverProfileId;
      const redispatchAt = new Date();
      const unassigned = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "Order" WHERE "id" = ${order.id} FOR UPDATE
        `;
        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            status: order.status,
            driverProfileId: redispatchDriverId,
          },
          data: {
            status: OrderStatus.REQUESTED,
            driverProfileId: null,
            isQueued: false,
            pickupArrivedAt: null,
            chainRoutes: Prisma.DbNull,
            rejectedDriverIds: { push: redispatchDriverId },
          },
        });
        if (result.count !== 1) {
          throw new ApiError(
            409,
            "ORDER_CHANGED",
            "Order was updated by another request.",
          );
        }
        await tx.order.updateMany({
          where: {
            driverProfileId: redispatchDriverId,
            isQueued: true,
            status: OrderStatus.ACCEPTED,
          },
          data: { isQueued: false },
        });
        return result.count;
      });

      if (unassigned !== 1) {
        throw new ApiError(
          409,
          "ORDER_CHANGED",
          "Order was updated by another request.",
        );
      }

      await redis.set(
        dispatchSearchStartedAtKey(order.id),
        String(redispatchAt.getTime()),
        "EX",
        10 * 60,
      );
      await releaseDispatchOfferTarget(order.id, redispatchDriverId);
      if (order.driver?.userId) {
        await redis.del(`tracking:assignment:${order.driver.userId}:${order.id}`);
      }
      await publishOrderStatus(
        order.id,
        OrderStatus.REQUESTED,
        redispatchAt,
        order.storeStatus ?? undefined,
      );
      await publishDriverOrderCreated(order.id);
      wakeOrderRequestScans();
      return { status: OrderStatus.REQUESTED };
    }

    if (status === OrderStatus.ACCEPTED) {
      if (!request.user.roles.some((role) =>
        role === Role.RIDE_DRIVER ||
        role === Role.MOPED_COURIER ||
        role === Role.CARGO_DRIVER,
      )) throw new ApiError(403, "FORBIDDEN", "Driver access is required.");
      const driver = await prisma.driverProfile.findUnique({
        where: { userId: request.user.sub },
        select: {
          id: true,
          isOnline: true,
          isVerified: true,
          vehicleType: true,
          serviceTier: true,
        },
      });
      if (!driver?.isOnline) throw new ApiError(409, "DRIVER_OFFLINE", "Go online before accepting an order.");
      if (!driver.isVerified) {
        throw new ApiError(403, "DRIVER_NOT_VERIFIED", "Driver verification is required before accepting orders.");
      }
      if (!driver.vehicleType) {
        throw new ApiError(409, "VEHICLE_REQUIRED", "Set your vehicle before accepting orders.");
      }
      if (!canDriverServeOrder(
        {
          roles: request.user.roles,
          vehicleType: driver.vehicleType,
          serviceTier: driver.serviceTier,
        },
        { type: order.type, serviceTier: order.serviceTier, items: order.items },
      )) {
        throw new ApiError(403, "VEHICLE_NOT_ELIGIBLE", "This driver is not registered for this service category.");
      }
      const assigned = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "DriverProfile" WHERE "id" = ${driver.id} FOR UPDATE`;
        const activeJob = await tx.order.findFirst({
          where: {
            driverProfileId: driver.id,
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
        const queuedJob = await tx.order.findFirst({
          where: {
            driverProfileId: driver.id,
            isQueued: true,
            status: {
              notIn: [
                OrderStatus.COMPLETED,
                OrderStatus.DELIVERED,
                OrderStatus.CANCELLED,
              ],
            },
          },
          select: { id: true },
        });
        if (activeJob || queuedJob) {
          throw new ApiError(
            409,
            "DRIVER_USE_DISPATCH_QUEUE",
            "Accept requests through the live driver dispatch feed.",
          );
        }
        return tx.order.updateMany({
          where: {
            id: order.id,
            status: OrderStatus.REQUESTED,
            isOnHold: false,
            driverProfileId: null,
          },
          data: { status, driverProfileId: driver.id },
        });
      });
      if (assigned.count !== 1) throw new ApiError(409, "ORDER_ALREADY_ASSIGNED", "This order has already been assigned.");
      await redis.set(
        `tracking:assignment:${request.user.sub}:${order.id}`,
        driver.id,
        "EX",
        24 * 60 * 60,
      );
      await publishOrderStatus(
        order.id,
        status,
        undefined,
        order.storeStatus ?? undefined,
      );
      wakeDriverRecoveryScan();
      return { status };
    }

    if (
      isMerchant &&
      status !== OrderStatus.PREPARING &&
      status !== OrderStatus.READY_FOR_PICKUP &&
      status !== OrderStatus.CANCELLED
    ) {
      throw new ApiError(403, "FORBIDDEN", "Merchants cannot set this order status.");
    }
    // Mandatory proof-of-delivery: merchant courier deliveries and cargo
    // trips require pickup + drop-off photos before DELIVERED/COMPLETED.
    if (
      isDriver &&
      (status === OrderStatus.DELIVERED || status === OrderStatus.COMPLETED)
    ) {
      const details =
        typeof order.deliveryDetails === "object" &&
        order.deliveryDetails !== null &&
        !Array.isArray(order.deliveryDetails)
          ? (order.deliveryDetails as Record<string, unknown>)
          : {};
      const podRequired =
        details.requiresPod === true ||
        details.source === "merchant_quick_dispatch" ||
        order.type === OrderType.CARGO ||
        details.packageSize === "CARGO";
      if (podRequired) {
        if (!order.pickupProofKey || !order.dropoffProofKey) {
          throw new ApiError(
            409,
            "POD_REQUIRED",
            "Capture pickup and drop-off photos (POST /driver/orders/:id/pod) before marking this delivery complete.",
          );
        }
      }
    }
    const updatedAt = new Date();
    await prisma.$transaction(async (tx) => {
      if (order.driverProfileId) {
        await tx.$queryRaw`SELECT "id" FROM "DriverProfile" WHERE "id" = ${order.driverProfileId} FOR UPDATE`;
      }
      const updated = await tx.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          ...(isDriver && order.driverProfileId
            ? { driverProfileId: order.driverProfileId }
            : {}),
        },
        data: {
          status,
          ...(status === OrderStatus.ARRIVED_AT_PICKUP && !order.pickupArrivedAt
            ? { pickupArrivedAt: updatedAt }
            : {}),
          ...(status === OrderStatus.IN_TRANSIT && !order.pickupDepartedAt
            ? { pickupDepartedAt: updatedAt }
            : {}),
          ...(status === OrderStatus.COMPLETED ||
          status === OrderStatus.DELIVERED
            ? { completedAt: updatedAt }
            : {}),
        },
      });
      if (!updated.count) {
        throw new ApiError(
          409,
          "ORDER_CHANGED",
          "Order was updated by another request.",
        );
      }
      if (status === OrderStatus.COMPLETED || status === OrderStatus.DELIVERED) {
        try {
          await applyOrderCompletionRewards(tx, {
            id: order.id,
            customerId: order.customerId,
            fareAmd: order.fareAmd,
            pickupArrivedAt: order.pickupArrivedAt,
            pickupDepartedAt: order.pickupDepartedAt,
            completedAt: order.completedAt ?? updatedAt,
          });
        } catch {
          // Reward failures must never block order completion.
        }
      }
      if (isDriver && status === OrderStatus.CANCELLED && order.driverProfileId) {
        const driver = await tx.driverProfile.findUniqueOrThrow({
          where: { id: order.driverProfileId },
          select: {
            acceptedTripDropsToday: true,
            acceptedTripDropsDay: true,
            activityScore: true,
          },
        });
        const today = yerevanCalendarDate(updatedAt);
        const sameDay =
          driver.acceptedTripDropsDay?.getTime() === today.getTime();
        const dropsToday = sameDay
          ? driver.acceptedTripDropsToday + 1
          : 1;
        const updateDriver = await tx.driverProfile.update({
          where: { id: order.driverProfileId },
          data: {
            acceptedTripDropsDay: today,
            acceptedTripDropsToday: dropsToday,
            activityScore: Math.max(0, driver.activityScore - 10),
            ...(dropsToday > 3
              ? {
                  isOnline: false,
                  dispatchBlockedUntil: new Date(
                    updatedAt.getTime() + 24 * 60 * 60 * 1000,
                  ),
                }
              : {}),
          },
          select: { isOnline: true },
        });
        if (!updateDriver.isOnline) {
          await redis.zrem("drivers:locations", order.driverProfileId);
        }
      }
      if (
        (status === OrderStatus.DELIVERED ||
          status === OrderStatus.COMPLETED) &&
        !order.settledAt
      ) {
        await settleCompletedOrder(tx, order, updatedAt);
      }
      if (
        status === OrderStatus.DELIVERED ||
        status === OrderStatus.COMPLETED
      ) {
        await tx.user.update({
          where: { id: order.customerId },
          data: { consecutiveCancellations: 0 },
        });
      }
      if (order.driverProfileId) {
        if (
          (status === OrderStatus.DELIVERED ||
            status === OrderStatus.COMPLETED) &&
          !order.completedAt
        ) {
          await tx.driverProfile.update({
            where: { id: order.driverProfileId },
            data: { completedTrips: { increment: 1 } },
          });
        }
        if (
          status === OrderStatus.DELIVERED ||
          status === OrderStatus.COMPLETED ||
          status === OrderStatus.CANCELLED
        ) {
          await tx.order.updateMany({
            where: {
              driverProfileId: order.driverProfileId,
              isQueued: true,
              status: OrderStatus.ACCEPTED,
            },
            data: { isQueued: false },
          });
        }
      }
    });

    if (status === OrderStatus.DELIVERED || status === OrderStatus.COMPLETED) {
      if (order.driver?.userId) {
        await redis.del(`tracking:assignment:${order.driver.userId}:${order.id}`);
      }
      await flushTrackingTrail(order.id);
    }
    if (status === OrderStatus.CANCELLED && order.driver?.userId) {
      await redis.del(`tracking:assignment:${order.driver.userId}:${order.id}`);
    }
    await publishOrderStatus(order.id, status, undefined, order.storeStatus ?? undefined);
    if (
      status === OrderStatus.DRIVER_EN_ROUTE ||
      status === OrderStatus.ARRIVED_AT_PICKUP ||
      status === OrderStatus.PICKED_UP ||
      status === OrderStatus.IN_TRANSIT
    ) {
      wakeDriverRecoveryScan();
    }
    void dispatchMerchantWebhook(order.id);
    return { status };
  };
  app.patch("/:orderId/status", updateOrderStatus);
  app.put("/:orderId/status", updateOrderStatus);
}
