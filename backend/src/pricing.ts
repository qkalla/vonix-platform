export type PricingService = "ride" | "moped" | "cargo" | "food";
export type SettlementParty = "driver" | "merchant" | "vonix";

export type ReceiptLine = {
  label: string;
  amountAmd: number;
};

export function publicReceiptLines(value: unknown): ReceiptLine[] {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    !("lines" in value) ||
    !Array.isArray(value.lines)
  ) {
    return [];
  }
  return value.lines.flatMap((line) => {
    if (
      typeof line !== "object" ||
      line === null ||
      Array.isArray(line) ||
      !("label" in line) ||
      typeof line.label !== "string" ||
      !("amountAmd" in line) ||
      typeof line.amountAmd !== "number" ||
      !Number.isSafeInteger(line.amountAmd)
    ) {
      return [];
    }
    return [{ label: line.label, amountAmd: line.amountAmd }];
  });
}

export type SettlementShare = {
  party: SettlementParty;
  grossAmd: number;
  commissionAmd: number;
  payoutAmd: number;
};

export type DeferredCancellationFeeAllocation = {
  feeId: string;
  cancelledOrderId: string;
  customerAccountId: string;
  driverAccountId: string;
  driverAllocationAmd: number;
  platformAccountId: string;
  platformAllocationAmd: number;
};

export type PricingReceipt = {
  currency: "AMD";
  totalAmd: number;
  commissionAmd: number;
  platformEarningsAmd: number;
  driverPayoutAmd: number;
  merchantPayoutAmd: number;
  roundingAdjustmentAmd: number;
  lines: ReceiptLine[];
  settlements: SettlementShare[];
  deferredCancellationFeeAmd: number;
  cancellationFeeDriverAllocationAmd: number;
  cancellationFeePlatformAllocationAmd: number;
  deferredCancellationFeeAllocations: DeferredCancellationFeeAllocation[];
};

export function isPricingReceipt(value: unknown): value is PricingReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = value as Partial<PricingReceipt>;
  return receipt.currency === "AMD" &&
    Number.isSafeInteger(receipt.totalAmd) &&
    Number.isSafeInteger(receipt.commissionAmd) &&
    Number.isSafeInteger(receipt.platformEarningsAmd) &&
    Number.isSafeInteger(receipt.driverPayoutAmd) &&
    Number.isSafeInteger(receipt.merchantPayoutAmd) &&
    Number.isSafeInteger(receipt.roundingAdjustmentAmd) &&
    Number.isSafeInteger(receipt.deferredCancellationFeeAmd) &&
    Number.isSafeInteger(receipt.cancellationFeeDriverAllocationAmd) &&
    Number.isSafeInteger(receipt.cancellationFeePlatformAllocationAmd) &&
    Array.isArray(receipt.lines) &&
    receipt.lines.every((line) =>
      typeof line === "object" &&
      line !== null &&
      typeof line.label === "string" &&
      Number.isSafeInteger(line.amountAmd)
    ) &&
    Array.isArray(receipt.settlements) &&
    receipt.settlements.every((share) =>
      typeof share === "object" &&
      share !== null &&
      ["driver", "merchant", "vonix"].includes(share.party) &&
      Number.isSafeInteger(share.grossAmd) &&
      Number.isSafeInteger(share.commissionAmd) &&
      Number.isSafeInteger(share.payoutAmd)
    ) &&
    Array.isArray(receipt.deferredCancellationFeeAllocations);
}

export const DEFAULT_PLATFORM_COMMISSION_RATE = 0.1;
export const RIDE_PLATFORM_COMMISSION_RATE = 0.13;
export const MOPED_PLATFORM_COMMISSION_RATE = 0.14;
export const MERCHANT_COMMISSION_RATE = 0.16;
export const CASH_SRC_DUTY_RATE = 0.05;
export const CARD_SRC_DUTY_RATE = 0.04;
export const CARD_GATEWAY_FEE_RATE = 0.015;

