import assert from "node:assert/strict";
import { test } from "node:test";
import {
  payoutSchema,
  promotionSchema,
  reviewReplySchema,
  staffSchema,
  storeSettingsSchema,
} from "../src/routes/partnerSuite.js";

test("payout schema enforces AMD bounds and known methods", () => {
  assert.equal(
    payoutSchema.safeParse({
      amountAmd: 500,
      method: "arca",
      destination: "ArCa 1234 5678",
    }).success,
    true,
  );
  assert.equal(
    payoutSchema.safeParse({
      amountAmd: 100,
      method: "arca",
      destination: "ArCa 1234",
    }).success,
    false,
  );
  assert.equal(
    payoutSchema.safeParse({
      amountAmd: 1000,
      method: "crypto",
      destination: "wallet",
    }).success,
    false,
  );
});

test("promotion schema validates type-specific requirements", () => {
  const base = {
    type: "percent",
    valuePercent: 20,
    startsAt: "2026-11-10T00:00:00.000Z",
  };
  assert.equal(promotionSchema.safeParse(base).success, true);
  assert.equal(
    promotionSchema.safeParse({ ...base, valuePercent: undefined }).success,
    false,
  );
  assert.equal(
    promotionSchema.safeParse({
      type: "promo_code",
      code: "FEAST20",
      startsAt: "2026-11-10T00:00:00.000Z",
    }).success,
    true,
  );
  assert.equal(
    promotionSchema.safeParse({
      type: "promo_code",
      startsAt: "2026-11-10T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    promotionSchema.safeParse({
      ...base,
      endsAt: "2026-11-01T00:00:00.000Z",
    }).success,
    false,
  );
});

test("store settings schema accepts status and rejects bad hours", () => {
  assert.equal(
    storeSettingsSchema.safeParse({ status: "busy", busyPrepMinutes: 30 }).success,
    true,
  );
  assert.equal(
    storeSettingsSchema.safeParse({ status: "offline" }).success,
    false,
  );
  assert.equal(
    storeSettingsSchema.safeParse({
      operatingHours: { mon: { open: "09:00", close: "22:00" } },
    }).success,
    true,
  );
  assert.equal(
    storeSettingsSchema.safeParse({
      operatingHours: { mon: { open: "9am", close: "22:00" } },
    }).success,
    false,
  );
});

test("staff and review reply schemas enforce shape", () => {
  assert.equal(
    staffSchema.safeParse({ name: "Anna", role: "kitchen", pin: "1234" }).success,
    true,
  );
  assert.equal(
    staffSchema.safeParse({ name: "Anna", role: "admin" }).success,
    false,
  );
  assert.equal(
    reviewReplySchema.safeParse({ reply: "Thank you!" }).success,
    true,
  );
  assert.equal(reviewReplySchema.safeParse({ reply: "" }).success, false);
});
