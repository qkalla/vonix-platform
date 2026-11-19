import assert from "node:assert/strict";
import { test } from "node:test";
import { selectNearestMerchantBranch } from "../src/merchantBranchRouting.js";
import {
  calculateMopedDeliveryFare,
  MOPED_BASE_FARE_AMD,
} from "../src/mopedDeliveryPricing.js";

test("selects the branch nearest to the delivery destination", () => {
  const branches = [
    { id: "far", latitude: 40.2, longitude: 44.6 },
    { id: "near", latitude: 40.1801, longitude: 44.515 },
  ];
  const selected = selectNearestMerchantBranch(
    { lat: 40.1792, lng: 44.5151 },
    branches,
  );
  assert.equal(selected.branch.id, "near");
  assert.ok(selected.distanceKm < 0.2);
});

test("moped delivery starts at 350 AMD through two kilometers", () => {
  assert.equal(calculateMopedDeliveryFare(0), MOPED_BASE_FARE_AMD);
  assert.equal(calculateMopedDeliveryFare(2), MOPED_BASE_FARE_AMD);
});

test("moped delivery adds a per-kilometer charge beyond the included distance", () => {
  assert.equal(calculateMopedDeliveryFare(2.01), 470);
  assert.equal(calculateMopedDeliveryFare(3), 470);
  assert.equal(calculateMopedDeliveryFare(3.01), 590);
});

test("rejects invalid moped delivery distance", () => {
  assert.throws(() => calculateMopedDeliveryFare(Number.NaN));
  assert.throws(() => calculateMopedDeliveryFare(-1));
});
