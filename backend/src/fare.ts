import { calculateMopedDeliveryFare } from "./mopedDeliveryPricing.js";
import {
  DEFAULT_PLATFORM_COMMISSION_RATE,
  MOPED_PLATFORM_COMMISSION_RATE,
  RIDE_PLATFORM_COMMISSION_RATE,
} from "./pricing.js";

export type FareService = "taxi" | "moped" | "cargo";
export type RideFareClass =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "electro"
  | "multi_place"
  | "business";

type FareRate = {
  baseAmd: number;
  perKmAmd: number;
  perMinuteAmd: number;
  minimumAmd: number;
};

const FARE_RATES: Record<FareService | RideFareClass, FareRate> = {
  taxi: {
    baseAmd: 300,
    perKmAmd: 60,
    perMinuteAmd: 15,
    minimumAmd: 300,
  },
  start: {
    baseAmd: 300,
    perKmAmd: 60,
    perMinuteAmd: 15,
    minimumAmd: 300,
  },
  comfort: {
    baseAmd: 400,
    perKmAmd: 70,
    perMinuteAmd: 20,
    minimumAmd: 400,
  },
  comfort_plus: {
    baseAmd: 500,
    perKmAmd: 85,
    perMinuteAmd: 25,
    minimumAmd: 500,
  },
  electro: {
    baseAmd: 450,
    perKmAmd: 75,
    perMinuteAmd: 20,
    minimumAmd: 450,
  },
  multi_place: {
    baseAmd: 600,
    perKmAmd: 100,
    perMinuteAmd: 30,
    minimumAmd: 600,
  },
  business: {
    baseAmd: 800,
    perKmAmd: 130,
    perMinuteAmd: 40,
    minimumAmd: 800,
  },
  moped: {
    baseAmd: 250,
    perKmAmd: 80,
    perMinuteAmd: 8,
    minimumAmd: 400,
  },
  cargo: {
    baseAmd: 1000,
    perKmAmd: 220,
    perMinuteAmd: 35,
    minimumAmd: 1800,
  },
};

export const MAX_SURGE_MULTIPLIER = 1.5;
const PEAK_SURGE_MULTIPLIER = 1.25;
export const HIGH_DEMAND_OFFSET_AMD = 400;

export type RideDemandSurge = {
  multiplier: number;
  rushOffsetAmd: number;
};

function roundFareAmd(amountAmd: number): number {
  if (
    !Number.isFinite(amountAmd) ||
    amountAmd < 0 ||
    amountAmd > Number.MAX_SAFE_INTEGER
  ) {
    throw new Error("AMD amount must be a non-negative safe number.");
  }
  const rounded = Math.round(amountAmd / 100) * 100;
  if (!Number.isSafeInteger(rounded)) {
    throw new Error("Rounded AMD amount exceeds the safe integer range.");
  }
  return rounded;
}

export function getSurgeMultiplier(at: Date): number {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Yerevan",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(at)
    .reduce<Record<string, string>>((parts, part) => {
      parts[part.type] = part.value;
      return parts;
    }, {});
  const minutes = Number(time.hour) * 60 + Number(time.minute);
  const morningPeak = minutes >= 7 * 60 && minutes < 10 * 60;
  const eveningPeak = minutes >= 17 * 60 && minutes < 20 * 60;
  return morningPeak || eveningPeak
    ? Math.min(MAX_SURGE_MULTIPLIER, PEAK_SURGE_MULTIPLIER)
    : 1;
}

export function calculateFare(input: {
  service: FareService;
  rideClass?: RideFareClass;
  distanceMeters: number;
  durationSeconds: number;
  at: Date;
  demandSurge?: RideDemandSurge;
}) {
  const fareClass =
    input.service === "taxi" ? input.rideClass ?? "start" : input.service;
  const surgeMultiplier = Math.min(
    MAX_SURGE_MULTIPLIER,
    input.demandSurge?.multiplier ?? getSurgeMultiplier(input.at),
  );
  const rushOffsetAmd = input.demandSurge
    ? input.demandSurge.rushOffsetAmd
    : surgeMultiplier > 1
      ? HIGH_DEMAND_OFFSET_AMD
      : 0;
  const beforeSurge = calculateBaseFare({
    service: input.service,
    ...(input.rideClass ? { rideClass: input.rideClass } : {}),
    distanceMeters: input.distanceMeters,
    durationSeconds: input.durationSeconds,
  });
  const fareAmd = roundFareAmd(
    beforeSurge * surgeMultiplier + rushOffsetAmd,
  );
  const commissionRate =
    input.service === "taxi"
      ? RIDE_PLATFORM_COMMISSION_RATE
      : input.service === "moped"
        ? MOPED_PLATFORM_COMMISSION_RATE
        : DEFAULT_PLATFORM_COMMISSION_RATE;
  const platformCommissionAmd = Math.round(
    fareAmd * commissionRate,
  );
  return {
    fareAmd,
    surgeMultiplier,
    platformCommissionAmd,
    driverEarningsAmd: fareAmd - platformCommissionAmd,
  };
}

export function calculateBaseFare(input: {
  service: FareService;
  rideClass?: RideFareClass;
  distanceMeters: number;
  durationSeconds: number;
}): number {
  if (
    !Number.isFinite(input.distanceMeters) ||
    input.distanceMeters < 0 ||
    !Number.isFinite(input.durationSeconds) ||
    input.durationSeconds < 0
  ) {
    throw new Error("Distance and duration must be non-negative finite numbers.");
  }
  if (input.service === "moped") {
    return calculateMopedDeliveryFare(input.distanceMeters / 1_000);
  }
  const fareClass =
    input.service === "taxi" ? input.rideClass ?? "start" : input.service;
  const rate = FARE_RATES[fareClass];
  return Math.max(
    rate.minimumAmd,
    rate.baseAmd +
      (input.distanceMeters / 1_000) * rate.perKmAmd +
      (input.durationSeconds / 60) * rate.perMinuteAmd,
  );
}
