import { OrderStatus } from "@prisma/client";
import { prisma } from "./db.js";
import {
  getZoneConditions,
  TRAFFIC_MULTIPLIERS,
  WEATHER_MULTIPLIERS,
} from "./geoConditions.js";
import { searchNearbyDrivers } from "./redis.js";
import { MAX_SURGE_MULTIPLIER } from "./pricing.js";
import type { DispatchCoordinate } from "./dispatchService.js";

const yerevanZones = [
  { name: "Kentron", latitude: 40.1792, longitude: 44.5151, radiusMeters: 3_000 },
  { name: "Abovyan", latitude: 40.1845, longitude: 44.522, radiusMeters: 1_800 },
  { name: "Tumanyan", latitude: 40.181, longitude: 44.5105, radiusMeters: 1_500 },
] as const;

const FAIR_MAX_MULTIPLIER = 1.5;
const ADMIN_MAX_MULTIPLIER = 2.5;
const MAX_CONDITION_FACTOR = 1.25;

function distanceMeters(first: DispatchCoordinate, second: DispatchCoordinate): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latDelta = radians(second.lat - first.lat);
  const lngDelta = radians(second.lng - first.lng);
  const a =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(lngDelta / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export async function getRideDemandSurge(): Promise<{
  multiplier: number;
  rushOffsetAmd: number;
}> {
  const [unassignedOrders, onlineDrivers] = await Promise.all([
    prisma.order.count({
      where: {
        driverProfileId: null,
        status: {
          in: [OrderStatus.REQUESTED, OrderStatus.PAYMENT_FAILED_PENDING_RETRY],
        },
      },
    }),
    prisma.driverProfile.count({ where: { isOnline: true } }),
  ]);
  const demandRatio = unassignedOrders / Math.max(1, onlineDrivers);
  if (demandRatio <= 1) {
    return { multiplier: 1, rushOffsetAmd: 0 };
  }
  return {
    multiplier: Math.min(
      MAX_SURGE_MULTIPLIER,
      1 + Math.min(0.25, (demandRatio - 1) * 0.5),
    ),
    rushOffsetAmd: Math.min(400, Math.max(200, Math.round(demandRatio * 200))),
  };
}

export async function calculateSurgePricing(input: {
  origin: DispatchCoordinate;
  baseFeeAmd: number;
}): Promise<{
  zone: string;
  h3Cell: string | null;
  baseFeeAmd: number;
  weatherCondition: string;
  trafficCondition: string;
  speedRatio: number | null;
  conditionsSource: string;
  weatherSurchargeAmd: number;
  demandMultiplier: number;
  zoneMultiplier: number;
  multiplierCap: number;
  pricingLocked: boolean;
  manualOverride: boolean;
  totalMultiplier: number;
  deliveryFeeAmd: number;
}> {
  if (
    !Number.isSafeInteger(input.baseFeeAmd) ||
    input.baseFeeAmd < 0 ||
    !Number.isFinite(input.origin.lat) ||
    input.origin.lat < -90 ||
    input.origin.lat > 90 ||
    !Number.isFinite(input.origin.lng) ||
    input.origin.lng < -180 ||
    input.origin.lng > 180
  ) {
    throw new Error("Invalid origin or base fee for surge pricing.");
  }
  const dbZones = await prisma.pricingZone.findMany({
    where: { isActive: true },
    select: {
      name: true,
      latitude: true,
      longitude: true,
      radiusMeters: true,
      baseMultiplier: true,
      multiplierCap: true,
      pricingLocked: true,
      manualOverrideUntil: true,
    },
  });
  const zoneCandidates = dbZones.length
    ? dbZones.map((z) => ({
        name: z.name,
        latitude: Number(z.latitude),
        longitude: Number(z.longitude),
        radiusMeters: z.radiusMeters,
        baseMultiplier: Number(z.baseMultiplier),
        multiplierCap: z.multiplierCap === null ? null : Number(z.multiplierCap),
        pricingLocked: z.pricingLocked,
        manualOverrideUntil: z.manualOverrideUntil,
      }))
    : yerevanZones.map((z) => ({
        ...z,
        baseMultiplier: 1,
        multiplierCap: null,
        pricingLocked: false,
        manualOverrideUntil: null,
      }));
  const zone = zoneCandidates
    .map((candidate) => ({
      candidate,
      distance: distanceMeters(input.origin, {
        lat: candidate.latitude,
        lng: candidate.longitude,
      }),
    }))
    .filter(({ candidate, distance }) => distance <= candidate.radiusMeters)
    .sort((left, right) => left.distance - right.distance)[0]?.candidate;
  const zoneLatitudeDelta = zone ? zone.radiusMeters / 111_320 : 0;
  const zoneLongitudeDelta = zone
    ? zoneLatitudeDelta / Math.max(0.01, Math.cos((zone.latitude * Math.PI) / 180))
    : 0;
  const [zoneConditions, activeDemand, nearbyDrivers] = await Promise.all([
    zone
      ? getZoneConditions(zone.latitude, zone.longitude)
      : Promise.resolve(null),
    zone
      ? prisma.order.count({
          where: {
            status: {
              in: [
                OrderStatus.REQUESTED,
                OrderStatus.ACCEPTED,
                OrderStatus.DRIVER_EN_ROUTE,
                OrderStatus.PREPARING,
                OrderStatus.READY_FOR_PICKUP,
              ],
            },
            OR: [
              {
                pickupLatitude: {
                  gte: zone.latitude - zoneLatitudeDelta,
                  lte: zone.latitude + zoneLatitudeDelta,
                },
                pickupLongitude: {
                  gte: zone.longitude - zoneLongitudeDelta,
                  lte: zone.longitude + zoneLongitudeDelta,
                },
              },
              {
                merchant: {
                  is: {
                    latitude: {
                      gte: zone.latitude - zoneLatitudeDelta,
                      lte: zone.latitude + zoneLatitudeDelta,
                    },
                    longitude: {
                      gte: zone.longitude - zoneLongitudeDelta,
                      lte: zone.longitude + zoneLongitudeDelta,
                    },
                  },
                },
              },
            ],
          },
        })
      : Promise.resolve(0),
    zone
      ? searchNearbyDrivers({
          latitude: input.origin.lat,
          longitude: input.origin.lng,
          radiusMeters: zone.radiusMeters,
          limit: 1_000,
        })
      : Promise.resolve([]),
  ]);
  const weatherCondition: string = zoneConditions?.weather ?? "clear";
  const trafficCondition = zoneConditions?.traffic ?? "none";
  const conditionMultiplier =
    (WEATHER_MULTIPLIERS[zoneConditions?.weather ?? "clear"] ?? 1) *
    (TRAFFIC_MULTIPLIERS[zoneConditions?.traffic ?? "none"] ?? 1);
  const demandRatio = activeDemand / Math.max(1, nearbyDrivers.length);
  const demandMultiplier = zone
    ? Math.min(MAX_SURGE_MULTIPLIER, Math.max(1, 1 + Math.min(0.5, demandRatio * 0.35)))
    : 1;
  const overrideActive =
    zone?.manualOverrideUntil != null &&
    zone.manualOverrideUntil.getTime() > Date.now();
  const zoneFactor = zone?.baseMultiplier ?? 1;
  // Fair-balance ceiling: 1.50x hard cap for weather/traffic/demand unless an
  // admin explicitly caps or overrides the zone (manual override window or a
  // configured multiplierCap above the fair ceiling).
  const adminOverrideActive =
    overrideActive || zone?.multiplierCap != null;
  const multiplierCap =
    zone?.multiplierCap ??
    (adminOverrideActive ? ADMIN_MAX_MULTIPLIER : FAIR_MAX_MULTIPLIER);
  const pricingLocked = zone?.pricingLocked === true;
  const conditionFactor = Math.min(MAX_CONDITION_FACTOR, conditionMultiplier);
  const totalMultiplier = pricingLocked
    ? Math.min(multiplierCap, zoneFactor)
    : overrideActive
      ? Math.min(multiplierCap, zoneFactor)
      : Math.min(
          multiplierCap,
          conditionFactor * demandMultiplier * zoneFactor,
        );
  const weatherSurchargeAmd =
    Math.round(input.baseFeeAmd * conditionFactor) - input.baseFeeAmd;
  return {
    zone: zone?.name ?? "Yerevan",
    h3Cell: zoneConditions?.h3Cell ?? null,
    baseFeeAmd: input.baseFeeAmd,
    weatherCondition,
    trafficCondition,
    speedRatio: zoneConditions?.speedRatio ?? null,
    conditionsSource: zoneConditions
      ? `${zoneConditions.weatherSource}/${zoneConditions.trafficSource}`
      : "fallback",
    weatherSurchargeAmd,
    demandMultiplier: Math.round(demandMultiplier * 100) / 100,
    zoneMultiplier: Math.round(zoneFactor * 100) / 100,
    multiplierCap: Math.round(multiplierCap * 100) / 100,
    pricingLocked,
    manualOverride: overrideActive,
    totalMultiplier: Math.round(totalMultiplier * 100) / 100,
    deliveryFeeAmd: Math.round(input.baseFeeAmd * totalMultiplier),
  };
}
