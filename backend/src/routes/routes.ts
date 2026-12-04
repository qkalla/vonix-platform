import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { env } from "../config.js";
import { calculateFare } from "../fare.js";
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

export type TrafficLevel = "low" | "moderate" | "heavy";
export type TrafficSegment = {
  coords: [number, number][];
  congestion: TrafficLevel;
};

/**
 * Sample up to `maxSamples` points along the route geometry and classify each
 * by the Redis-cached per-cell zone conditions, then merge consecutive samples
 * with the same level into drawable segments. Returns [] on any failure —
 * traffic overlay is decorative and must never break quoting.
 */
async function buildTrafficSegments(
  coordinates: unknown[],
  maxSamples = 16,
): Promise<TrafficSegment[]> {
  const points = coordinates.filter(
    (p): p is [number, number] =>
      Array.isArray(p) &&
      p.length === 2 &&
      typeof p[0] === "number" &&
      typeof p[1] === "number",
  );
  if (points.length < 2) return [];
  const step = Math.max(1, Math.floor(points.length / maxSamples));
  const sampleIndexes = Array.from(
    { length: Math.min(maxSamples, points.length) },
    (_, i) => Math.min(points.length - 1, i * step),
  );
  const levels = await Promise.all(
    sampleIndexes.map(async (index) => {
      const [lng, lat] = points[index]!;
      const conditions = await getZoneConditions(lat, lng).catch(() => null);
      const traffic = conditions?.traffic;
      return traffic === "heavy" || traffic === "moderate" ? traffic : "low";
    }),
  );
  const segments: TrafficSegment[] = [];
  for (let i = 0; i < sampleIndexes.length; i += 1) {
    const start = sampleIndexes[i]!;
    const end =
      i + 1 < sampleIndexes.length ? sampleIndexes[i + 1]! : points.length - 1;
    const slice = points.slice(start, end + 1) as [number, number][];
    if (!slice.length) continue;
    const congestion = levels[i]!;
    const last = segments[segments.length - 1];
    if (last && last.congestion === congestion) {
      last.coords.push(...slice.slice(1));
    } else {
      segments.push({ coords: [...slice], congestion });
    }
  }
  return segments;
}

type OSRMRouteResponse = {
  code?: unknown;
  routes?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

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
    const coordinates = [
      input.origin,
      ...(input.stops ?? []),
      input.destination,
    ].map(({ lat, lng }) => `${lng},${lat}`).join(";");
    const url = new URL(
      `/route/v1/driving/${coordinates}`,
      `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
    );
    url.searchParams.set("overview", "full");
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("steps", "false");

    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(8_000),
        headers: { Accept: "application/json" },
      });
    } catch (cause) {
      const timedOut =
        cause instanceof Error && cause.name === "TimeoutError";
      request.log.warn(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "OSRM route request failed.",
      );
      throw new ApiError(
        timedOut ? 504 : 503,
        timedOut ? "ROUTE_PROVIDER_TIMEOUT" : "ROUTE_PROVIDER_UNAVAILABLE",
        timedOut
          ? "The route provider did not respond in time."
          : "The route provider is temporarily unavailable.",
      );
    }

    if (!response.ok) {
      request.log.warn(
        { statusCode: response.status },
        "OSRM route request returned an error status.",
      );
      throw new ApiError(
        502,
        "ROUTE_PROVIDER_ERROR",
        "The route provider could not calculate this trip.",
      );
    }

    let body: OSRMRouteResponse;
    try {
      body = (await response.json()) as OSRMRouteResponse;
    } catch (cause) {
      request.log.warn(
        { errorName: cause instanceof Error ? cause.name : "UnknownError" },
        "OSRM returned invalid JSON.",
      );
      throw new ApiError(
        502,
        "INVALID_ROUTE_PROVIDER_RESPONSE",
        "The route provider returned an invalid response.",
      );
    }

    const candidate = Array.isArray(body.routes) ? body.routes[0] : null;
    if (body.code !== "Ok" || !isRecord(candidate)) {
      request.log.warn(
        { osrmCode: typeof body.code === "string" ? body.code : "UNKNOWN" },
        "OSRM could not produce a route for the requested waypoints.",
      );
      throw new ApiError(
        422,
        "ROUTE_NOT_FOUND",
        "No drivable route was found between these locations. Try selecting a different pickup or drop-off point.",
      );
    }
    if (
      !isRecord(candidate.geometry) ||
      !Array.isArray(candidate.geometry.coordinates) ||
      candidate.geometry.coordinates.length < 2 ||
      typeof candidate.distance !== "number" ||
      !Number.isFinite(candidate.distance) ||
      candidate.distance <= 0 ||
      typeof candidate.duration !== "number" ||
      !Number.isFinite(candidate.duration) ||
      candidate.duration <= 0
    ) {
      request.log.warn(
        { osrmCode: body.code },
        "OSRM returned a route with unusable geometry or metrics.",
      );
      throw new ApiError(
        422,
        "INVALID_ROUTE",
        "The route provider returned an unusable route for these locations. Try selecting a different pickup or drop-off point.",
      );
    }

    const routeCoordinates = candidate.geometry.coordinates;
    const coordinatesAreValid = routeCoordinates.every(
      (point: unknown) =>
        Array.isArray(point) &&
        point.length === 2 &&
        typeof point[0] === "number" &&
        Number.isFinite(point[0]) &&
        point[0] >= -180 &&
        point[0] <= 180 &&
        typeof point[1] === "number" &&
        Number.isFinite(point[1]) &&
        point[1] >= -90 &&
        point[1] <= 90,
    );
    if (!coordinatesAreValid) {
      throw new ApiError(
        502,
        "INVALID_ROUTE_GEOMETRY",
        "The route provider returned invalid route geometry.",
      );
    }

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
    // Traffic overlay samples run concurrently with pricing lookups — they
    // only need the OSRM geometry, not the fare.
    const trafficSegmentsPromise = buildTrafficSegments(routeCoordinates).catch(
      () => [] as TrafficSegment[],
    );
    // Demand surge, origin zone conditions and surge pricing are independent —
    // run them concurrently instead of stacking three network/DB round trips.
    const [demandSurge, zoneConditions, zonePricing] = await Promise.all([
      fareService === "taxi"
        ? getRideDemandSurge().catch((cause: unknown) => {
            request.log.warn(
              { errorName: cause instanceof Error ? cause.name : "UnknownError" },
              "Demand surge lookup failed; falling back to standard pricing.",
            );
            return undefined;
          })
        : Promise.resolve(undefined),
      getZoneConditions(input.origin.lat, input.origin.lng).catch(() => null),
      fareService === "taxi"
        ? calculateSurgePricing({
            origin: input.origin,
            baseFeeAmd: 100,
          }).catch(() => null)
        : Promise.resolve(null),
    ]);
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
    const rideSurge = zonePricing
      ? { multiplier: zonePricing.totalMultiplier, rushOffsetAmd: 0 }
      : demandSurge;
    const fare = calculateFare({
      service: fareService,
      ...(fareService === "taxi"
        ? { rideClass: input.rideClass ?? "start" }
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
      fareAmd: fare.fareAmd - welcomeDiscountAmd,
      welcomeDiscountAmd,
      pricingReceipt,
      routeCoordinates,
      trafficSegments: await trafficSegmentsPromise,
    };
    await redis.set(
      `route:quote:${quote.id}`,
      JSON.stringify(quote),
      "EX",
      15 * 60,
    );
    return quote;
  });
}
