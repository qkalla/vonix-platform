import assert from "node:assert/strict";
import { test } from "node:test";
import { STRICT_SURGE_CEILING, clampStrictSurge } from "../src/pricing.js";

test("strict surge ceiling is 1.45x", () => {
  assert.equal(STRICT_SURGE_CEILING, 1.45);
});

test("clampStrictSurge never exceeds the ceiling and never drops below 1", () => {
  assert.equal(clampStrictSurge(2.5), 1.45);
  assert.equal(clampStrictSurge(1.45), 1.45);
  assert.equal(clampStrictSurge(1.2), 1.2);
  assert.equal(clampStrictSurge(0.4), 1);
  assert.equal(clampStrictSurge(Number.NaN), 1);
  // Non-finite values fail closed to 1 (no surge) rather than clamping to the
  // ceiling, so a bad multiplier can never raise a fare.
  assert.equal(clampStrictSurge(Number.POSITIVE_INFINITY), 1);
});

test("a short 2 km ride stays affordable under the strict cap", () => {
  // 450 base + 100/km * 2 km + 15/min * 4 min = 710 AMD, x1.45 cap = ~1030 max.
  const base = 450 + 100 * 2 + 15 * 4;
  const max = Math.round(base * clampStrictSurge(9));
  assert.ok(max <= Math.round(base * 1.45) + 1);
  assert.ok(max < 1200, `2 km surged fare ${max} must stay affordable`);
});
