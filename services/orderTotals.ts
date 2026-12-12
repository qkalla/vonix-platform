// Pure, dependency-free money/cart helpers shared by the cart and checkout flows.
// Kept free of React imports so they are unit-testable and reusable.

export type CartLine = { priceAmd: number; quantity: number };

export type FulfillmentMode = "delivery" | "pickup";

export type CheckoutInput = {
  subtotalAmd: number;
  fulfillment: FulfillmentMode;
  deliveryFeeAmd?: number;
  serviceFeeAmd?: number;
  discountAmd?: number;
  tipAmd?: number;
};

export type CheckoutTotals = {
  subtotal: number;
  deliveryFee: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
};

export type BreakdownRow = {
  key: string;
  label: string;
  valueAmd: number;
  muted?: string;
  emphasis?: boolean;
};

export type BreakdownLabels = {
  subtotalLabel: string;
  deliveryLabel: string;
  deliveryFreeLabel: string;
  serviceLabel: string;
  discountLabel: string;
  tipLabel: string;
  totalLabel: string;
};

/** Rounds a money input to a safe, non-negative integer (NaN → 0). */
export function safeAmountAmd(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/**
 * Mirrors the backend `cleanAmd` rounding (ceil to the next 100 AMD) so the
 * client never rejects a valid server quote whose total rounds up. Values that
 * are not finite/positive collapse to 0 instead of leaking NaN into the UI.
 */
export function cleanAmdTotal(value: number | undefined): number {
  const safe = safeAmountAmd(value);
  return Math.ceil(safe / 100) * 100;
}

export function cartSubtotalAmd(lines: CartLine[]): number {
  return lines.reduce(
    (sum, line) => sum + safeAmountAmd(line.priceAmd) * safeAmountAmd(line.quantity),
    0,
  );
}

/** One cart row total including selected add-ons, without NaN propagation. */
export function cartLineTotalAmd(line: {
  priceAmd: number;
  quantity: number;
  addons?: readonly { priceAmd?: number }[] | null;
}): number {
  const addonsTotal = (line.addons ?? []).reduce(
    (sum, addon) => sum + safeAmountAmd(addon?.priceAmd),
    0,
  );
  return (safeAmountAmd(line.priceAmd) + addonsTotal) * safeAmountAmd(line.quantity);
}

export type StoreOrderability = {
  isOpen?: boolean;
  deliversToAddress?: boolean;
};

export type StoreOrderBlockReason = "STORE_CLOSED" | "OUT_OF_DELIVERY_ZONE" | null;

/**
 * Single source of truth for add-to-cart eligibility. Stores outside the
 * customer's delivery area stay browsable, but their basket is blocked until
 * the address changes. Missing flags fall back to deliverable so older cached
 * records keep working.
 */
export function storeOrderBlockReason(
  store: StoreOrderability | null | undefined,
): StoreOrderBlockReason {
  if (!store) return "STORE_CLOSED";
  if (store.isOpen === false) return "STORE_CLOSED";
  if (store.deliversToAddress === false) return "OUT_OF_DELIVERY_ZONE";
  return null;
}

export function canAddToBasket(
  store: StoreOrderability | null | undefined,
): boolean {
  return storeOrderBlockReason(store) === null;
}

export function cartItemCount(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + safeAmountAmd(line.quantity), 0);
}

export function formatItemCount(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return `${safe} ${safe === 1 ? "item" : "items"}`;
}

export function formatAmd(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const sign = safe < 0 ? "-" : "";
  return `${sign}${Math.abs(safe).toLocaleString("en-US")} ֏`;
}

/** Delivery totals. Fees are 0 for self pick-up; tip always adds to the total. */
export function computeCheckoutTotals(input: CheckoutInput): CheckoutTotals {
  const subtotal = safeAmountAmd(input.subtotalAmd);
  const mode = input.fulfillment;
  const deliveryFee = mode === "pickup" ? 0 : safeAmountAmd(input.deliveryFeeAmd);
  const serviceFee = safeAmountAmd(input.serviceFeeAmd);
  const discount = mode === "pickup" ? 0 : safeAmountAmd(input.discountAmd);
  const tip = safeAmountAmd(input.tipAmd);
  const total = Math.max(0, subtotal + deliveryFee + serviceFee - discount + tip);
  return { subtotal, deliveryFee, serviceFee, discount, tip, total };
}

export function breakdownRows(
  totals: CheckoutTotals,
  opts: BreakdownLabels & { fulfillment: FulfillmentMode },
): BreakdownRow[] {
  const rows: BreakdownRow[] = [
    { key: "subtotal", label: opts.subtotalLabel, valueAmd: totals.subtotal },
  ];
  if (opts.fulfillment === "delivery") {
    rows.push({
      key: "delivery",
      label: opts.deliveryLabel,
      valueAmd: totals.deliveryFee,
      muted: totals.deliveryFee === 0 ? opts.deliveryFreeLabel : undefined,
    });
  }
  rows.push({ key: "service", label: opts.serviceLabel, valueAmd: totals.serviceFee });
  if (totals.discount > 0) {
    rows.push({ key: "discount", label: opts.discountLabel, valueAmd: -totals.discount });
  }
  if (totals.tip > 0) {
    rows.push({ key: "tip", label: opts.tipLabel, valueAmd: totals.tip });
  }
  rows.push({ key: "total", label: opts.totalLabel, valueAmd: totals.total, emphasis: true });
  return rows;
}

export type FulfillmentModes = { delivery: boolean; pickup: boolean; preferred: FulfillmentMode };

/** A merchant supports delivery and/or self pick-up. */
export function resolveFulfillmentModes(
  flags?: { supportsDelivery?: boolean; supportsPickup?: boolean } | null,
): FulfillmentModes {
  const delivery = flags?.supportsDelivery !== false;
  const pickup = flags?.supportsPickup !== false;
  if (!delivery && !pickup) return { delivery: true, pickup: false, preferred: "delivery" };
  return { delivery, pickup, preferred: delivery ? "delivery" : "pickup" };
}

export type SpecialInstructionsInput = {
  handoffLabel?: string;
  entrance?: string;
  floor?: string;
  apartment?: string;
  doorCode?: string;
  comment?: string;
};

/**
 * Compose the free-form note that the order payload carries to the courier:
 * handoff preference, entrance/floor/apt/door details and a free comment.
 * Empty pieces are dropped so the backend never receives stray separators.
 */
export function buildSpecialInstructions(input: SpecialInstructionsInput): string {
  const parts: string[] = [];
  const handoff = typeof input.handoffLabel === "string" ? input.handoffLabel.trim() : "";
  if (handoff) parts.push(handoff);
  const place = (
    [
      ["Entrance", input.entrance],
      ["Floor", input.floor],
      ["Apt", input.apartment],
      ["Door code", input.doorCode],
    ] as const
  )
    .map(([label, raw]) => {
      const value = typeof raw === "string" ? raw.trim() : "";
      return value ? `${label}: ${value}` : "";
    })
    .filter(Boolean);
  if (place.length) parts.push(place.join(" · "));
  const comment = typeof input.comment === "string" ? input.comment.trim() : "";
  if (comment) parts.push(comment);
  return parts.join(". ");
}
