import assert from "node:assert/strict";
import { test } from "node:test";
import { DeliveryVertical, type PrismaClient } from "@prisma/client";
import { calculateMerchantDeliveryPrice } from "../src/merchantDeliveryPricing.js";

/** Minimal Prisma double: no pricing zone and no persisted default rule, so
 * the calculation uses the documented fallback tariff. */
function fakeDb(
  rule: Record<string, unknown> | null = null,
  zones: Record<string, unknown>[] = [],
): PrismaClient {
  return {
    deliveryPricingRule: { findUnique: async () => rule },
    deliveryZone: { findMany: async () => zones },
  } as unknown as PrismaClient;
}

const store = { lat: 40.1792, lng: 44.4991 };
const customer = { lat: 40.1882, lng: 44.4991 };
const merchant = {
  deliveryFeeOverrideAmd: null,
  deliveryFreeThresholdAmd: null,
  deliveryPromoFeeAmd: null,
};

test("charges the fallback base fee inside the included distance", async () => {
  const price = await calculateMerchantDeliveryPrice(fakeDb(), {
    vertical: DeliveryVertical.RESTAURANT,
    store,
    customer,
    distanceKm: 1,
    subtotalAmd: 1_000,
    merchant,
  });
  assert.equal(price.deliveryFeeAmd, 500);
  assert.equal(price.minOrderAmd, 0);
  assert.equal(price.currency, "AMD");
  assert.equal(price.pricingSource, "default");
});

test("adds the per-km rate after the included distance", async () => {
  const price = await calculateMerchantDeliveryPrice(fakeDb(), {
    vertical: DeliveryVertical.RESTAURANT,
    store,
    customer,
    distanceKm: 3,
    subtotalAmd: 1_000,
    merchant,
  });
  // 500 base + 1 km × 150 = 650, already a clean 50 AMD step.
  assert.equal(price.deliveryFeeAmd, 650);
});

test("free-delivery thresholds and merchant overrides win in order", async () => {
  const overridden = await calculateMerchantDeliveryPrice(fakeDb(), {
    vertical: DeliveryVertical.MARKET,
    store,
    customer,
    distanceKm: 3,
    subtotalAmd: 1_000,
    merchant: { ...merchant, deliveryFeeOverrideAmd: 700 },
  });
  assert.equal(overridden.deliveryFeeAmd, 700);

  const promoted = await calculateMerchantDeliveryPrice(fakeDb(), {
    vertical: DeliveryVertical.MARKET,
    store,
    customer,
    distanceKm: 3,
    subtotalAmd: 1_000,
    merchant: { ...merchant, deliveryFeeOverrideAmd: 700, deliveryPromoFeeAmd: 500 },
  });
  assert.equal(promoted.deliveryFeeAmd, 500);

  const free = await calculateMerchantDeliveryPrice(fakeDb(), {
    vertical: DeliveryVertical.MARKET,
    store,
    customer,
    distanceKm: 3,
    subtotalAmd: 1_200,
    merchant: { ...merchant, deliveryFreeThresholdAmd: 1_000 },
  });
  assert.equal(free.deliveryFeeAmd, 0);
});

test("rejects delivery points outside the active service regions", async () => {
  await assert.rejects(
    calculateMerchantDeliveryPrice(fakeDb(), {
      vertical: DeliveryVertical.RESTAURANT,
      store,
      customer: { lat: 0, lng: 0 },
      distanceKm: 10,
      subtotalAmd: 1_000,
      merchant,
    }),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      (error as { code?: string }).code === "OUT_OF_SERVICE_AREA",
  );
});
