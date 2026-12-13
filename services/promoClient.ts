import { api, ApiError } from "@/services/api";

export interface ActivePromo {
  code: string;
  discountType: string;
  discountValue: number;
  maxDiscountAmd?: number;
  minOrderPriceAmd: number;
  validFrom: string;
  validUntil: string;
  isPartnerOverride: boolean;
  commissionOverrideRate: number;
  commissionOverrideExpiresAt: string | null;
  daysLeft: number | null;
}

export interface RedeemResult {
  code: string;
  discountType?: string;
  discountValue?: number;
  minOrderPriceAmd?: number;
  isPartnerOverride?: boolean;
  commissionOverrideExpiresAt?: string | null;
}

/** Fetch the currently active promo for the signed-in user. */
export async function getActivePromo(): Promise<{ active: ActivePromo | null }> {
  const data = await api.get<{ active: ActivePromo | null }>("/v1/promos/active", {
    retryOnUnauthorized: false,
  });
  return data;
}

/** Redeem (bind) a promo code to the signed-in user without creating an order. */
export async function redeemPromoCode(code: string): Promise<RedeemResult> {
  const data = await api.post<RedeemResult>(
    "/v1/promos/redeem",
    { code },
    { authenticated: true, retryOnUnauthorized: false },
  );
  return data;
}
