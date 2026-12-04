/**
 * Vonix Promotions Engine
 * Real working promo code validation & discount calculation with dashboard sync.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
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

/** App lifecycle controls pushed by the company dashboard via /app/config. */
export type AppLifecycleConfig = {
  maintenanceMode: boolean;
  maintenanceServices: string[];
  maintenanceMessage: string | null;
  testerAllowlist: string[];
  minAppVersion: string | null;
  latestAppVersion: string | null;
  iosStoreUrl: string | null;
  androidStoreUrl: string | null;
  forceUpdate: boolean;
  seasonalTheme: string;
};

const DEFAULT_LIFECYCLE: AppLifecycleConfig = {
  maintenanceMode: false,
  maintenanceServices: [],
  maintenanceMessage: null,
  testerAllowlist: [],
  minAppVersion: null,
  latestAppVersion: null,
  iosStoreUrl: null,
  androidStoreUrl: null,
  forceUpdate: false,
  seasonalTheme: "DEFAULT",
};

export class MaintenanceModeError extends Error {
  readonly code = "MAINTENANCE_MODE";
  constructor(message?: string | null) {
    super(message?.trim() || "This service is temporarily unavailable.");
    this.name = "MaintenanceModeError";
  }
}

export type FeaturedBanner = {
  id: string;
  title: string;
  subtitle?: string;
  promoCode?: string;
  imageUrl?: string;
  badgeColor?: string;
  ctaRoute?: string;
};

export type ActiveCelebration = {
  key: string;
  baseKey: string;
  name: string;
  greeting: string | null;
  particleStyle: string | null;
  accentColor: string | null;
  endsAt: string;
};

export type AppAnnouncement = {
  id: string;
  type: "POPUP" | "BANNER" | "PUSH" | string;
  title: string;
  body: string;
  imageUrl?: string | null;
  ctaLabel?: string | null;
  ctaRoute?: string | null;
  frequencyCap?: number;
};

type RemoteConfig = {
  promos: PromoCode[] | null;
  merchantOverrides: MerchantOverride[];
  banners: FeaturedBanner[];
  appLifecycle: AppLifecycleConfig;
  celebration: ActiveCelebration | null;
  announcements: AppAnnouncement[];
};

let remoteConfig: RemoteConfig = {
  promos: null,
  merchantOverrides: [],
  banners: [],
  appLifecycle: DEFAULT_LIFECYCLE,
  celebration: null,
  announcements: [],
};
let remoteConfigHydrated = false;

type AppConfigListener = () => void;
const appConfigListeners = new Set<AppConfigListener>();

/** Subscribe to remote-config updates (promos, lifecycle, banners). */
export function onAppConfigChange(listener: AppConfigListener): () => void {
  appConfigListeners.add(listener);
  return () => appConfigListeners.delete(listener);
}

function emitAppConfigChange(): void {
  appConfigListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Listener errors must never break config sync.
    }
  });
}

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

function isAppLifecycle(value: unknown): value is AppLifecycleConfig {
  if (!isRecord(value)) return false;
  return (
    typeof value.maintenanceMode === "boolean" &&
    Array.isArray(value.maintenanceServices) &&
    value.maintenanceServices.every((s) => typeof s === "string") &&
    (value.maintenanceMessage === null ||
      value.maintenanceMessage === undefined ||
      typeof value.maintenanceMessage === "string") &&
    Array.isArray(value.testerAllowlist) &&
    value.testerAllowlist.every((s) => typeof s === "string") &&
    (value.minAppVersion === null ||
      value.minAppVersion === undefined ||
      typeof value.minAppVersion === "string") &&
    (value.latestAppVersion === null ||
      value.latestAppVersion === undefined ||
      typeof value.latestAppVersion === "string") &&
    (value.iosStoreUrl === null ||
      value.iosStoreUrl === undefined ||
      typeof value.iosStoreUrl === "string") &&
    (value.androidStoreUrl === null ||
      value.androidStoreUrl === undefined ||
      typeof value.androidStoreUrl === "string") &&
    (value.forceUpdate === undefined ||
      typeof value.forceUpdate === "boolean") &&
    (value.seasonalTheme === undefined ||
      typeof value.seasonalTheme === "string")
  );
}

function parseAppLifecycle(root: Record<string, unknown>): AppLifecycleConfig {
  if (!isAppLifecycle(root)) return DEFAULT_LIFECYCLE;
  return {
    maintenanceMode: root.maintenanceMode,
    maintenanceServices: root.maintenanceServices.filter((s): s is string =>
      typeof s === "string",
    ),
    maintenanceMessage:
      typeof root.maintenanceMessage === "string"
        ? root.maintenanceMessage
        : null,
    testerAllowlist: root.testerAllowlist.filter(
      (s): s is string => typeof s === "string",
    ),
    minAppVersion:
      typeof root.minAppVersion === "string" ? root.minAppVersion : null,
    latestAppVersion:
      typeof root.latestAppVersion === "string" ? root.latestAppVersion : null,
    iosStoreUrl:
      typeof root.iosStoreUrl === "string" ? root.iosStoreUrl : null,
    androidStoreUrl:
      typeof root.androidStoreUrl === "string" ? root.androidStoreUrl : null,
    forceUpdate: root.forceUpdate === true,
    seasonalTheme:
      typeof root.seasonalTheme === "string" && root.seasonalTheme.trim()
        ? root.seasonalTheme
        : "DEFAULT",
  };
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
  emitAppConfigChange();
}

