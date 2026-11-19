import assert from "node:assert/strict";
import test from "node:test";
import { randomYerevanCoordinate } from "../src/yerevanCoordinates.js";

test("randomYerevanCoordinate stays within the central Yerevan bounds", () => {
  const coordinate = randomYerevanCoordinate(() => 0.5);
  assert.equal(coordinate.latitude.toFixed(3), "40.180");
  assert.equal(coordinate.longitude.toFixed(3), "44.505");
});

test("randomYerevanCoordinate rejects invalid random sources", () => {
  assert.throws(() => randomYerevanCoordinate(() => 1), RangeError);
  assert.throws(() => randomYerevanCoordinate(() => Number.NaN), RangeError);
});
