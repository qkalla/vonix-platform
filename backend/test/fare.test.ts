import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateFare, getSurgeMultiplier, type RideFareClass } from "../src/fare.js";

test("uses the Yerevan peak windows and caps surge at 1.25", () => {
  assert.equal(getSurgeMultiplier(new Date("2026-07-01T03:30:00.000Z")), 1.25);
  assert.equal(getSurgeMultiplier(new Date("2026-07-01T11:00:00.000Z")), 1);
  assert.equal(getSurgeMultiplier(new Date("2026-07-01T14:00:00.000Z")), 1.25);
});

test("calculates Start fare, peak surge, demand offset, 100-AMD rounding, and 13% taxi commission", () => {
  assert.deepEqual(
    calculateFare({
      service: "taxi",
      rideClass: "start",
      distanceMeters: 10_000,
      durationSeconds: 1_200,
      at: new Date("2026-07-01T03:30:00.000Z"),
    }),
    {
      fareAmd: 1_900,
      surgeMultiplier: 1.25,
      platformCommissionAmd: 247,
      driverEarningsAmd: 1_653,
    },
  );
});

test("uses the settled commission rates for taxi, moped, and cargo quotes", () => {
  const input = {
    distanceMeters: 10_000,
    durationSeconds: 1_200,
    at: new Date("2026-07-01T11:00:00.000Z"),
  };
  const taxi = calculateFare({ ...input, service: "taxi" });
  const moped = calculateFare({ ...input, service: "moped" });
  const cargo = calculateFare({ ...input, service: "cargo" });

  assert.equal(taxi.platformCommissionAmd, Math.round(taxi.fareAmd * 0.13));
  assert.equal(taxi.driverEarningsAmd, taxi.fareAmd - taxi.platformCommissionAmd);
  assert.equal(moped.platformCommissionAmd, Math.round(moped.fareAmd * 0.14));
  assert.equal(moped.driverEarningsAmd, moped.fareAmd - moped.platformCommissionAmd);
  assert.equal(cargo.platformCommissionAmd, Math.round(cargo.fareAmd * 0.1));
  assert.equal(cargo.driverEarningsAmd, cargo.fareAmd - cargo.platformCommissionAmd);
});

test("applies all six ride class rates, minimums, and clean final fares", () => {
  const at = new Date("2026-07-01T11:00:00.000Z");
  const fare = (rideClass: RideFareClass, distanceMeters: number, durationSeconds: number) =>
    calculateFare({ service: "taxi", rideClass, distanceMeters, durationSeconds, at }).fareAmd;

  assert.equal(fare("start", 100, 60), 300);
  assert.equal(fare("start", 4_000, 0), 500);
  assert.equal(fare("start", 4_600, 0), 600);
  assert.equal(fare("comfort", 100, 60), 400);
  assert.equal(fare("comfort", 4_000, 0), 700);
  assert.equal(fare("comfort", 10_000, 1_200), 1_500);
  assert.equal(fare("comfort_plus", 10_000, 1_200), 1_900);
  assert.equal(fare("electro", 10_000, 1_200), 1_600);
  assert.equal(fare("multi_place", 10_000, 1_200), 2_200);
  assert.equal(fare("business", 10_000, 1_200), 2_900);
  assert.equal(fare("business", 100, 60), 900);
  assert.equal(
    calculateFare({
      service: "moped",
      distanceMeters: 1_000,
      durationSeconds: 60,
      at,
    }).fareAmd,
    400,
  );
  assert.equal(
    calculateFare({
      service: "moped",
      distanceMeters: 10_000,
      durationSeconds: 1_200,
      at,
    }).fareAmd,
    1_300,
  );
  assert.equal(
    calculateFare({
      service: "cargo",
      distanceMeters: 10_000,
      durationSeconds: 1_200,
      at,
    }).fareAmd,
    3_900,
  );
});

test("applies real-time demand surge with a capped multiplier and flat rush offset", () => {
  const base = {
    service: "taxi" as const,
    rideClass: "start" as const,
    distanceMeters: 10_000,
    durationSeconds: 1_200,
    at: new Date("2026-07-01T11:00:00.000Z"),
  };
  const offPeak = calculateFare(base);
  assert.equal(offPeak.surgeMultiplier, 1);
  assert.equal(offPeak.fareAmd, 1_200);

  const surged = calculateFare({
    ...base,
    demandSurge: { multiplier: 1.25, rushOffsetAmd: 300 },
  });
  assert.equal(surged.surgeMultiplier, 1.25);
  assert.equal(surged.fareAmd, 1_800);

  const capped = calculateFare({
    ...base,
    demandSurge: { multiplier: 2.5, rushOffsetAmd: 500 },
  });
  assert.equal(capped.surgeMultiplier, 1.25);
  assert.equal(capped.fareAmd, 2_000);
});
