import {
  breakdownRows,
  buildSpecialInstructions,
  canAddToBasket,
  cartItemCount,
  cartLineTotalAmd,
  cartSubtotalAmd,
  cleanAmdTotal,
  computeCheckoutTotals,
  formatAmd,
  formatItemCount,
  resolveFulfillmentModes,
  storeOrderBlockReason,
} from "@/services/orderTotals";

const labels = {
  subtotalLabel: "Subtotal",
  deliveryLabel: "Delivery fee",
  deliveryFreeLabel: "Free",
  serviceLabel: "Service fee",
  discountLabel: "Discount",
  tipLabel: "Tip",
  totalLabel: "Total",
};

describe("cart helpers", () => {
  it("sums line prices by quantity", () => {
    expect(
      cartSubtotalAmd([
        { priceAmd: 1200, quantity: 2 },
        { priceAmd: 450, quantity: 1 },
      ]),
    ).toBe(2850);
    expect(cartItemCount([])).toBe(0);
  });

  it("formats singular and plural item counts", () => {
    expect(formatItemCount(1)).toBe("1 item");
    expect(formatItemCount(3)).toBe("3 items");
    expect(formatItemCount(Number.NaN)).toBe("0 items");
  });

  it("formats AMD with grouping and a negative sign", () => {
    expect(formatAmd(0)).toBe("0 ֏");
    expect(formatAmd(12345)).toBe("12,345 ֏");
    expect(formatAmd(-2000)).toBe("-2,000 ֏");
  });
});

describe("computeCheckoutTotals", () => {
  it("adds delivery, service fee and tip", () => {
    const totals = computeCheckoutTotals({
      subtotalAmd: 5000,
      fulfillment: "delivery",
      deliveryFeeAmd: 600,
      serviceFeeAmd: 150,
      tipAmd: 500,
    });
    expect(totals).toEqual({
      subtotal: 5000,
      deliveryFee: 600,
      serviceFee: 150,
      discount: 0,
      tip: 500,
      total: 6250,
    });
  });

  it("drops delivery and discount for self pick-up", () => {
    const totals = computeCheckoutTotals({
      subtotalAmd: 5000,
      fulfillment: "pickup",
      deliveryFeeAmd: 600,
      discountAmd: 1000,
      tipAmd: 200,
    });
    expect(totals.deliveryFee).toBe(0);
    expect(totals.discount).toBe(0);
    expect(totals.total).toBe(5200);
  });

  it("clamps invalid values", () => {
    const totals = computeCheckoutTotals({
      subtotalAmd: -500,
      fulfillment: "delivery",
      deliveryFeeAmd: -20,
      tipAmd: Number.NaN,
    });
    expect(totals.subtotal).toBe(0);
    expect(totals.deliveryFee).toBe(0);
    expect(totals.tip).toBe(0);
    expect(totals.total).toBe(0);
  });
});

describe("breakdownRows", () => {
  it("includes delivery, discounted and tip rows in order", () => {
    const totals = computeCheckoutTotals({
      subtotalAmd: 4000,
      fulfillment: "delivery",
      deliveryFeeAmd: 0,
      serviceFeeAmd: 100,
      discountAmd: 500,
      tipAmd: 1000,
    });
    const rows = breakdownRows(totals, { ...labels, fulfillment: "delivery" });
    expect(rows.map((row) => row.key)).toEqual([
      "subtotal",
      "delivery",
      "service",
      "discount",
      "tip",
      "total",
    ]);
    expect(rows[1].muted).toBe("Free");
    expect(rows[3].valueAmd).toBe(-500);
    expect(rows[5].emphasis).toBe(true);
  });

  it("hides delivery row for pick-up and skips empty discount/tip", () => {
    const totals = computeCheckoutTotals({ subtotalAmd: 2500, fulfillment: "pickup" });
    const rows = breakdownRows(totals, { ...labels, fulfillment: "pickup" });
    expect(rows.map((row) => row.key)).toEqual(["subtotal", "service", "total"]);
  });
});

describe("resolveFulfillmentModes", () => {
  it("defaults to delivery when flags are missing", () => {
    expect(resolveFulfillmentModes(null)).toEqual({
      delivery: true,
      pickup: true,
      preferred: "delivery",
    });
  });

  it("respects pick-up only merchants", () => {
    expect(resolveFulfillmentModes({ supportsDelivery: false })).toEqual({
      delivery: false,
      pickup: true,
      preferred: "pickup",
    });
  });

  it("falls back to delivery when nothing is supported", () => {
    expect(
      resolveFulfillmentModes({ supportsDelivery: false, supportsPickup: false }),
    ).toEqual({ delivery: true, pickup: false, preferred: "delivery" });
  });
});

describe("buildSpecialInstructions", () => {
  it("joins handoff, address parts and comment", () => {
    expect(
      buildSpecialInstructions({
        handoffLabel: "Leave at door",
        entrance: "2",
        floor: "5",
        apartment: " 12 ",
        doorCode: "1234",
        comment: "Call on arrival",
      }),
    ).toBe("Leave at door. Entrance: 2 · Floor: 5 · Apt: 12 · Door code: 1234. Call on arrival");
  });

  it("returns an empty string when nothing is provided", () => {
    expect(buildSpecialInstructions({})).toBe("");
    expect(buildSpecialInstructions({ entrance: "   ", comment: "" })).toBe("");
  });

  it("keeps only the pieces that exist", () => {
    expect(buildSpecialInstructions({ comment: "Leave at door" })).toBe("Leave at door");
  });
});

describe("out-of-area basket guard", () => {
  it("keeps out-of-zone stores browsable but blocks the basket", () => {
    expect(
      storeOrderBlockReason({ isOpen: true, deliversToAddress: false }),
    ).toBe("OUT_OF_DELIVERY_ZONE");
    expect(
      canAddToBasket({ isOpen: true, deliversToAddress: false }),
    ).toBe(false);
  });

  it("blocks closed stores even when they deliver to the address", () => {
    expect(
      storeOrderBlockReason({ isOpen: false, deliversToAddress: true }),
    ).toBe("STORE_CLOSED");
    expect(canAddToBasket({ isOpen: false, deliversToAddress: true })).toBe(false);
  });

  it("defaults missing flags to orderable for older cached records", () => {
    expect(storeOrderBlockReason({})).toBeNull();
    expect(canAddToBasket({ isOpen: true })).toBe(true);
    expect(canAddToBasket(null)).toBe(false);
  });
});

describe("server-aligned money math", () => {
  it("rounds up to the next clean 100 AMD like the backend", () => {
    expect(cleanAmdTotal(1_800)).toBe(1_800);
    expect(cleanAmdTotal(1_801)).toBe(1_900);
    expect(cleanAmdTotal(1_849)).toBe(1_900);
    expect(cleanAmdTotal(Number.NaN)).toBe(0);
  });

  it("includes add-ons and never returns NaN", () => {
    expect(
      cartLineTotalAmd({
        priceAmd: 1_200,
        quantity: 2,
        addons: [{ priceAmd: 150 }, { priceAmd: 50 }],
      }),
    ).toBe(2_800);
    expect(
      cartLineTotalAmd({
        priceAmd: Number.NaN,
        quantity: 1,
        addons: [{ priceAmd: Number.NaN }],
      }),
    ).toBe(0);
  });
});
