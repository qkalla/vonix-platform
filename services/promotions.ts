/**
 * Vonix Promotions Engine
 * Real working promo code validation & discount calculation with dashboard sync.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_BASE_URL } from "@/config";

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
    subtitle: "Up to 5 000 ֏ off",
    discountType: "percent",
    discountValue: 40,
    minOrderAmd: 10000,
    appliesTo: "all",
    active: true,
    badgeColor: "#0F172A",
  },
  {
    code: "SHOP20",
    title: "2 000 ֏ Off Stores",
    subtitle: "Shops & markets across Armenia",
    discountType: "fixed_amd",
    discountValue: 2000,
    appliesTo: "magasins",
    active: true,
    badgeColor: "#0066FF",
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

export function getPromoByCode(code: string): PromoCode | undefined {
  return activePromos.find(
    (p) => p.code.toUpperCase() === code.trim().toUpperCase()
  );
}

/* ---------------------------------------------------------------------------
 * Dashboard control contract
 *
 * The company dashboard can push promo campaigns, sponsored-merchant flags and
 * featured banners through optional public endpoints. Everything is validated
 * strictly, cached on-device, and falls back to the launch promos/local
 * defaults — a missing or malformed payload can never break the app or the
 * existing Render API contract.
 * ------------------------------------------------------------------------- */

const PROMOTIONS_ENDPOINT = "/v1/promotions/active";
const APP_CONFIG_ENDPOINT = "/v1/app/config";
const REMOTE_CONFIG_KEY = "vonix.promo.remoteConfig.v1";
const SYNC_TIMEOUT_MS = 8_000;

const APPLIES_TO_VALUES = new Set([
  "all",
  "restaurants",
  "magasins",
  "delivery",
  "ride",
  "cargo",
]);
const DISCOUNT_TYPES = new Set(["percent", "fixed_amd", "free_delivery"]);

export type MerchantOverride = {
  merchantId: string;
  isSponsored?: boolean;
  sponsoredPriority?: number;
};

export type FeaturedBanner = {
  id: string;
  title: string;
  subtitle?: string;
  promoCode?: string;
  imageUrl?: string;
  badgeColor?: string;
  ctaRoute?: string;
};

type RemoteConfig = {
  promos: PromoCode[] | null;
  merchantOverrides: MerchantOverride[];
  banners: FeaturedBanner[];
};

let remoteConfig: RemoteConfig = {
  promos: null,
  merchantOverrides: [],
  banners: [],
};
let remoteConfigHydrated = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPromoCode(value: unknown): value is PromoCode {
  if (!isRecord(value)) return false;
  return (
    text(value.code) &&
    text(value.title) &&
    typeof value.subtitle === "string" &&
    typeof value.discountType === "string" &&
    DISCOUNT_TYPES.has(value.discountType) &&
    finiteNumber(value.discountValue) &&
    value.discountValue >= 0 &&
    (value.minOrderAmd === undefined ||
      (finiteNumber(value.minOrderAmd) && value.minOrderAmd >= 0)) &&
    typeof value.appliesTo === "string" &&
    APPLIES_TO_VALUES.has(value.appliesTo) &&
    typeof value.active === "boolean"
  );
}

function isMerchantOverride(value: unknown): value is MerchantOverride {
  if (!isRecord(value) || !text(value.merchantId)) return false;
  return (
    (value.isSponsored === undefined ||
      typeof value.isSponsored === "boolean") &&
    (value.sponsoredPriority === undefined ||
      (finiteNumber(value.sponsoredPriority) && value.sponsoredPriority >= 0))
  );
}

function isFeaturedBanner(value: unknown): value is FeaturedBanner {
  if (!isRecord(value) || !text(value.id) || !text(value.title)) return false;
  return (
    (value.subtitle === undefined || typeof value.subtitle === "string") &&
    (value.promoCode === undefined || typeof value.promoCode === "string") &&
    (value.imageUrl === undefined || typeof value.imageUrl === "string") &&
    (value.badgeColor === undefined || typeof value.badgeColor === "string") &&
    (value.ctaRoute === undefined || typeof value.ctaRoute === "string")
  );
}

function extractList(payload: unknown, key: string): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (isRecord(payload) && Array.isArray(payload[key])) {
    return payload[key] as unknown[];
  }
  return [];
}

function applyRemoteConfig(config: RemoteConfig): void {
  remoteConfig = config;
  if (config.promos && config.promos.length > 0) {
    activePromos = config.promos;
  }
}

async function persistRemoteConfig(): Promise<void> {
  try {
    await AsyncStorage.setItem(
      REMOTE_CONFIG_KEY,
      JSON.stringify(remoteConfig),
    );
  } catch {
    // Cache is best-effort.
  }
}

