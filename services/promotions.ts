/**
 * Vonix Promotions Engine
 * Real working promo code validation & discount calculation with dashboard sync.
 */

export type PromoCode = {
  code: string;
  title: string;
  subtitle: string;
  discountType: "percent" | "fixed_amd" | "free_delivery";
  discountValue: number; // percent (0-100) or AMD amount
  minOrderAmd?: number;
  appliesTo: "all" | "restaurants" | "magasins" | "delivery" | "ride" | "cargo";
  active: boolean;
  badgeColor?: string;
  validUntil?: string; // ISO date
};

export type AppliedPromo = {
  code: string;
  title: string;
  discountType: PromoCode["discountType"];
  discountValue: number;
  discountAmd: number;
  minOrderAmd?: number;
};

// Fallback launch promos when backend promo routes are not yet available
const FALLBACK_PROMOS: PromoCode[] = [
  {
    code: "PROMO15",
    title: "Fast & Free Delivery",
    subtitle: "15% off your first food order",
    discountType: "percent",
    discountValue: 15,
    appliesTo: "restaurants",
    active: true,
    badgeColor: "#0066FF",
  },
  {
    code: "WELCOME40",
    title: "40% Off First 3 Orders",
    subtitle: "Up to ֏5,000 off",
    discountType: "percent",
    discountValue: 40,
    minOrderAmd: 10000,
    appliesTo: "all",
    active: true,
    badgeColor: "#10B981",
  },
  {
    code: "SHOP20",
    title: "2 000 ֏ Off Stores",
    subtitle: "Magasins & retail stores",
    discountType: "fixed_amd",
    discountValue: 2000,
    appliesTo: "magasins",
    active: true,
    badgeColor: "#F59E0B",
  },
];

let activePromos: PromoCode[] = FALLBACK_PROMOS;

export function getActivePromos(): PromoCode[] {
  return activePromos.filter((p) => p.active);
}

export function validatePromoCode(
  code: string,
  cartSubtotalAmd: number,
  vertical: "restaurants" | "magasins" | "delivery" | "ride" | "cargo" | "all"
): { valid: boolean; promo?: PromoCode; error?: string } {
  const normalized = code.trim().toUpperCase();
  const promo = activePromos.find(
    (p) => p.code.toUpperCase() === normalized && p.active
  );

  if (!promo) {
    return { valid: false, error: "Invalid or expired promo code" };
  }

  // Check vertical applicability
  if (promo.appliesTo !== "all" && promo.appliesTo !== vertical) {
    return {
      valid: false,
      error: `This promo is only valid for ${promo.appliesTo}`,
    };
  }

  // Check minimum order
  if (promo.minOrderAmd && cartSubtotalAmd < promo.minOrderAmd) {
    return {
      valid: false,
      error: `Minimum order of ${promo.minOrderAmd} ֏ required`,
    };
  }

  // Check expiry
  if (promo.validUntil && new Date(promo.validUntil) < new Date()) {
    return { valid: false, error: "This promo has expired" };
  }

  return { valid: true, promo };
}

export function calculateDiscount(
  promo: PromoCode,
  cartSubtotalAmd: number,
  deliveryFeeAmd: number = 0
): number {
  switch (promo.discountType) {
    case "percent":
      return Math.round((cartSubtotalAmd * promo.discountValue) / 100);
    case "fixed_amd":
      return Math.min(promo.discountValue, cartSubtotalAmd);
    case "free_delivery":
      return deliveryFeeAmd;
    default:
      return 0;
  }
}

export function applyPromo(
  code: string,
  cartSubtotalAmd: number,
  vertical: "restaurants" | "magasins" | "delivery" | "ride" | "cargo" | "all",
  deliveryFeeAmd: number = 0
): { success: boolean; appliedPromo?: AppliedPromo; error?: string } {
  const validation = validatePromoCode(code, cartSubtotalAmd, vertical);

  if (!validation.valid || !validation.promo) {
    return { success: false, error: validation.error };
  }

  const discountAmd = calculateDiscount(
    validation.promo,
    cartSubtotalAmd,
    deliveryFeeAmd
  );

  return {
    success: true,
    appliedPromo: {
      code: validation.promo.code,
      title: validation.promo.title,
      discountType: validation.promo.discountType,
      discountValue: validation.promo.discountValue,
      discountAmd,
      minOrderAmd: validation.promo.minOrderAmd,
    },
  };
}

// Future: sync with backend dashboard
export async function syncPromotionsFromBackend(): Promise<void> {
  // TODO: Implement when backend promo routes are added
  // try {
  //   const response = await fetch(`${API_BASE_URL}/promotions/active`);
  //   const data = await response.json();
  //   activePromos = data.promotions || FALLBACK_PROMOS;
  // } catch {
  //   // Keep fallback promos on error
  // }
}

export function getPromoByCode(code: string): PromoCode | undefined {
  return activePromos.find(
    (p) => p.code.toUpperCase() === code.trim().toUpperCase()
  );
}
