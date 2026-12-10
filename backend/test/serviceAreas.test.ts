import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "../src/errors.js";
import {
  ACTIVE_SERVICE_REGIONS,
  assertPointsInActiveServiceRegions,
  serviceRegionForPoint,
} from "../src/geo/serviceAreas.js";

test("the configured Armenian service-region centers are active", () => {
  for (const region of ACTIVE_SERVICE_REGIONS) {
    assert.equal(serviceRegionForPoint(region.center)?.id, region.id);
  }
});

test("service-region radii include their interior and exclude points beyond the edge", () => {
  const yerevan = ACTIVE_SERVICE_REGIONS[0];
  const latitudeDegreesPerKm = 1 / 111.195;
  assert.equal(
    serviceRegionForPoint({
      lat: yerevan.center.lat + 19.9 * latitudeDegreesPerKm,
      lng: yerevan.center.lng,
    })?.id,
    "yerevan",
  );
  assert.equal(
    serviceRegionForPoint({
      lat: yerevan.center.lat + 20.1 * latitudeDegreesPerKm,
      lng: yerevan.center.lng,
    }),
    null,
  );
});

test("out-of-region route points return a structured service-area error", () => {
  assert.throws(
    () => assertPointsInActiveServiceRegions([{ lat: 35, lng: -120 }]),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 422 &&
      error.code === "OUT_OF_SERVICE_AREA" &&
      error.details?.status === "OUT_OF_SERVICE_AREA",
  );
});