async function hydrateRemoteConfig(): Promise<void> {
  if (remoteConfigHydrated) return;
  remoteConfigHydrated = true;
  try {
    const serialized = await AsyncStorage.getItem(REMOTE_CONFIG_KEY);
    if (!serialized) return;
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed)) return;
    applyRemoteConfig({
      promos: Array.isArray(parsed.promos)
        ? parsed.promos.filter(isPromoCode)
        : null,
      merchantOverrides: Array.isArray(parsed.merchantOverrides)
        ? parsed.merchantOverrides.filter(isMerchantOverride)
        : [],
      banners: Array.isArray(parsed.banners)
        ? parsed.banners.filter(isFeaturedBanner)
        : [],
    });
  } catch {
    // Corrupt cache → keep fallbacks.
  }
}

/** Ensures the cached dashboard config is loaded before first use. */
export async function ensureRemoteConfig(): Promise<void> {
  await hydrateRemoteConfig();
}

async function fetchJson(path: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);
  try {
    const response = await fetch(
      `${API_BASE_URL.replace(/\/+$/, "")}${path}`,
      { signal: controller.signal },
    );
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pulls active promo campaigns from the dashboard. Optional endpoint: any
 * failure keeps the current promos (fallback launch offers or last cache).
 */
export async function syncPromotionsFromBackend(): Promise<void> {
  await hydrateRemoteConfig();
  const payload = await fetchJson(PROMOTIONS_ENDPOINT);
  if (payload === null) return;
  const promos = extractList(payload, "promotions")
    .concat(extractList(payload, "promos"))
    .filter(isPromoCode);
  if (!promos.length) return;
  remoteConfig = { ...remoteConfig, promos };
  activePromos = promos;
  await persistRemoteConfig();
}

/**
 * Pulls sponsored-merchant flags and featured banners from the dashboard.
 * Optional endpoint: failures keep the last cached/local values.
 */
export async function syncAppConfigFromBackend(): Promise<void> {
  await hydrateRemoteConfig();
  const payload = await fetchJson(APP_CONFIG_ENDPOINT);
  if (payload === null) return;
  const root = isRecord(payload) && isRecord(payload.config) ? payload.config : payload;
  const promos = extractList(root, "promotions")
    .concat(extractList(root, "promos"))
    .filter(isPromoCode);
  const merchantOverrides = extractList(root, "merchantOverrides")
    .concat(extractList(root, "sponsoredMerchants"))
    .filter(isMerchantOverride);
  const banners = extractList(root, "banners")
    .concat(extractList(root, "featuredBanners"))
    .filter(isFeaturedBanner);
  remoteConfig = {
    promos: promos.length ? promos : remoteConfig.promos,
    merchantOverrides,
    banners,
  };
  if (promos.length) activePromos = promos;
  await persistRemoteConfig();
}

/** Refreshes promos + app config in one call. Never throws. */
export async function refreshDashboardConfig(): Promise<void> {
  await Promise.all([
    syncPromotionsFromBackend(),
    syncAppConfigFromBackend(),
  ]);
}

export function getMerchantOverrides(): MerchantOverride[] {
  return remoteConfig.merchantOverrides;
}

export function getFeaturedBanners(): FeaturedBanner[] {
  return remoteConfig.banners;
}

type SponsoredCapable = {
  id: string;
  isSponsored?: boolean;
  sponsoredRank?: number;
};

/**
 * Merges dashboard sponsored flags into a merchant list and returns a new
 * array sorted with sponsored merchants first (by sponsoredRank, then
 * original order). Organic ordering is preserved for non-sponsored items.
 */
export function applySponsoredConfig<T extends SponsoredCapable>(
  merchants: readonly T[],
): T[] {
  const overrides = new Map(
    remoteConfig.merchantOverrides.map((entry) => [entry.merchantId, entry]),
  );
  const merged = merchants.map((merchant) => {
    const override = overrides.get(merchant.id);
    if (!override) return merchant;
    return {
      ...merchant,
      ...(override.isSponsored !== undefined
        ? { isSponsored: override.isSponsored }
        : {}),
      ...(override.sponsoredPriority !== undefined
        ? { sponsoredRank: override.sponsoredPriority }
        : {}),
    };
  });
  return merged
    .map((merchant, index) => ({ merchant, index }))
    .sort((a, b) => {
      const aSponsored = a.merchant.isSponsored === true;
      const bSponsored = b.merchant.isSponsored === true;
      if (aSponsored !== bSponsored) return aSponsored ? -1 : 1;
      if (aSponsored && bSponsored) {
        const rankDiff =
          (a.merchant.sponsoredRank ?? Number.MAX_SAFE_INTEGER) -
          (b.merchant.sponsoredRank ?? Number.MAX_SAFE_INTEGER);
        if (rankDiff !== 0) return rankDiff;
      }
      return a.index - b.index;
    })
    .map(({ merchant }) => merchant);
}
