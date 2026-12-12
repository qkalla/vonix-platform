import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculatePricingReceipt,
  calculateOrderFinancials,
  calculateFoodOrderTotals,
  applyWelcomeDiscount,
  calculateProviderPayoutAmd,
  calculateWaitingCharge,
  applyVonixCoinRedemption,
  capSurgeMultiplier,
  cleanAmd,
  publicReceiptLines,
} from "../src/pricing.js";

test("caps combined weather and demand surge at 1.25x", () => {
  assert.equal(capSurgeMultiplier(1.3, 1.4), 1.25);
  assert.equal(capSurgeMultiplier(1.1, 1.2), 1.25);
  assert.throws(() => capSurgeMultiplier(0.9, 1.2), /at least 1/);
});

test("rounds all final AMD fares up to the next clean 100", () => {
  assert.equal(cleanAmd(1_800), 1_800);
  assert.equal(cleanAmd(1_801), 1_900);
  assert.equal(cleanAmd(1_849), 1_900);
  assert.equal(cleanAmd(1_850), 1_900);
});

test("calculates offer payouts using the same commission basis as settlement", () => {
  assert.equal(
    calculateProviderPayoutAmd({
      grossAmd: 1_000,
      commissionableAmd: 1_000,
      commissionRate: 0.13,
    }),
    870,
  );
  assert.equal(
    calculateProviderPayoutAmd({
      grossAmd: 850,
      commissionableAmd: 700,
      commissionRate: 0.14,
    }),
    752,
  );
  assert.throws(
    () =>
      calculateProviderPayoutAmd({
        grossAmd: 500,
        commissionableAmd: 600,
        commissionRate: 0.13,
      }),
    /cannot exceed gross amount/,
  );
});

test("exposes only valid customer receipt lines from a stored pricing receipt", () => {
  assert.deepEqual(
    publicReceiptLines({
      lines: [
        { label: "Items", amountAmd: 2_000 },
        { label: "Delivery", amountAmd: 600 },
        { label: "Invalid", amountAmd: "secret" },
      ],
      settlements: [{ party: "driver", payoutAmd: 540 }],
    }),
    [
      { label: "Items", amountAmd: 2_000 },
      { label: "Delivery", amountAmd: 600 },
    ],
  );
  assert.deepEqual(publicReceiptLines(null), []);
});

test("starts ride wait charges only after the four-minute free period", () => {
  assert.equal(calculateWaitingCharge({ service: "ride", pickupWaitSeconds: 240 }), 0);
  assert.equal(calculateWaitingCharge({ service: "ride", pickupWaitSeconds: 241 }), 40);
  assert.equal(calculateWaitingCharge({ service: "ride", pickupWaitSeconds: 301 }), 80);
});

test("charges cargo drop-off wait only after the 10-minute free period", () => {
  assert.equal(calculateWaitingCharge({ service: "cargo", dropoffWaitSeconds: 600 }), 0);
  assert.equal(calculateWaitingCharge({ service: "cargo", dropoffWaitSeconds: 601 }), 100);
});

test("applies 16% merchant and 14% moped-delivery commissions", () => {
  const receipt = calculatePricingReceipt({
    service: "food",
    baseFareAmd: 4_955,
    itemSubtotalAmd: 4_000,
    deliveryFeeAmd: 700,
    serviceFeeAmd: 255,
  });
  assert.equal(receipt.totalAmd, 5_000);
  assert.equal(receipt.merchantPayoutAmd, 3_360);
  assert.equal(receipt.driverPayoutAmd, 602);
  assert.equal(receipt.commissionAmd, 738);
  assert.equal(receipt.platformEarningsAmd, 1_038);
  assert.equal(
    receipt.driverPayoutAmd + receipt.merchantPayoutAmd + receipt.platformEarningsAmd,
    receipt.totalAmd,
  );
});

test("Vonix Coin redemption reduces only platform earnings and preserves provider payouts", () => {
  const base = calculatePricingReceipt({
    service: "food",
    baseFareAmd: 5_000,
    itemSubtotalAmd: 4_000,
    deliveryFeeAmd: 700,
    serviceFeeAmd: 300,
  });

  test("welcome promotion preserves driver and merchant payouts and books the discount against Vonix earnings", () => {
    const receipt = calculatePricingReceipt({
      service: "ride",
      baseFareAmd: 3_000,
    });
    const discounted = applyWelcomeDiscount(receipt, 1_000);
    assert.equal(discounted.totalAmd, 2_000);
    assert.equal(discounted.driverPayoutAmd, receipt.driverPayoutAmd);
    assert.equal(discounted.platformEarningsAmd, receipt.platformEarningsAmd - 1_000);
    assert.equal(discounted.lines.at(-1)?.label, "Welcome offer");
  });
  const discounted = applyVonixCoinRedemption(base, 500);
  assert.equal(discounted.totalAmd, base.totalAmd - 500);
  assert.equal(discounted.driverPayoutAmd, base.driverPayoutAmd);
  assert.equal(discounted.merchantPayoutAmd, base.merchantPayoutAmd);
  assert.equal(discounted.platformEarningsAmd, base.platformEarningsAmd - 500);
  assert.equal(
    discounted.driverPayoutAmd +
      discounted.merchantPayoutAmd +
      discounted.platformEarningsAmd,
    discounted.totalAmd,
  );
  assert.equal(discounted.lines.at(-1)?.amountAmd, -500);
});

