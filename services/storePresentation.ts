import { formatRatingDisplay } from "@/components/commerce/StoreMedia";

/**
 * Rating is only ever shown once the store has enough reviews to be honest —
 * mirrors the "0.0 ★" ban: `formatRatingDisplay` returns null below 5 ratings.
 */
export function storeRatingLabel(store: {
  rating?: number | null;
  ratingCount?: number | null;
}): string | null {
  return formatRatingDisplay(store.rating, store.ratingCount);
}

const BRAND_TINTS = [
  "#2563EB",
  "#7C3AED",
  "#DB2777",
  "#EA580C",
  "#059669",
  "#0891B2",
] as const;

/**
 * Deterministic brand tint for grocery/boutique storefront heroes. There is no
 * merchant brandColor field in the catalog contract, so the tint is derived
 * from the store id — stable across renders and locales.
 */
export function storeBrandTint(storeId: string): string {
  let hash = 0;
  for (let i = 0; i < storeId.length; i += 1) {
    hash = (hash * 31 + storeId.charCodeAt(i)) >>> 0;
  }
  return BRAND_TINTS[hash % BRAND_TINTS.length];
}

export function isBrandHeroStore(store: {
  category?: string;
  retailCategory?: string | null;
}): boolean {
  return (
    store.category === "grocery" || Boolean(store.retailCategory)
  );
}