export function applyVonixCoinRedemption(
  receipt: PricingReceipt,
  coinRedemptionAmd: number,
): PricingReceipt {
  validateAmd(coinRedemptionAmd, "Vonix Coin redemption");
  if (coinRedemptionAmd > receipt.totalAmd) {
    throw new Error("Vonix Coin redemption cannot exceed the order total.");
  }
  if (coinRedemptionAmd === 0) return receipt;
  const platformEarningsAmd = receipt.platformEarningsAmd - coinRedemptionAmd;
  return {
    ...receipt,
    totalAmd: receipt.totalAmd - coinRedemptionAmd,
    platformEarningsAmd,
    lines: [
      ...receipt.lines,
      { label: "Vonix Coins", amountAmd: -coinRedemptionAmd },
    ],
    settlements: receipt.settlements.map((share) =>
      share.party === "vonix"
        ? {
            ...share,
            grossAmd: share.grossAmd - coinRedemptionAmd,
            payoutAmd: share.payoutAmd - coinRedemptionAmd,
          }
        : share,
    ),
  };
}

export function applyWelcomeDiscount(
  receipt: PricingReceipt,
  welcomeDiscountAmd: number,
): PricingReceipt {
  validateAmd(welcomeDiscountAmd, "Welcome discount");
  if (welcomeDiscountAmd > receipt.totalAmd) {
    throw new Error("Welcome discount cannot exceed the order total.");
  }
  if (welcomeDiscountAmd === 0) return receipt;
  return {
    ...receipt,
    totalAmd: receipt.totalAmd - welcomeDiscountAmd,
    platformEarningsAmd: receipt.platformEarningsAmd - welcomeDiscountAmd,
    lines: [
      ...receipt.lines,
      { label: "Welcome offer", amountAmd: -welcomeDiscountAmd },
    ],
    settlements: receipt.settlements.map((share) =>
      share.party === "vonix"
        ? {
            ...share,
            grossAmd: share.grossAmd - welcomeDiscountAmd,
            payoutAmd: share.payoutAmd - welcomeDiscountAmd,
          }
        : share,
    ),
  };
}

export function calculateOrderFinancials(input: {
  grossFare: number;
  platformCommission: number;
  driverPayout: number;
  merchantCommission: number;
  merchantPayout: number;
  paymentMethod: "CASH" | "CARD" | "WALLET";
  coinRedemptionAmd?: number;
  welcomeDiscountAmd?: number;
}) {
  for (const [label, amount] of [
    ["Gross fare", input.grossFare],
    ["Platform commission", input.platformCommission],
    ["Driver payout", input.driverPayout],
    ["Merchant commission", input.merchantCommission],
    ["Merchant payout", input.merchantPayout],
    ["Welcome discount", input.welcomeDiscountAmd ?? 0],
  ] as const) {
    validateAmd(amount, label);
  }
  const isCard = input.paymentMethod !== "CASH";
  const stateDutyFee = Math.round(
    input.platformCommission *
      (isCard ? CARD_SRC_DUTY_RATE : CASH_SRC_DUTY_RATE),
  );
  const paymentGatewayFee = isCard
    ? Math.round(input.platformCommission * CARD_GATEWAY_FEE_RATE)
    : 0;
  return {
    grossFare: input.grossFare,
    stateDutyFee,
    paymentGatewayFee,
    platformCommission: input.platformCommission,
    netCompanyProfit:
      input.platformCommission - stateDutyFee - paymentGatewayFee -
      (input.coinRedemptionAmd ?? 0) -
      (input.welcomeDiscountAmd ?? 0),
    coinRedemptionAmd: input.coinRedemptionAmd ?? 0,
    driverPayout: input.driverPayout,
    merchantCommission: input.merchantCommission,
    merchantPayout: input.merchantPayout,
  };
}
export const MAX_SURGE_MULTIPLIER = 1.25;
/**
 * Hard, configurable surge ceiling for traffic-aware dynamic pricing. The spec
 * requires short 2 km rides stay affordable while remaining driver-profitable,
 * so no surge may ever exceed 1.45x. This is the single source of truth — every
 * surge multiplier (zone engine, weather/demand combine) is clamped to it.
 */
export const STRICT_SURGE_CEILING = 1.45;

