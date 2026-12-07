import { OrderType, PaymentMethod, Prisma, Role, ServiceTier } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { prisma } from "../db.js";
import { publishDriverOrderCreated, redis } from "../redis.js";
import { rideRequestSchema } from "../schemas.js";
import { flushTrackingTrail } from "../websocket/tracking.js";
import { serviceTierForOrder } from "../dispatchService.js";
import { requireIdempotencyKey } from "../idempotency.js";
import { orderIdSchema } from "../entityIds.js";
import type { PricingReceipt } from "../pricing.js";
import {
  cancelOrderWithDeferredFee,
  createOrderWithPendingCancellationFees,
} from "../deferredCancellationFees.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { redeemPromoForOrder, releasePromoRedemption } from "../promoPricing.js";
import { routeQuoteKey, routeQuoteLockKey } from "./routeQuoteKeys.js";

type StoredQuote = {
  id: string;
  customerId?: string | null;
  service: "taxi" | "moped" | "cargo";
  rideClass?:
    | "start"
    | "comfort"
    | "comfort_plus"
    | "electro"
    | "multi_place"
    | "business";
  origin: { lat: number; lng: number };
  stops?: { lat: number; lng: number }[];
  destination: { lat: number; lng: number };
  scheduledPickupAt?: string;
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
  fareAmd: number;
  welcomeDiscountAmd?: number;
  promoDiscountAmd?: number;
  promoCodeId?: string | null;
  promoCode?: string | null;
  platformCommissionAmd: number;
  driverEarningsAmd: number;
  surgeMultiplier: number;
  pricingReceipt: PricingReceipt;
};

const requestParams = z.object({ requestId: orderIdSchema }).strict();
function samePoint(
  left: { lat: number; lng: number },
  right: { lat: number; lng: number },
): boolean {
  return left.lat === right.lat && left.lng === right.lng;
}

function sameStops(
  quoteStops: StoredQuote["stops"],
  inputStops: { location: { lat: number; lng: number } }[] | undefined,
): boolean {
  const expected = quoteStops ?? [];
  const received = inputStops ?? [];
  return expected.length === received.length &&
    expected.every((point, index) => {
      const input = received[index]?.location;
      return Boolean(input && samePoint(point, input));
    });
}

function sameDeliveryCapacity(
  expected: StoredQuote["deliveryCapacity"],
  received: unknown,
): boolean {
  const details =
    typeof received === "object" && received !== null && !Array.isArray(received)
      ? received as Record<string, unknown>
      : null;
  const dimensions =
    typeof details?.packageDimensionsCm === "object" &&
    details.packageDimensionsCm !== null &&
    !Array.isArray(details.packageDimensionsCm)
      ? details.packageDimensionsCm as Record<string, unknown>
      : null;
  const normalizedReceived = details?.service === "moped"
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
  return JSON.stringify(expected) === JSON.stringify(normalizedReceived);
}

function sameCargoDetails(
  expected: StoredQuote["cargoDetails"],
  expectedAddOnFareAmd: number | undefined,
  received: unknown,
): boolean {
  const details =
    typeof received === "object" && received !== null && !Array.isArray(received)
      ? received as Record<string, unknown>
      : null;
  if (details?.service !== "cargo") return expected === undefined;
  return (
    expected !== undefined &&
    expected.vehicleClass === details.vehicleClass &&
    expected.movers === details.movers &&
    expected.packingMaterials === details.packingMaterials &&
    expectedAddOnFareAmd === details.addOnFareAmd
  );
}

function orderTypeForService(service: StoredQuote["service"]): OrderType {
  if (service === "moped") return OrderType.EXPRESS_MOPED;
  if (service === "cargo") return OrderType.CARGO;
  return OrderType.RIDE;
}

