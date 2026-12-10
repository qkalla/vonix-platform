import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { calculateFare, cargoAddOnFareAmd } from "../fare.js";
import { calculatePricingReceipt } from "../pricing.js";
import { ApiError } from "../errors.js";
import { redis } from "../redis.js";
import { routeQuoteSchema } from "../schemas.js";
import { OrderType, Role } from "@prisma/client";
import { dispatchCapacityForOrder } from "../dispatchService.js";
import {
  calculateSurgePricing,
  getRideDemandSurge,
} from "../surgePricingService.js";
import { getZoneConditions } from "../geoConditions.js";
import { prisma } from "../db.js";
import { applyWelcomeDiscount } from "../pricing.js";
import { welcomeDiscountForCustomer } from "../welcomePromotion.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { resolvePromoDiscount } from "../promoPricing.js";
import { calculateVehicleRoute } from "../geo/routing.js";
import { assertPointsInActiveServiceRegions } from "../geo/serviceAreas.js";
export const ROUTE_QUOTE_TTL_SECONDS = 10 * 60;

export async function routeRoutes(app: FastifyInstance): Promise<void> {
  app.post("/push-token", async (request) => {
    await app.authenticate(request);
    const body = z
      .object({
        token: z.string().min(10).max(200),
        language: z.enum(["en", "hy", "ru", "fr"]).optional(),
      })
      .parse(request.body);
    await prisma.user.update({
      where: { id: request.user.sub },
      data: {
        expoPushToken: body.token,
        ...(body.language ? { preferredLanguage: body.language } : {}),
      },
    });
    return { ok: true };
  });

  app.delete("/push-token", async (request) => {
    await app.authenticate(request);
    await prisma.user.update({
      where: { id: request.user.sub },
      data: { expoPushToken: null },
    });
    return { ok: true };
  });

  app.post("/quote", async (request) => {
    if (request.headers.authorization?.startsWith("Bearer ")) {
      await app.authenticate(request);
    }
    const input = routeQuoteSchema.parse(request.body);
    const routePoints = [
      input.origin,
      ...(input.stops ?? []),
      input.destination,
    ];
    assertPointsInActiveServiceRegions(routePoints);
    const routeVehicle =
      input.service === "cargo"
        ? ("cargo" as const)
        : input.service === "moped"
          ? ("moped" as const)
          : ("car" as const);
    const routed = await calculateVehicleRoute(routePoints, routeVehicle);
    if (!routed) {
      throw new ApiError(
        422,
        "ROUTE_NOT_FOUND",
        "No route was found between these locations. Try selecting a different pickup or drop-off point.",
      );
    }
    const candidate = {
      distance: routed.distanceMeters,
      duration: routed.durationSeconds,
    };
    const routeCoordinates = routed.coordinates;

    const scheduledPickup = input.scheduledPickupAt
      ? new Date(input.scheduledPickupAt)
      : new Date();
    const dispatchCapacity =
      input.service === "moped"
        ? dispatchCapacityForOrder({
            type: OrderType.EXPRESS_MOPED,
            deliveryDetails: input.deliveryCapacity,
          })
        : input.service === "cargo"
          ? "cargo"
          : "standard";
    const fareService =
      dispatchCapacity === "cargo"
        ? "cargo"
        : dispatchCapacity === "car"
          ? "taxi"
          : input.service;
    const demandSurge =
      fareService === "taxi"
        ? await getRideDemandSurge().catch((cause: unknown) => {
            request.log.warn(
              { errorName: cause instanceof Error ? cause.name : "UnknownError" },
              "Demand surge lookup failed; falling back to standard pricing.",
            );
            return undefined;
          })
        : undefined;
    // Hyper-local conditions for the pickup H3 cell: real TomTom speed ratio
    // stretches the billed duration so drivers are compensated for actual
    // congestion time; zone pricing applies the bounded 1.00–1.50x multiplier.
    const zoneConditions = await getZoneConditions(
      input.origin.lat,
      input.origin.lng,
    ).catch(() => null);
    const speedRatio = zoneConditions?.speedRatio ?? null;
    const trafficDurationFactor =
      speedRatio !== null && speedRatio < 1
        ? Math.min(2, 1 / Math.max(speedRatio, 0.5))
        : zoneConditions?.traffic === "heavy"
          ? 1.35
          : zoneConditions?.traffic === "moderate"
            ? 1.15
            : 1;
    const adjustedDurationSeconds = Math.round(
      candidate.duration * trafficDurationFactor,
    );
    const zonePricing =
      fareService === "taxi"
        ? await calculateSurgePricing({
            origin: input.origin,
            baseFeeAmd: 100,
          }).catch(() => null)
        : null;
    const rideSurge = zonePricing
      ? { multiplier: zonePricing.totalMultiplier, rushOffsetAmd: 0 }
      : demandSurge;
    const cargoAddOns =
      fareService === "cargo" ? input.cargoDetails : undefined;
    const addOnFareAmd = cargoAddOns
      ? cargoAddOnFareAmd(cargoAddOns)
      : 0;
    const fare = calculateFare({
      service: fareService,
      ...(fareService === "taxi"
        ? { rideClass: input.rideClass ?? "start" }
        : {}),
      ...(cargoAddOns
        ? {
            cargoVehicleClass: cargoAddOns.vehicleClass,
            cargoAddOnFareAmd: addOnFareAmd,
          }
        : {}),
      distanceMeters: candidate.distance,
      durationSeconds: adjustedDurationSeconds,
      at: scheduledPickup,
      ...(rideSurge ? { demandSurge: rideSurge } : {}),
    });
    const welcomeDiscountAmd =
      request.user?.roles.includes(Role.CLIENT)
        ? await prisma.$transaction((transaction) =>
            welcomeDiscountForCustomer(
              transaction,
              request.user.sub,
              fare.fareAmd,
              getInstallIdFromRequest(request),
            ),
          )
        : 0;
    const promoResolution =
      input.promoCode && request.user?.roles.includes(Role.CLIENT)
        ? await resolvePromoDiscount(prisma, {
            code: input.promoCode,
            userId: request.user.sub,
            subtotalAmd: fare.fareAmd,
            service:
              fareService === "cargo"
                ? "cargo"
                : fareService === "taxi"
                  ? "ride"
                  : "moped",
          })
        : null;
    const promoDiscountAmd = Math.min(
      promoResolution?.discountAmd ?? 0,
      Math.max(0, fare.fareAmd - welcomeDiscountAmd),
    );
    const pricingReceipt = applyWelcomeDiscount(
      calculatePricingReceipt({
        service: fareService === "taxi"
          ? "ride"
          : fareService === "cargo"
            ? "cargo"
            : "moped",
        baseFareAmd: fare.fareAmd,
      }),
      welcomeDiscountAmd,
    );
    const etaMinutes = Math.max(1, Math.ceil(adjustedDurationSeconds / 60));

    const quote = {
      id: randomUUID(),
      service: input.service,
      dispatchCapacity,
      ...(input.deliveryCapacity
        ? { deliveryCapacity: input.deliveryCapacity }
        : {}),
      ...(cargoAddOns ? { cargoDetails: cargoAddOns } : {}),
      ...(cargoAddOns ? { cargoAddOnFareAmd: addOnFareAmd } : {}),
      ...(input.rideClass ? { rideClass: input.rideClass } : {}),
      origin: input.origin,
      stops: input.stops ?? [],
      destination: input.destination,
      ...(input.scheduledPickupAt
        ? { scheduledPickupAt: input.scheduledPickupAt }
        : {}),
      distanceMeters: candidate.distance,
      durationSeconds: candidate.duration,
      etaMinutes,
      estimatedFare: true,
      ...fare,
      fareAmd: fare.fareAmd - welcomeDiscountAmd - promoDiscountAmd,
      welcomeDiscountAmd,
      promoDiscountAmd,
      promoCodeId: promoResolution?.promo.id ?? null,
      promoCode: promoResolution ? input.promoCode!.trim().toUpperCase() : null,
      pricingReceipt,
      routeCoordinates,
      expiresAt: new Date(Date.now() + ROUTE_QUOTE_TTL_SECONDS * 1_000).toISOString(),
    };
    await redis.set(
      `route:quote:${quote.id}`,
      JSON.stringify({
        ...quote,
        customerId: request.user?.sub ?? null,
      }),
      "EX",
      ROUTE_QUOTE_TTL_SECONDS,
    );
    return quote;
  });
}