/** Clamp any surge multiplier into [1, STRICT_SURGE_CEILING]. */
export function clampStrictSurge(multiplier: number): number {
  if (!Number.isFinite(multiplier)) return 1;
  return Math.min(STRICT_SURGE_CEILING, Math.max(1, multiplier));
}
const RIDE_FREE_WAIT_MINUTES = 4;
const RIDE_WAIT_AMD_PER_MINUTE = 40;
const CARGO_FREE_DROPOFF_WAIT_MINUTES = 10;
const CARGO_DROPOFF_WAIT_AMD_PER_MINUTE = 100;

export function cleanAmd(amountAmd: number): number {
  if (!Number.isFinite(amountAmd) || amountAmd < 0 || amountAmd > Number.MAX_SAFE_INTEGER) {
    throw new Error("AMD amount must be a non-negative safe number.");
  }
  const roundedAmountAmd = Math.ceil(amountAmd / 100) * 100;
  if (!Number.isSafeInteger(roundedAmountAmd)) {
    throw new Error("Rounded AMD amount exceeds the safe integer range.");
  }
  return roundedAmountAmd;
}

/**
 * Canonical food/market checkout arithmetic. The server is the only pricing
 * authority: subtotal (menu + selected options), delivery, service fee and
 * every discount are combined in integer AMD, rounded up once to a clean 100,
 * and clamped so the payable total can never go negative.
 */
export function calculateFoodOrderTotals(input: {
  itemSubtotalAmd: number;
  deliveryFeeAmd: number;
  serviceFeeAmd: number;
  coinRedemptionAmd?: number;
  welcomeDiscountAmd?: number;
  promoDiscountAmd?: number;
}): { preDiscountTotalAmd: number; totalAmd: number } {
  const itemSubtotalAmd = validateAmd(input.itemSubtotalAmd, "Item subtotal");
  const deliveryFeeAmd = validateAmd(input.deliveryFeeAmd, "Delivery fee");
  const serviceFeeAmd = validateAmd(input.serviceFeeAmd, "Service fee");
  const coinRedemptionAmd = validateAmd(
    input.coinRedemptionAmd ?? 0,
    "Coin redemption",
  );
  const welcomeDiscountAmd = validateAmd(
    input.welcomeDiscountAmd ?? 0,
    "Welcome discount",
  );
  const promoDiscountAmd = validateAmd(
    input.promoDiscountAmd ?? 0,
    "Promo discount",
  );
  const preDiscountTotalAmd = cleanAmd(
    itemSubtotalAmd + deliveryFeeAmd + serviceFeeAmd,
  );
  const totalAmd = Math.max(
    0,
    preDiscountTotalAmd -
      coinRedemptionAmd -
      welcomeDiscountAmd -
      promoDiscountAmd,
  );
  if (!Number.isSafeInteger(totalAmd)) {
    throw new Error("Food order total exceeds the safe integer range.");
  }
  return { preDiscountTotalAmd, totalAmd };
}

export function capSurgeMultiplier(
  weatherMultiplier: number,
  demandMultiplier: number,
): number {
  if (
    !Number.isFinite(weatherMultiplier) ||
    weatherMultiplier < 1 ||
    !Number.isFinite(demandMultiplier) ||
    demandMultiplier < 1
  ) {
    throw new Error("Surge factors must be finite multipliers of at least 1.");
  }
  return Math.min(MAX_SURGE_MULTIPLIER, weatherMultiplier * demandMultiplier);
}

function validateDuration(seconds: number, label: string): number {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error(`${label} must be a non-negative finite duration.`);
  }
  return seconds;
}

function chargedMinutes(seconds: number, freeMinutes: number): number {
  return Math.ceil(Math.max(0, seconds - freeMinutes * 60) / 60);
}

export function calculateWaitingCharge(input: {
  service: PricingService;
  pickupWaitSeconds?: number;
  dropoffWaitSeconds?: number;
}): number {
  const pickupWaitSeconds = validateDuration(input.pickupWaitSeconds ?? 0, "Pickup wait");
  const dropoffWaitSeconds = validateDuration(input.dropoffWaitSeconds ?? 0, "Drop-off wait");
  if (input.service === "ride") {
    return chargedMinutes(pickupWaitSeconds, RIDE_FREE_WAIT_MINUTES) *
      RIDE_WAIT_AMD_PER_MINUTE;
  }
  if (input.service === "cargo") {
    return chargedMinutes(dropoffWaitSeconds, CARGO_FREE_DROPOFF_WAIT_MINUTES) *
      CARGO_DROPOFF_WAIT_AMD_PER_MINUTE;
  }
  return 0;
}

