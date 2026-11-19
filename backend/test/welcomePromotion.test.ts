import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateWelcomeDiscountAmd,
  isVerifiedArmenianPhone,
} from "../src/welcomePromotion.js";

test("welcome offer is 50 percent of the order subtotal up to 1000 AMD", () => {
  assert.equal(calculateWelcomeDiscountAmd(1_000), 500);
  assert.equal(calculateWelcomeDiscountAmd(1_999), 999);
  assert.equal(calculateWelcomeDiscountAmd(2_000), 1_000);
  assert.equal(calculateWelcomeDiscountAmd(8_000), 1_000);
});

test("welcome offer rejects invalid subtotals", () => {
  assert.throws(() => calculateWelcomeDiscountAmd(-1));
  assert.throws(() => calculateWelcomeDiscountAmd(1.5));
});

test("welcome offer requires a verified Armenian phone number", () => {
  const verifiedAt = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(isVerifiedArmenianPhone("+37499123456", verifiedAt), true);
  assert.equal(isVerifiedArmenianPhone("+14155550123", verifiedAt), false);
  assert.equal(isVerifiedArmenianPhone("+37499123456", null), false);
  assert.equal(isVerifiedArmenianPhone("+3749912345", verifiedAt), false);
});