function isCelebration(value: unknown): value is ActiveCelebration {
  return (
    isRecord(value) &&
    text(value.key) &&
    text(value.name) &&
    typeof value.endsAt === "string"
  );
}

function isAnnouncement(value: unknown): value is AppAnnouncement {
  return (
    isRecord(value) &&
    text(value.id) &&
    typeof value.type === "string" &&
    typeof value.title === "string" &&
    typeof value.body === "string"
  );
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
      appLifecycle: isAppLifecycle(parsed.appLifecycle)
        ? parsed.appLifecycle
        : DEFAULT_LIFECYCLE,
      celebration: isCelebration(parsed.celebration)
        ? parsed.celebration
        : null,
      announcements: Array.isArray(parsed.announcements)
        ? parsed.announcements.filter(isAnnouncement)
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
  emitAppConfigChange();
}

/**
 * Pulls sponsored-merchant flags and featured banners from the dashboard.
 * Optional endpoint: failures keep the last cached/local values.
 */
let lastAppConfigSyncAt = 0;
const APP_CONFIG_SYNC_MIN_INTERVAL_MS = 30_000;

export async function syncAppConfigFromBackend(): Promise<void> {
  await hydrateRemoteConfig();
  // The API serves /v1/app/config with max-age=30 + ETag; mirror that window
  // client-side so rapid screen mounts don't refetch identical config.
  if (Date.now() - lastAppConfigSyncAt < APP_CONFIG_SYNC_MIN_INTERVAL_MS) {
    return;
  }
  const payload = await fetchJson(APP_CONFIG_ENDPOINT);
  if (payload === null || !isRecord(payload)) return;
  const root = isRecord(payload.config) ? payload.config : payload;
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
    appLifecycle: parseAppLifecycle(root),
    celebration: isCelebration(root.celebration) ? root.celebration : null,
    announcements: extractList(root, "announcements").filter(isAnnouncement),
  };
  if (promos.length) activePromos = promos;
  lastAppConfigSyncAt = Date.now();
  await persistRemoteConfig();
  emitAppConfigChange();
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

export function getAppLifecycle(): AppLifecycleConfig {
  return remoteConfig.appLifecycle;
}

export function getActiveCelebration(): ActiveCelebration | null {
  return remoteConfig.celebration;
}

export function getAnnouncements(type?: "POPUP" | "BANNER" | "PUSH"): AppAnnouncement[] {
  const list = remoteConfig.announcements;
  return type ? list.filter((a) => a.type === type) : list;
}

export function getSeasonalTheme(): string {
  return remoteConfig.appLifecycle.seasonalTheme || "DEFAULT";
}

/**
 * True when the dashboard has this service (or everything, via the global
 * maintenance flag) under maintenance. Backend enforcement is authoritative;
 * this is the client-side gate so booking UI never fires a doomed request.
 */
export function isServiceUnderMaintenance(service: string): boolean {
  const lifecycle = remoteConfig.appLifecycle;
  return (
    lifecycle.maintenanceMode ||
    lifecycle.maintenanceServices.includes(service)
  );
}

export function assertServiceAvailable(service: string): void {
  if (isServiceUnderMaintenance(service)) {
    throw new MaintenanceModeError(
      remoteConfig.appLifecycle.maintenanceMessage,
    );
  }
}

/** Maps Vonix booking service ids to dashboard maintenance service ids. */
export function maintenanceServiceForBooking(
  service: "taxi" | "moped" | "cargo",
): "ride" | "moped" | "cargo" {
  return service === "taxi" ? "ride" : service;
}

/** Maps a commerce store category to its maintenance service id. */
export function maintenanceServiceForStoreCategory(
  storeCategory?: string | null,
): "food" | "market" | "shop" {
  if (storeCategory === "grocery") return "market";
  if (
    storeCategory === "shop" ||
    storeCategory === "pharmacy" ||
    storeCategory === "beauty"
  ) {
    return "shop";
  }
  return "food";
}

function parseVersionParts(version: string): number[] {
  return version
    .split(".")
    .map((part) => parseInt(part, 10))
    .map((n) => (Number.isFinite(n) ? n : 0));
}

/** Negative when a < b, positive when a > b, 0 when equal. */
export function compareAppVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * True when the dashboard requires this build to update: forceUpdate is on
 * and the installed version is below minAppVersion.
 */
export function isForceUpdateRequired(): boolean {
  const lifecycle = remoteConfig.appLifecycle;
  if (!lifecycle.forceUpdate || !lifecycle.minAppVersion) return false;
  const current = Constants.expoConfig?.version;
  if (typeof current !== "string" || !current.trim()) return false;
  return compareAppVersions(current, lifecycle.minAppVersion) < 0;
}

/** Store listing URL for the current platform, when configured. */
export function getAppStoreUrl(): string | null {
  const lifecycle = remoteConfig.appLifecycle;
  if (Constants.platform?.ios) return lifecycle.iosStoreUrl;
  return lifecycle.androidStoreUrl ?? lifecycle.iosStoreUrl;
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
