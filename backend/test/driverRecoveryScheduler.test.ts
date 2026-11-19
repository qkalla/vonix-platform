import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isDriverTelemetryStale,
  PICKUP_DRIVER_DISCONNECT_GRACE_MS,
} from "../src/driverRecoveryScheduler.js";

test("pickup recovery grace period is exactly two minutes", () => {
  assert.equal(PICKUP_DRIVER_DISCONNECT_GRACE_MS, 120_000);
});

test("only telemetry strictly older than the cutoff is stale", () => {
  const cutoff = new Date("2026-11-02T18:00:00.000Z");
  assert.equal(isDriverTelemetryStale(null, cutoff), true);
  assert.equal(
    isDriverTelemetryStale(new Date(cutoff.getTime() - 1), cutoff),
    true,
  );
  assert.equal(isDriverTelemetryStale(cutoff, cutoff), false);
  assert.equal(
    isDriverTelemetryStale(new Date(cutoff.getTime() + 1), cutoff),
    false,
  );
});
