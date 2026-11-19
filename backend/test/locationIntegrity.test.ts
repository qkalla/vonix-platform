import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_BUFFERED_LOCATION_AGE_MS,
  MAX_LOCATION_AGE_MS,
  distanceBetweenMeters,
  isTrustedArrivalLocation,
  validateDriverTelemetry,
} from "../src/locationIntegrity.js";

const now = new Date("2026-11-02T18:00:00.000Z");
const point = { latitude: 40.1792, longitude: 44.5151 };

test("rejects mocked telemetry and implausible vehicle velocity", () => {
  const base = {
    accuracyM: 8,
    recordedAt: now,
    vehicleType: "MOPED" as const,
    previousPoint: point,
    previousRecordedAt: new Date(now.getTime() - 1_000),
    nextPoint: { latitude: 40.1802, longitude: 44.5151 },
    now,
  };
  assert.equal(validateDriverTelemetry({ ...base, mocked: true }), "mocked");
  assert.equal(validateDriverTelemetry({ ...base, mocked: false }), "velocity");
  assert.equal(
    validateDriverTelemetry({
      ...base,
      mocked: false,
      nextPoint: { latitude: 40.17921, longitude: 44.5151 },
    }),
    null,
  );
  assert.equal(
    validateDriverTelemetry({
      ...base,
      accuracyM: 12,
      mocked: false,
      recordedAt: now,
      previousRecordedAt: now,
      nextPoint: { latitude: 40.17925, longitude: 44.5151 },
    }),
    null,
  );
  assert.equal(
    validateDriverTelemetry({
      ...base,
      mocked: false,
      reportedSpeedMps: 80,
      previousPoint: null,
      previousRecordedAt: null,
    }),
    null,
  );
  assert.equal(
    validateDriverTelemetry({
      ...base,
      mocked: false,
      reportedSpeedMps: 91,
      previousPoint: null,
      previousRecordedAt: null,
    }),
    "velocity",
  );
  assert.equal(
    validateDriverTelemetry({
      ...base,
      mocked: false,
      previousPoint: null,
      previousRecordedAt: null,
      reportedSpeedMps: 60,
    }),
    null,
  );
});

test("allows only explicitly buffered telemetry to exceed the real-time age limit", () => {
  const recordedAt = new Date(now.getTime() - MAX_LOCATION_AGE_MS - 1);
  const input = {
    mocked: false,
    accuracyM: 8,
    recordedAt,
    vehicleType: "CAR" as const,
    previousPoint: null,
    previousRecordedAt: null,
    nextPoint: point,
    now,
  };
  assert.equal(validateDriverTelemetry(input), "stale");
  assert.equal(
    validateDriverTelemetry({
      ...input,
      maxLocationAgeMs: MAX_BUFFERED_LOCATION_AGE_MS,
    }),
    null,
  );
  assert.equal(
    validateDriverTelemetry({
      ...input,
      recordedAt: new Date(now.getTime() - MAX_BUFFERED_LOCATION_AGE_MS - 1),
      maxLocationAgeMs: MAX_BUFFERED_LOCATION_AGE_MS,
    }),
    "stale",
  );
});

test("rejects out-of-order locations rather than moving the driver profile backwards", () => {
  assert.equal(
    validateDriverTelemetry({
      mocked: false,
      accuracyM: 8,
      recordedAt: new Date(now.getTime() - 1_000),
      vehicleType: "CAR",
      previousPoint: point,
      previousRecordedAt: now,
      nextPoint: point,
      now,
    }),
    "stale",
  );
});

test("accepts only fresh, accurate GPS points inside the 50-meter pickup geofence", () => {
  const target = { latitude: point.latitude + 0.0002, longitude: point.longitude };
  assert.ok(distanceBetweenMeters(point, target) < 50);
  const input = {
    driver: point,
    target,
    accuracyM: 10,
    recordedAt: now,
    now,
  };
  assert.equal(isTrustedArrivalLocation(input), true);
  assert.equal(isTrustedArrivalLocation({ ...input, accuracyM: 75 }), false);
  assert.equal(
    isTrustedArrivalLocation({
      ...input,
      recordedAt: new Date(now.getTime() - 91_000),
    }),
    false,
  );
  assert.equal(
    isTrustedArrivalLocation({
      ...input,
      target: { latitude: target.latitude + 0.001, longitude: target.longitude },
    }),
    false,
  );
});