export async function requestRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.post("/", async (request, reply) => {
    if (!request.user.roles.includes(Role.CLIENT)) {
      throw new ApiError(403, "CLIENT_ACCESS_REQUIRED", "A customer account is required.");
    }
    if (request.user.isGuest) {
      throw new ApiError(401, "AUTH_REQUIRED", "Create an account or sign in to place orders.");
    }
    const input = rideRequestSchema.parse(request.body);
    await requireIdempotencyKey(request, "ride-request-create");
    const priorOrder = await prisma.order.findUnique({
      where: { routeQuoteId: input.quoteId },
      select: { id: true, customerId: true, status: true },
    });
    if (priorOrder) {
      if (priorOrder.customerId !== request.user.sub) {
        throw new ApiError(409, "QUOTE_ALREADY_USED", "This fare quote was already used.");
      }
      if (priorOrder.status === "CANCELLED") {
        throw new ApiError(
          409,
          "QUOTE_ALREADY_USED",
          "This ride request was cancelled. Create a new fare quote to book again.",
        );
      }
      return reply.code(201).send({
        requestId: priorOrder.id,
        status: "matching",
      });
    }
    const rawQuote = await redis.get(routeQuoteKey(input.quoteId));
    if (!rawQuote) {
      throw new ApiError(
        409,
        "QUOTE_EXPIRED",
        "This fare quote expired. Recalculate the fare and try again.",
      );
    }

    let quote: StoredQuote;
    try {
      quote = JSON.parse(rawQuote) as StoredQuote;
    } catch {
      await redis.del(routeQuoteKey(input.quoteId));
      throw new ApiError(502, "INVALID_QUOTE", "The fare quote is invalid.");
    }

    if (
      quote.id !== input.quoteId ||
      (quote.customerId && quote.customerId !== request.user.sub) ||
      quote.service !== input.service ||
      !samePoint(quote.origin, input.origin) ||
      !samePoint(quote.destination, input.destination) ||
      !sameStops(quote.stops, input.stops) ||
      quote.scheduledPickupAt !== input.scheduledPickupAt ||
      (quote.service === "moped" &&
        !sameDeliveryCapacity(quote.deliveryCapacity, input.deliveryDetails)) ||
      (quote.service === "cargo" &&
        !sameCargoDetails(
          quote.cargoDetails,
          quote.cargoAddOnFareAmd,
          input.deliveryDetails,
        ))
    ) {
      throw new ApiError(
        409,
        "QUOTE_MISMATCH",
        "The fare quote does not match this ride. Recalculate the fare.",
      );
    }

    const lock = await redis.set(
      routeQuoteLockKey(input.quoteId),
      request.user.sub,
      "EX",
      30,
      "NX",
    );
    if (lock !== "OK") {
      throw new ApiError(
        409,
        "QUOTE_ALREADY_BOOKING",
        "This fare is already being submitted.",
      );
    }

    let created = false;
    try {
      const ACTIVE_ORDER_STATUSES = [
        "REQUESTED",
        "ACCEPTED",
        "DRIVER_EN_ROUTE",
        "ARRIVED_AT_PICKUP",
        "PREPARING",
        "READY_FOR_PICKUP",
        "READY_FOR_DELIVERY",
        "PICKED_UP",
        "IN_TRANSIT",
      ] as const;
      const activeOrderCount = await prisma.order.count({
        where: {
          customerId: request.user.sub,
          type: { in: [OrderType.RIDE, OrderType.EXPRESS_MOPED, OrderType.CARGO] },
          status: { in: [...ACTIVE_ORDER_STATUSES] },
        },
      });
      if (activeOrderCount >= 5) {
        throw new ApiError(
          409,
          "ACTIVE_ORDER_LIMIT",
          "You can have up to 5 active rides. Complete or cancel one before booking another.",
        );
      }

      const cooldownKey = `requests:cooldown:${request.user.sub}`;
      if (await redis.exists(cooldownKey)) {
        throw new ApiError(
          429,
          "BOOKING_RATE_LIMITED",
          "Too many cancelled ride requests. Please wait a few minutes before booking again.",
        );
      }

      // Consume the promo use before order creation; released on failure.
      let promoRedemptionId: string | null = null;
      if (quote.promoCodeId && (quote.promoDiscountAmd ?? 0) > 0) {
        const promo = await prisma.promoCode.findUnique({
          where: { id: quote.promoCodeId },
          select: { maxUses: true, maxUsesPerUser: true },
        });
        const redemption = await prisma.$transaction((tx) =>
          redeemPromoForOrder(tx, {
            promoId: quote.promoCodeId!,
            userId: request.user.sub,
            maxUses: promo?.maxUses ?? null,
            maxUsesPerUser: promo?.maxUsesPerUser ?? null,
            installId: getInstallIdFromRequest(request),
            discountAmd: quote.promoDiscountAmd!,
            subtotalAmd: quote.fareAmd + (quote.welcomeDiscountAmd ?? 0) + (quote.promoDiscountAmd ?? 0),
          }),
        );
        promoRedemptionId = redemption.redemptionId;
      }
      let order;
      try {
        order = await createOrderWithPendingCancellationFees(
        request.user.sub,
        {
          customerId: request.user.sub,
          type: orderTypeForService(quote.service),
          serviceTier:
            quote.service === "moped" &&
            (quote.dispatchCapacity === "car" || quote.dispatchCapacity === "cargo")
              ? quote.dispatchCapacity === "cargo"
                ? ServiceTier.CARGO
                : ServiceTier.START
              : serviceTierForOrder(
                  orderTypeForService(quote.service),
                  quote.rideClass === "comfort" ||
                    quote.rideClass === "comfort_plus" ||
                    quote.rideClass === "electro"
                    ? ServiceTier.COMFORT
                    : quote.rideClass === "multi_place" ||
                        quote.rideClass === "business"
                      ? ServiceTier.BUSINESS
                      : ServiceTier.START,
                ),
          pickupLabel: input.pickupLabel,
          pickupLatitude: input.origin.lat,
          pickupLongitude: input.origin.lng,
          dropoffLabel: input.dropoffLabel,
          dropoffLatitude: input.destination.lat,
          dropoffLongitude: input.destination.lng,
          fareAmd: quote.fareAmd,
          paymentMethod:
            input.paymentMethod === "card"
              ? PaymentMethod.CARD
              : input.paymentMethod === "business"
                ? PaymentMethod.WALLET
                : PaymentMethod.CASH,
          welcomeDiscountAmd: quote.welcomeDiscountAmd ?? 0,
          promoDiscountAmd: quote.promoDiscountAmd ?? 0,
          promoCodeId: quote.promoCodeId ?? null,
          pricingReceipt: quote.pricingReceipt as Prisma.InputJsonValue,
          routeQuoteId: quote.id,
          ...(input.stops?.length
            ? { routeStops: input.stops }
            : {}),
          ...(input.rideOptions
            ? { rideOptions: input.rideOptions }
            : {}),
          ...(input.scheduledPickupAt
            ? { scheduledPickupAt: new Date(input.scheduledPickupAt) }
            : {}),
          ...(input.deliveryDetails
            ? { deliveryDetails: input.deliveryDetails }
            : {}),
        },
        {
          id: true,
          status: true,
          fareAmd: true,
          welcomeDiscountAmd: true,
          promoDiscountAmd: true,
        },
        { installId: getInstallIdFromRequest(request) },
        );
      } catch (cause) {
        if (promoRedemptionId) {
          await releasePromoRedemption(promoRedemptionId).catch(() => undefined);
        }
        throw cause;
      }
      if (promoRedemptionId) {
        await prisma.promoRedemption
          .update({ where: { id: promoRedemptionId }, data: { orderId: order.id } })
          .catch(() => undefined);
      }
      created = true;
      await redis.del(routeQuoteKey(input.quoteId));
      try {
        await publishDriverOrderCreated(order.id);
      } catch (error) {
        app.log.error(
          { orderId: order.id, errorName: error instanceof Error ? error.name : "UnknownError" },
          "Could not publish the driver-dispatch wake-up; connected drivers will recover via polling.",
        );
      }
        return reply.code(201).send({
        requestId: order.id,
        status: order.status === "REQUESTED" ? "matching" : "failed",
        fareAmd: order.fareAmd,
        welcomeDiscountAmd: order.welcomeDiscountAmd,
        promoDiscountAmd: order.promoDiscountAmd,
      });
    } finally {
      await redis.del(routeQuoteLockKey(input.quoteId));
      if (!created) {
        const quoteStillExists = await redis.exists(routeQuoteKey(input.quoteId));
        if (!quoteStillExists) {
          throw new ApiError(
            409,
            "QUOTE_EXPIRED",
            "This fare quote expired. Recalculate the fare and try again.",
          );
        }
      }
    }
  });

  app.delete("/:requestId", async (request) => {
    const { requestId } = requestParams.parse(request.params);
    const order = await prisma.order.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        customerId: true,
        status: true,
        pickupArrivedAt: true,
        createdAt: true,
        fareAmd: true,
        driverProfileId: true,
        driver: { select: { userId: true } },
      },
    });
    if (!order) throw new ApiError(404, "REQUEST_NOT_FOUND", "Ride request not found.");
    if (order.customerId !== request.user.sub) {
      throw new ApiError(404, "REQUEST_NOT_FOUND", "Ride request not found.");
    }
    if (order.status === "CANCELLED") return { status: "cancelled" };
    if (
      ![
        "REQUESTED",
        "ACCEPTED",
        "DRIVER_EN_ROUTE",
        "ARRIVED_AT_PICKUP",
        "PREPARING",
        "READY_FOR_PICKUP",
        "READY_FOR_DELIVERY",
      ].includes(order.status)
    ) {
      throw new ApiError(
        409,
        "REQUEST_NOT_CANCELLABLE",
        "This ride request can no longer be cancelled.",
      );
    }
    const cancellation = await cancelOrderWithDeferredFee({
      orderId: order.id,
      customerAccountId: request.user.sub,
      expectedStatus: order.status,
      customerCancellationDebtAmd:
        Date.now() - order.createdAt.getTime() >= 60_000 &&
        ["DRIVER_EN_ROUTE", "ARRIVED_AT_PICKUP"].includes(order.status)
          ? order.fareAmd
          : 0,
      changedErrorCode: "REQUEST_CHANGED",
      changedErrorMessage: "Ride request changed before it could be cancelled.",
    });
    if (cancellation.alreadyCancelled) {
      return { status: "cancelled", deferredCancellationFeeAmd: 0 };
    }
    if (order.driver?.userId) {
      await redis.del(`tracking:assignment:${order.driver.userId}:${order.id}`);
    }
    await flushTrackingTrail(order.id);
    const cancelCountKey = `requests:cancelled:${request.user.sub}`;
    const cancelCount = await redis.incr(cancelCountKey);
    if (cancelCount === 1) await redis.expire(cancelCountKey, 60 * 60);
    if (cancelCount >= 15) {
      await redis.set(
        `requests:cooldown:${request.user.sub}`,
        "1",
        "EX",
        7 * 60,
      );
    }
    return {
      status: "cancelled",
      deferredCancellationFeeAmd: cancellation.feeAmd,
      cancellationDebtAmd: cancellation.cancellationDebtAmd,
    };
  });
}
