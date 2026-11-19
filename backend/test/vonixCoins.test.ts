import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateVonixCoinReward,
  maxVonixCoinRedemption,
  VONIX_COIN_LIFETIME_MS,
} from "../src/vonixCoins.js";

test("awards two percent of eligible completed spend as Vonix Coins", () => {
  assert.equal(calculateVonixCoinReward(10_000), 200);
  assert.equal(calculateVonixCoinReward(99), 1);
  assert.equal(calculateVonixCoinReward(49), 0);
  assert.throws(() => calculateVonixCoinReward(-1), /non-negative integer/);
});

test("caps coin redemption at half of eligible item subtotal", () => {
  assert.equal(maxVonixCoinRedemption(1_001), 500);
  assert.equal(maxVonixCoinRedemption(0), 0);
  assert.throws(() => maxVonixCoinRedemption(1.5), /non-negative subtotal/);
});

test("expires each earned coin lot exactly 30 days after its award", () => {
  assert.equal(VONIX_COIN_LIFETIME_MS, 30 * 24 * 60 * 60 * 1_000);
});
