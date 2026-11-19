import {
  calculateDeliveryFareEstimate,
  calculateFareEstimate,
  calculateFoodFareEstimate,
  calculateRideFareEstimate,
} from "../fareEstimates";

describe("AMD fare estimate helpers", () => {
  it("calculates ride fares from configured base, distance, and duration rates", () => {
    expect(
      calculateRideFareEstimate(2500, 600, {
        baseFareAmd: 500,
        perKilometerAmd: 200,
        perMinuteAmd: 50,
        minimumFareAmd: 700,
      }),
    ).toBe(1500);
  });

  it("applies the Yerevan Start minimum and rounds longer rides up to clean 100s", () => {
    const startRates = {
      baseFareAmd: 400,
      perKilometerAmd: 100,
      perMinuteAmd: 10,
      minimumFareAmd: 700,
    };
    expect(calculateRideFareEstimate(0, 0, startRates)).toBe(700);
    expect(calculateRideFareEstimate(4_600, 0, startRates)).toBe(900);
    expect(
      calculateRideFareEstimate(4_600, 60, {
        ...startRates,
        perMinuteAmd: 0,
      }),
    ).toBe(900);
  });

  it("chooses the smallest matching package size and weight bracket", () => {
    const brackets = [
      {
        service: "moped" as const,
        packageSize: "box",
        maxWeightKg: 10,
        baseFareAmd: 300,
        perKilometerAmd: 100,
        perKilogramAmd: 20,
      },
      {
        service: "moped" as const,
        packageSize: "box",
        maxWeightKg: 5,
        baseFareAmd: 200,
        perKilometerAmd: 80,
        perKilogramAmd: 15,
      },
    ];
    expect(
      calculateDeliveryFareEstimate({
        service: "moped",
        packageSize: "box",
        weightKg: 3,
        distanceMeters: 2000,
        brackets,
      }),
    ).toBe(500);
  });

  it("calculates dish, delivery, and add-on totals", () => {
    expect(
      calculateFoodFareEstimate({
        dishPricesAmd: [1800, 2200],
        deliveryFeeAmd: 500,
        addonPricesAmd: [100, 0],
      }),
    ).toBe(4600);
  });

  it("does not invent delivery rates when configuration is missing", () => {
    expect(() =>
      calculateFareEstimate(
        { service: "cargo", distanceMeters: 1000, durationSeconds: 60 },
        { rides: { baseFareAmd: 1, perKilometerAmd: 1, perMinuteAmd: 1, minimumFareAmd: 700 }, deliveryBrackets: [] },
        { packageSize: "large", weightKg: 20 },
      ),
    ).toThrow("No configured delivery fare bracket matches this package.");
  });

  it("rejects invalid fare inputs", () => {
    expect(() =>
      calculateRideFareEstimate(-1, 30, {
        baseFareAmd: 1,
        perKilometerAmd: 1,
        perMinuteAmd: 1,
        minimumFareAmd: 700,
      }),
    ).toThrow("Distance must be a non-negative finite number.");
  });
});