function providerShare(
  party: Exclude<SettlementParty, "vonix">,
  grossAmd: number,
  commissionableAmd: number,
  commissionRate: number,
): SettlementShare {
  const commissionAmd = Math.round(commissionableAmd * commissionRate);
  return {
    party,
    grossAmd,
    commissionAmd,
    payoutAmd: calculateProviderPayoutAmd({
      grossAmd,
      commissionableAmd,
      commissionRate,
    }),
  };
}

export function calculateProviderPayoutAmd(input: {
  grossAmd: number;
  commissionableAmd: number;
  commissionRate: number;
}): number {
  validateAmd(input.grossAmd, "Provider gross amount");
  validateAmd(input.commissionableAmd, "Provider commissionable amount");
  if (
    !Number.isFinite(input.commissionRate) ||
    input.commissionRate < 0 ||
    input.commissionRate > 1
  ) {
    throw new Error("Provider commission rate must be between 0 and 1.");
  }
  if (input.commissionableAmd > input.grossAmd) {
    throw new Error("Provider commissionable amount cannot exceed gross amount.");
  }
  return input.grossAmd -
    Math.round(input.commissionableAmd * input.commissionRate);
}

function validateAmd(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer AMD amount.`);
  }
  return value;
}

export function calculatePricingReceipt(input: {
  service: PricingService;
  baseFareAmd: number;
  waitingChargeAmd?: number;
  itemSubtotalAmd?: number;
  deliveryFeeAmd?: number;
  serviceFeeAmd?: number;
  driverTipAmd?: number;
  driverCommissionRate?: number;
  driverCommissionableAmd?: number;
  merchantCommissionRate?: number;
}): PricingReceipt {
  const baseFareAmd = validateAmd(input.baseFareAmd, "Base fare");
  const waitingChargeAmd = validateAmd(input.waitingChargeAmd ?? 0, "Waiting charge");
  const driverTipAmd = validateAmd(input.driverTipAmd ?? 0, "Driver tip");
  const defaultDriverCommissionRate =
    input.service === "ride"
      ? RIDE_PLATFORM_COMMISSION_RATE
      : input.service === "moped" || input.service === "food"
        ? MOPED_PLATFORM_COMMISSION_RATE
        : DEFAULT_PLATFORM_COMMISSION_RATE;
  const driverCommissionRate =
    input.driverCommissionRate ?? defaultDriverCommissionRate;
  const merchantCommissionRate =
    input.merchantCommissionRate ?? MERCHANT_COMMISSION_RATE;
  for (const [label, rate] of [
    ["Driver commission", driverCommissionRate],
    ["Merchant commission", merchantCommissionRate],
  ] as const) {
    if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
      throw new Error(`${label} rate must be between 0 and 1.`);
    }
  }
  const lines: ReceiptLine[] = [];
  let totalBeforeRounding: number;
  let driverGrossAmd = 0;
  let merchantGrossAmd = 0;

  if (input.service === "food") {
    const itemSubtotalAmd = validateAmd(input.itemSubtotalAmd ?? 0, "Item subtotal");
    const deliveryFeeAmd = validateAmd(input.deliveryFeeAmd ?? 0, "Delivery fee");
    const serviceFeeAmd = validateAmd(input.serviceFeeAmd ?? 0, "Service fee");
    merchantGrossAmd = itemSubtotalAmd;
    driverGrossAmd = deliveryFeeAmd + waitingChargeAmd;
    totalBeforeRounding =
      itemSubtotalAmd + deliveryFeeAmd + serviceFeeAmd + waitingChargeAmd +
      driverTipAmd;
    lines.push(
      { label: "Items", amountAmd: itemSubtotalAmd },
      { label: "Delivery", amountAmd: deliveryFeeAmd },
      { label: "Service fee", amountAmd: serviceFeeAmd },
    );
    if (waitingChargeAmd > 0) {
      lines.push({ label: "Waiting", amountAmd: waitingChargeAmd });
    }
  } else {
    driverGrossAmd = baseFareAmd + waitingChargeAmd;
    totalBeforeRounding = driverGrossAmd + driverTipAmd;
    lines.push({
      label: input.service === "ride" ? "Ride fare" : "Delivery fare",
      amountAmd: baseFareAmd,
    });
    if (waitingChargeAmd > 0) {
      lines.push({ label: "Waiting", amountAmd: waitingChargeAmd });
    }
  }

  const totalAmd = cleanAmd(totalBeforeRounding);
  const roundingAdjustmentAmd = totalAmd - totalBeforeRounding;
  const settlements: SettlementShare[] = [];
  if (merchantGrossAmd > 0) {
    settlements.push(
      providerShare(
        "merchant",
        merchantGrossAmd,
        merchantGrossAmd,
        merchantCommissionRate,
      ),
    );
  }
  if (driverGrossAmd > 0 || driverTipAmd > 0) {
    settlements.push(
      providerShare(
        "driver",
        driverGrossAmd + driverTipAmd,
        input.driverCommissionableAmd ?? driverGrossAmd,
        driverCommissionRate,
      ),
    );
  }
  const commissionAmd = settlements.reduce(
    (total, share) => total + share.commissionAmd,
    0,
  );
  const driverPayoutAmd = settlements
    .filter((share) => share.party === "driver")
    .reduce((total, share) => total + share.payoutAmd, 0);
  const merchantPayoutAmd = settlements
    .filter((share) => share.party === "merchant")
    .reduce((total, share) => total + share.payoutAmd, 0);
  const platformEarningsAmd =
    totalAmd - driverPayoutAmd - merchantPayoutAmd;
  settlements.push({
    party: "vonix",
    grossAmd: platformEarningsAmd,
    commissionAmd: 0,
    payoutAmd: platformEarningsAmd,
  });
  if (roundingAdjustmentAmd !== 0) {
    lines.push({ label: "Rounding", amountAmd: roundingAdjustmentAmd });
  }

  return {
    currency: "AMD",
    totalAmd,
    commissionAmd,
    platformEarningsAmd,
    driverPayoutAmd,
    merchantPayoutAmd,
    roundingAdjustmentAmd,
    lines,
    settlements,
    deferredCancellationFeeAmd: 0,
    cancellationFeeDriverAllocationAmd: 0,
    cancellationFeePlatformAllocationAmd: 0,
    deferredCancellationFeeAllocations: [],
  };
}

export function attachDeferredCancellationFees(
  receipt: PricingReceipt,
  allocations: DeferredCancellationFeeAllocation[],
): PricingReceipt {
  const deferredCancellationFeeAmd = allocations.reduce(
    (total, allocation) =>
      total + allocation.driverAllocationAmd + allocation.platformAllocationAmd,
    0,
  );
  if (deferredCancellationFeeAmd === 0) return receipt;
  const cancellationFeeDriverAllocationAmd = allocations.reduce(
    (total, allocation) => total + allocation.driverAllocationAmd,
    0,
  );
  const cancellationFeePlatformAllocationAmd = allocations.reduce(
    (total, allocation) => total + allocation.platformAllocationAmd,
    0,
  );
  if (
    cancellationFeeDriverAllocationAmd +
      cancellationFeePlatformAllocationAmd !== deferredCancellationFeeAmd
  ) {
    throw new Error("Deferred cancellation fee allocations do not balance.");
  }
  return {
    ...receipt,
    totalAmd: receipt.totalAmd + deferredCancellationFeeAmd,
    lines: [
      ...receipt.lines,
      { label: "Deferred cancellation fee", amountAmd: deferredCancellationFeeAmd },
    ],
    deferredCancellationFeeAmd,
    cancellationFeeDriverAllocationAmd,
    cancellationFeePlatformAllocationAmd,
    deferredCancellationFeeAllocations: allocations,
  };
}