test("pays moped tips and waiting fees in full while charging commission on delivery fare only", () => {
  const receipt = calculatePricingReceipt({
    service: "food",
    baseFareAmd: 1_100,
    itemSubtotalAmd: 0,
    deliveryFeeAmd: 700,
    serviceFeeAmd: 0,
    waitingChargeAmd: 100,
    driverTipAmd: 50,
    driverCommissionableAmd: 700,
  });
  const driverShare = receipt.settlements.find((share) => share.party === "driver");
  assert.equal(driverShare?.commissionAmd, 98);
  assert.equal(driverShare?.payoutAmd, 752);
});

test("calculates SRC duty and card gateway fees from platform commission", () => {
  assert.deepEqual(
    calculateOrderFinancials({
      grossFare: 10_000,
      platformCommission: 1_000,
      driverPayout: 8_700,
      merchantCommission: 0,
      merchantPayout: 0,
      paymentMethod: "CASH",
      coinRedemptionAmd: 200,
    }),
    {
      grossFare: 10_000,
      stateDutyFee: 50,
      paymentGatewayFee: 0,
      platformCommission: 1_000,
      netCompanyProfit: 750,
      coinRedemptionAmd: 200,
      driverPayout: 8_700,
      merchantCommission: 0,
      merchantPayout: 0,
    },
  );
  assert.equal(
    calculateOrderFinancials({
      grossFare: 10_000,
      platformCommission: 1_000,
      driverPayout: 8_700,
      merchantCommission: 0,
      merchantPayout: 0,
      paymentMethod: "CARD",
    }).netCompanyProfit,
    945,
  );
});

test("keeps the exact moped delivery tariff in the receipt before total rounding", () => {
  const receipt = calculatePricingReceipt({
    service: "food",
    baseFareAmd: 5_770,
    itemSubtotalAmd: 5_200,
    deliveryFeeAmd: 470,
    serviceFeeAmd: 100,
  });
  assert.equal(receipt.totalAmd, 5_800);
  assert.deepEqual(receipt.lines, [
    { label: "Items", amountAmd: 5_200 },
    { label: "Delivery", amountAmd: 470 },
    { label: "Service fee", amountAmd: 100 },
    { label: "Rounding", amountAmd: 30 },
  ]);
});

test("food checkout arithmetic rounds once and applies every discount", () => {
  const totals = calculateFoodOrderTotals({
    itemSubtotalAmd: 5_200,
    deliveryFeeAmd: 470,
    serviceFeeAmd: 100,
    coinRedemptionAmd: 200,
    welcomeDiscountAmd: 300,
    promoDiscountAmd: 150,
  });
  assert.equal(totals.preDiscountTotalAmd, 5_800);
  assert.equal(totals.totalAmd, 5_150);
  assert.deepEqual(
    calculateFoodOrderTotals({
      itemSubtotalAmd: 1_000,
      deliveryFeeAmd: 0,
      serviceFeeAmd: 0,
    }),
    { preDiscountTotalAmd: 1_000, totalAmd: 1_000 },
  );
});

test("food checkout arithmetic clamps discounts and rejects invalid AMD", () => {
  const totals = calculateFoodOrderTotals({
    itemSubtotalAmd: 1_000,
    deliveryFeeAmd: 100,
    serviceFeeAmd: 0,
    welcomeDiscountAmd: 5_000,
  });
  assert.equal(totals.preDiscountTotalAmd, 1_100);
  assert.equal(totals.totalAmd, 0);
  assert.throws(
    () =>
      calculateFoodOrderTotals({
        itemSubtotalAmd: Number.NaN,
        deliveryFeeAmd: 0,
        serviceFeeAmd: 0,
      }),
    /non-negative integer/,
  );
  assert.throws(
    () =>
      calculateFoodOrderTotals({
        itemSubtotalAmd: 1_000,
        deliveryFeeAmd: -1,
        serviceFeeAmd: 0,
      }),
    /non-negative integer/,
  );
});
