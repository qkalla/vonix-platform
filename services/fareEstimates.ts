import type { ServiceType } from "@/type";

export type RideFareRates = {
  baseFareAmd: number;
  perKilometerAmd: number;
  perMinuteAmd: number;
  minimumFareAmd: number;
};

export type DeliveryFareBracket = {
  service: "moped" | "cargo";
  packageSize: string;
  maxWeightKg: number;
  baseFareAmd: number;
  perKilometerAmd: number;
  perKilogramAmd: number;
};

export type FareEstimateConfig = {
  rides: RideFareRates;
  deliveryBrackets: readonly DeliveryFareBracket[];
};

export type FareEstimateInput = {
  service: ServiceType;
  distanceMeters: number;
  durationSeconds: number;
};

export type FoodFareInput = {
  dishPricesAmd: readonly number[];
  deliveryFeeAmd: number;
  addonPricesAmd?: readonly number[];
};

function nonNegativeFinite(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${field} must be a non-negative finite number.`);
  }
  return value;
}

function nonNegativeAmd(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative integer AMD amount.`);
  }
  return value;
}

function calculateAmd(amount: number): number {
  if (!Number.isFinite(amount) || amount > Number.MAX_SAFE_INTEGER) {
    throw new Error("Fare estimate exceeds the supported AMD amount.");
  }
  const roundedAmount = Math.ceil(amount / 100) * 100;
  if (!Number.isSafeInteger(roundedAmount)) {
    throw new Error("Rounded fare estimate exceeds the supported AMD amount.");
  }
  return roundedAmount;
}

export function calculateRideFareEstimate(
  distanceMeters: number,
  durationSeconds: number,
  rates: RideFareRates,
): number {
  const distanceKm = nonNegativeFinite(distanceMeters, "Distance") / 1000;
  const durationMinutes = nonNegativeFinite(durationSeconds, "Duration") / 60;
  const baseFare = nonNegativeAmd(rates.baseFareAmd, "Base fare");
  const perKm = nonNegativeAmd(rates.perKilometerAmd, "Per-kilometer rate");
  const perMinute = nonNegativeAmd(rates.perMinuteAmd, "Per-minute rate");
  const minimumFare = nonNegativeAmd(
    rates.minimumFareAmd,
    "Minimum fare",
  );
  return calculateAmd(
    Math.max(
      minimumFare,
      baseFare + distanceKm * perKm + durationMinutes * perMinute,
    ),
  );
}

export function calculateDeliveryFareEstimate(input: {
  service: "moped" | "cargo";
  packageSize: string;
  weightKg: number;
  distanceMeters: number;
  brackets: readonly DeliveryFareBracket[];
}): number {
  if (!input.packageSize.trim()) {
    throw new Error("Package size is required for a delivery fare estimate.");
  }
  const weight = nonNegativeFinite(input.weightKg, "Package weight");
  const distanceKm = nonNegativeFinite(input.distanceMeters, "Distance") / 1000;
  const bracket = input.brackets
    .filter(
      (item) =>
        item.service === input.service &&
        item.packageSize === input.packageSize &&
        Number.isFinite(item.maxWeightKg) &&
        item.maxWeightKg >= weight,
    )
    .sort((left, right) => left.maxWeightKg - right.maxWeightKg)[0];
  if (!bracket) {
    throw new Error("No configured delivery fare bracket matches this package.");
  }
  const baseFare = nonNegativeAmd(bracket.baseFareAmd, "Delivery base fare");
  const perKm = nonNegativeAmd(
    bracket.perKilometerAmd,
    "Delivery per-kilometer rate",
  );
  const perKg = nonNegativeAmd(
    bracket.perKilogramAmd,
    "Delivery per-kilogram rate",
  );
  return calculateAmd(baseFare + distanceKm * perKm + weight * perKg);
}

export function calculateFoodFareEstimate(input: FoodFareInput): number {
  if (input.dishPricesAmd.length === 0) {
    throw new Error("At least one dish is required for a food fare estimate.");
  }
  const dishes = input.dishPricesAmd.reduce(
    (sum, amount, index) =>
      sum + nonNegativeAmd(amount, `Dish price ${index + 1}`),
    0,
  );
  const addons = (input.addonPricesAmd ?? []).reduce(
    (sum, amount, index) =>
      sum + nonNegativeAmd(amount, `Add-on price ${index + 1}`),
    0,
  );
  const delivery = nonNegativeAmd(input.deliveryFeeAmd, "Delivery fee");
  return calculateAmd(dishes + addons + delivery);
}

export function calculateFareEstimate(
  input: FareEstimateInput,
  config: FareEstimateConfig,
  delivery?: {
    packageSize: string;
    weightKg: number;
  },
): number {
  if (input.service === "taxi") {
    return calculateRideFareEstimate(
      input.distanceMeters,
      input.durationSeconds,
      config.rides,
    );
  }
  if (!delivery) {
    throw new Error("Package size and weight are required for delivery fares.");
  }
  return calculateDeliveryFareEstimate({
    service: input.service,
    packageSize: delivery.packageSize,
    weightKg: delivery.weightKg,
    distanceMeters: input.distanceMeters,
    brackets: config.deliveryBrackets,
  });
}
