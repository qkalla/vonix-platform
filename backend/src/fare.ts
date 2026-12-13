import { calculateMopedDeliveryFare } from "./mopedDeliveryPricing.js";
import {
  DEFAULT_PLATFORM_COMMISSION_RATE,
  MOPED_PLATFORM_COMMISSION_RATE,
  RIDE_PLATFORM_COMMISSION_RATE,
  STRICT_SURGE_CEILING,
} from "./pricing.js";

export type FareService = "taxi" | "moped" | "cargo";
export type CargoVehicleClass = "small_van" | "medium_truck" | "heavy_mover";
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

/**
 * Armenia cargo fleet pricing: each vehicle class has its own base +
 * per-km + per-minute formula so Small Van, Box Truck and Heavy Mover
 * quotes are always distinct. Rates reflect Yerevan operating costs.
 */
export const CARGO_VEHICLE_RATES: Record<CargoVehicleClass, FareRate> = {
  // Ford Transit Connect / Renault Kangoo — up to 700 kg payload.
  small_van: {
    baseAmd: 1500,
    perKmAmd: 260,
    perMinuteAmd: 45,
    minimumAmd: 2500,
  },
  // Mercedes-Benz Sprinter / GAZelle Next — up to 1.5 t payload.
  medium_truck: {
    baseAmd: 2800,
    perKmAmd: 400,
    perMinuteAmd: 65,
    minimumAmd: 4800,
  },
  // Hyundai HD78 / Isuzu NPR — up to 3.5 t payload.
  heavy_mover: {
    baseAmd: 4500,
    perKmAmd: 600,
    perMinuteAmd: 95,
    minimumAmd: 8500,
  },
};

export const CARGO_LOADER_SURCHARGE_AMD: Record<0 | 1 | 2, number> = {
  0: 0,
  1: 2500,
  2: 4500,
};
export const CARGO_PACKING_SURCHARGE_AMD = 1500;

export function cargoAddOnFareAmd(input: {
  movers?: number;
  packingMaterials?: boolean;
}): number {
  const movers = input.movers === 1 || input.movers === 2 ? input.movers : 0;
  return (
    CARGO_LOADER_SURCHARGE_AMD[movers] +
    (input.packingMaterials ? CARGO_PACKING_SURCHARGE_AMD : 0)
  );
}

// Strict, shared surge ceiling: no ride fare may exceed 1.45x (see pricing.ts).
export const MAX_SURGE_MULTIPLIER = STRICT_SURGE_CEILING;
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
  cargoVehicleClass?: CargoVehicleClass;
  cargoAddOnFareAmd?: number;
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
    ...(input.cargoVehicleClass
      ? { cargoVehicleClass: input.cargoVehicleClass }
      : {}),
    distanceMeters: input.distanceMeters,
    durationSeconds: input.durationSeconds,
  });
  const addOnFareAmd =
    input.service === "cargo" ? input.cargoAddOnFareAmd ?? 0 : 0;
  const fareAmd =
    roundFareAmd(
      beforeSurge * surgeMultiplier + rushOffsetAmd,
    ) + addOnFareAmd;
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
  cargoVehicleClass?: CargoVehicleClass;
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
  if (input.service === "cargo") {
    const rate = CARGO_VEHICLE_RATES[input.cargoVehicleClass ?? "small_van"];
    return Math.max(
      rate.minimumAmd,
      rate.baseAmd +
        (input.distanceMeters / 1_000) * rate.perKmAmd +
        (input.durationSeconds / 60) * rate.perMinuteAmd,
    );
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
