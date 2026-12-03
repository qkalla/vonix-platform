import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DISTRICT_RUSH_MULTIPLIERS,
  districtFor,
  isRushHour,
  TRAFFIC_WINDOW_MS,
  MIN_SEGMENT_SAMPLES,
} from "../src/dispatch/trafficEngine.js";
import { heatFor, SURGE_EVAL_INTERVAL_MS } from "../src/dispatch/surgeEngine.js";
import {
  hashFraudIdentifier,
  promoIdentityHashes,
} from "../src/security/antiFraud.js";

test("traffic: rush-hour window matches Yerevan local time (UTC+4)", () => {
  // 08:30 Yerevan = 04:30 UTC → rush
  assert.equal(isRushHour(new Date("2026-06-01T04:30:00Z")), true);
  // 12:00 Yerevan = 08:00 UTC → not rush
  assert.equal(isRushHour(new Date("2026-06-01T08:00:00Z")), false);
  // 18:00 Yerevan = 14:00 UTC → rush
  assert.equal(isRushHour(new Date("2026-06-01T14:00:00Z")), true);
});

test("traffic: district lookup returns known Yerevan districts", () => {
  assert.equal(districtFor(40.18, 44.51), "Kentron");
  assert.equal(districtFor(40.20, 44.53), "Abovyan");
  assert.equal(districtFor(40.165, 44.50), "Erebuni");
  assert.equal(districtFor(40.30, 44.70), "default");
});

test("traffic: rush multipliers are bounded below 1 (slower, never faster)", () => {
  for (const [name, m] of Object.entries(DISTRICT_RUSH_MULTIPLIERS)) {
    assert.ok(m > 0 && m <= 1, `${name} multiplier ${m} out of bounds`);
  }
  assert.equal(TRAFFIC_WINDOW_MS, 15 * 60_000);
  assert.equal(MIN_SEGMENT_SAMPLES, 2);
});

test("surge: heat levels escalate with demand ratio", () => {
  assert.equal(heatFor(0.5), 0);
  assert.equal(heatFor(1.0), 1);
  assert.equal(heatFor(1.5), 2);
  assert.equal(heatFor(2.5), 3);
  assert.equal(heatFor(3.5), 4);
  assert.equal(SURGE_EVAL_INTERVAL_MS, 30_000);
});

test("antifraud: identifier hashes are stable, distinct, and non-reversible", () => {
  const a = hashFraudIdentifier("device", "device-abc-123");
  const b = hashFraudIdentifier("device", "device-abc-123");
  const c = hashFraudIdentifier("device", "device-xyz-999");
  const card = hashFraudIdentifier("card", "device-abc-123");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, card);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.ok(!a.includes("device-abc"));
});

test("antifraud: promo identity hashes cover all three lock dimensions", () => {
  const h = promoIdentityHashes({
    phone: "+37499123456",
    installId: "123e4567-e89b-42d3-a456-426614174000",
    deviceFingerprint: "fp-1",
    cardHash: "4111111111111111",
  });
  assert.ok(h.phoneHash && h.installHash && h.deviceFingerprint && h.cardHash);
  assert.notEqual(h.deviceFingerprint, h.cardHash);
  // Same inputs → same hashes (deterministic across requests)
  const h2 = promoIdentityHashes({
    phone: "+37499123456",
    installId: "123e4567-e89b-42d3-a456-426614174000",
    deviceFingerprint: "fp-1",
    cardHash: "4111111111111111",
  });
  assert.deepEqual(h, h2);
  // Missing identifiers stay absent rather than hashing empty strings
  const sparse = promoIdentityHashes({ phone: null, installId: null });
  assert.equal(sparse.phoneHash, undefined);
  assert.equal(sparse.installHash, undefined);
});
