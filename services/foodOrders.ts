import { API_BASE_URL } from "@/config";
import * as FileSystem from "expo-file-system/legacy";
import { api } from "@/services/api";
import { getLastCampaignClick } from "@/services/announcements";
import { AuthRequiredError, requireSignIn } from "@/services/authGuard";
import { assertServiceAvailable } from "@/services/promotions";
import { cleanAmdTotal } from "@/services/orderTotals";
import type { AppLanguage } from "@/services/language";
import type { DynamicGeoPoint } from "@/type";

export type FoodDataSource =
  | "network"
  | "offline_cache";
export type FoodCatalogResult = {
  restaurants: FoodRestaurant[];
  source: FoodDataSource;
};
export type FoodMenuResult = {
  items: FoodMenuItem[];
  source: FoodDataSource;
};

export type FoodRestaurant = {
  id: string;
  name: string;
  town: string;
  region: string;
  category: "restaurant" | "grocery";
  /** Merchant vertical: grocery or any of the 15 shop verticals. */
  retailCategory?: RetailCategoryId;
  address?: string;
  photoUrl?: string;
  photoAsset?: number;
  /** Merchant-uploaded 16:9 cover banner from the store profile. */
  coverImageUrl?: string;
  isSponsored?: boolean;
  /** Active SPONSORED_TOP_RESULT campaign driving the #1 pin, if any. */
  sponsoredCampaignId?: string;
  /** Dashboard-controlled sponsored ordering (lower = shown earlier). */
  sponsoredRank?: number;
  /** Active OPS pin; expired pins are normalized to false by the API. */
  isPinned?: boolean;
  /** Emerald promo badge (e.g. "-20%") shown on cards; only set when the
   * merchant/catalog actually advertises an offer. */
  promoBadge?: string;
  rating: number;
  ratingCount?: number;
  deliveryMinutes?: number;
  minimumOrderAmd: number;
  deliveryFeeAmd?: number;
  freeDeliveryThresholdAmd?: number;
  isOpen?: boolean;
  opensAt?: string;
  /** Human-readable local opening time, e.g. "Opens today at 09:00". Never ISO. */
  opensAtLocalFormatted?: string | null;
  /** Whether the store delivers to the caller's selected address (branch polygon/radius). */
  deliversToAddress?: boolean;
  /** When not deliverable, the blocking reason. */
  deliveryBlockedReason?: "OUT_OF_DELIVERY_ZONE" | "STORE_CLOSED" | null;
  closesAt?: string;
  cuisineTags?: string[];
  distanceMeters?: number;
  nearestBranch?: {
    id: string | null;
    name: string;
    address: string;
    district?: string | null;
    openNow?: boolean;
    opensAt?: string | null;
    isFallback?: boolean;
    location: DynamicGeoPoint;
  };
  /** All active branches with live open status for the branch switcher. */
  fulfillingBranches?: {
    id: string;
    name: string;
    district?: string | null;
    openNow: boolean;
    opensAt?: string | null;
  }[];
};

export type FoodOrganizationInfo = {
  id: string;
  name: string;
  category: "FOOD" | "GROCERY" | "PHARMACY" | "SHOP" | "BEAUTY";
  ownerName: string | null;
  taxId: string | null;
  address: string;
  branches: { id: string; name: string; address: string }[];
  phone: string | null;
  email: string | null;
  shopActivity: string | null;
};

export type FoodAddon = {
  id: string;
  label: string;
  priceAmd: number;
};

export type FoodOptionGroup = {
  id: string;
  label: string;
  required: boolean;
  minSelections: number;
  maxSelections: number;
  options: FoodAddon[];
};

export type FoodMenuItem = {
  id: string;
  sectionName?: string;
  sectionIconUrl?: string;
  name: string;
  description: string;
  /** Optional spec subtitle shown under the name: "500 g", "256 GB", "400mg · 20 tabs". */
  unitLabel?: string;
  brand?: string;
  popular?: boolean;
  isNew?: boolean;
  isSpicy?: boolean;
  isVegan?: boolean;
  soldOut?: boolean;
  photoUrl?: string;
  photoAsset?: number;
  priceAmd: number;
  requiresPrescription: boolean;
  optionGroups: FoodOptionGroup[];
};

export type FoodOrderLine = {
  menuItemId: string;
  quantity: number;
  selectedAddons: { groupId: string; optionIds: string[] }[];
};

export type FoodOrderStatus =
  | "placed"
  | "confirmed"
  | "preparing"
  | "picked_up"
  | "delivering"
  | "delivered"
  | "cancelled"
  | "failed";

export type FoodOrderItem = {
  id?: string;
  name: string;
  quantity: number;
  unitPriceAmd: number;
  availability?: "AVAILABLE" | "OUT_OF_STOCK";
};

export type FoodReceiptLine = {
  label: string;
  amountAmd: number;
};

export type FoodStoreCategory =
  | "restaurant"
  | "grocery"
  | "shop"
  | "pharmacy"
  | "beauty";
/** Every merchant vertical we accept from live + cached responses. */
const RETAIL_CATEGORY_IDS = [
  "grocery",
  "shop",
  "pharmacy",
  "beauty",
  "electronics",
  "flowers",
  "fashion",
  "shoes",
  "bakery",
  "home",
  "gifts",
  "pet",
  "pets",
  "kids",
  "toys",
  "sports",
  "books",
  "jewelry",
  "convenience",
] as const;
export type RetailCategoryId = (typeof RETAIL_CATEGORY_IDS)[number];
function toRetailCategoryId(value: unknown): RetailCategoryId | undefined {
  return typeof value === "string" &&
    (RETAIL_CATEGORY_IDS as readonly string[]).includes(value)
    ? (value as RetailCategoryId)
    : undefined;
}
export type CourierServiceType = "taxi" | "moped" | "cargo";

export function foodOrderStatusTranslationKey(
  status: FoodOrderStatus,
  storeCategory?: FoodStoreCategory,
): string {
  if (
    (status === "confirmed" || status === "preparing") &&
    storeCategory &&
    storeCategory !== "restaurant"
  ) {
    return `food.status.${status}.${storeCategory}`;
  }
  return `food.status.${status}`;
}

export const FOOD_ORDER_CANCELLATION_WINDOW_MS = 60_000;

export function canCancelFoodOrder(
  order: Pick<FoodOrder, "status" | "createdAt">,
  nowMs: number,
): boolean {
  if (order.status === "confirmed" || order.status === "preparing") return true;
  if (order.status !== "placed" || !order.createdAt) return false;
  const createdAtMs = Date.parse(order.createdAt);
  return Number.isFinite(createdAtMs) &&
    nowMs >= createdAtMs &&
    nowMs - createdAtMs < FOOD_ORDER_CANCELLATION_WINDOW_MS;
}

export function foodOrderTimelineTranslationKey(
  stage: number,
  storeCategory?: FoodStoreCategory,
): string | undefined {
  if (!storeCategory || storeCategory === "restaurant") return undefined;
  if (stage === 1) return `food.timeline.preparing.${storeCategory}`;
  if (stage === 2) return `food.timeline.toStore.${storeCategory}`;
  return undefined;
}

export type CourierProfile = {
  fullName: string;
  rating: number;
  phone?: string | null;
  vehicleType?: string | null;
  vehicleMake?: string | null;
  vehicleModel?: string | null;
  vehicleYear?: number | null;
  vehicleColor?: string | null;
  vehicleMakeModel?: string | null;
  plateNumber?: string | null;
  vehicleRegistration?: string | null;
};

export type FiscalReceiptSummary = {
  kind: "CASH_SUMMARY" | "ELECTRONIC_RECEIPT";
  receiptReference: string;
  currency: "AMD";
  issuedAt: string;
  externalProvider: "INTERNAL_SUMMARY";
  platformCommissionAmd: number;
  stateDutyBaseAmd: number;
  stateDutyFeeAmd: number;
  notice: string;
  /** e-HDM fiscal receipt data (SRC-issued). */
  ehdmIssued?: boolean;
  ehdmReceiptNumber?: string;
  qrData?: string;
};

export type FoodOrder = {
  id: string;
  orderNumber?: string;
  createdAt?: string;
  status: FoodOrderStatus;
  isOnHold?: boolean;
  notes?: string;
  restaurantName: string;
  merchantPhone?: string;
  merchantImageUrl?: string;
  storeCategory?: FoodStoreCategory;
  serviceType?: CourierServiceType;
  deliveryAddress: string;
  totalAmd: number;
  updatedAt: string;
  trackingMessage?: string;
  etaAt?: string;
  routeProgress?: number;
  courierPhone?: string;
  courierProfile?: CourierProfile;
  receiptLines?: FoodReceiptLine[];
  pendingRefundAmd?: number;
  fiscalReceipt?: FiscalReceiptSummary;
  courierHeadingDeg?: number;
  pickupLocation?: DynamicGeoPoint;
  dropoffLocation?: DynamicGeoPoint;
  courierLocation?: DynamicGeoPoint;
  trackingStage?: number;
  items?: FoodOrderItem[];
};

export function isStandaloneServiceOrder(
  order: Pick<FoodOrder, "serviceType" | "storeCategory">,
): boolean {
  return order.storeCategory === undefined && Boolean(order.serviceType);
}

export type FoodCheckoutQuote = {
  quoteId: string;
  itemSubtotalAmd: number;
  deliveryFeeAmd: number;
  deliveryDistanceMeters: number;
  deliveryDistanceKm: number;
  deliveryZoneName: string;
  deliveryEtaMinutes: number;
  minimumOrderAmd: number;
  meetsMinimumOrder: boolean;
  currency: "AMD";
  requiresAddressSelection: boolean;
  resolvedDeliveryAddress: string;
  surge: {
    zone: string;
    baseFeeAmd: number;
    weatherCondition: string;
    weatherSurchargeAmd: number;
    demandMultiplier: number;
    totalMultiplier: number;
  };
  serviceFeeAmd: number;
  totalAmd: number;
  promoDiscountAmd: number;
  promoCode?: string;
  availability?: {
    openNow: boolean;
    opensAt: string | null;
    opensAtLabel: string | null;
    reason: string;
  };
  fulfillingBranch?: {
    id: string | null;
    name: string | null;
    district: string | null;
    openNow: boolean;
    opensAt: string | null;
    isFallback: boolean;
  };
  coinRedemptionAmd: number;
  maxCoinRedemptionAmd: number;
  welcomeDiscountAmd: number;
  expiresAt: string;
  expiresInSeconds: number;
  receivedAtMs: number;
};

const foodCacheDirectory = FileSystem.documentDirectory
  ? `${FileSystem.documentDirectory}vonix-food-cache/`
  : null;

function foodCachePath(key: string): string | null {
  return foodCacheDirectory
    ? `${foodCacheDirectory}${encodeURIComponent(key)}.json`
    : null;
}

async function readCachedFood<T>(
  key: string,
  parse: (value: unknown) => T,
): Promise<T | null> {
  const path = foodCachePath(key);
  if (!path) return null;
  try {
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    return parse(JSON.parse(await FileSystem.readAsStringAsync(path)));
  } catch (cause) {
    console.warn("Could not read the cached Vonix food data.", cause);
    return null;
  }
}

async function writeCachedFood(key: string, value: unknown): Promise<void> {
  if (!foodCacheDirectory) return;
  try {
    await FileSystem.makeDirectoryAsync(foodCacheDirectory, {
      intermediates: true,
    });
    const path = foodCachePath(key);
    if (path) await FileSystem.writeAsStringAsync(path, JSON.stringify(value));
  } catch (cause) {
    console.warn("Could not save Vonix food data for offline browsing.", cause);
  }
}

/**
 * Drops every cached restaurant/menu payload so the next read refetches
 * live neondb data — used by the foreground lifecycle refresher to keep
 * prices, branch availability and opening hours fresh after backgrounding.
 */
export async function invalidateFoodCache(): Promise<void> {
  if (!foodCacheDirectory) return;
  try {
    const info = await FileSystem.getInfoAsync(foodCacheDirectory);
    if (!info.exists) return;
    const entries = await FileSystem.readDirectoryAsync(foodCacheDirectory);
    await Promise.allSettled(
      entries.map((entry) =>
        FileSystem.deleteAsync(`${foodCacheDirectory}${entry}`, {
          idempotent: true,
        }),
      ),
    );
  } catch {
    // Cache invalidation is best-effort.
  }
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Food service returned invalid ${field}.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function amount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : 0;
}

/** Image URLs are decorative: a malformed or non-HTTPS value must degrade to
 *  the local fallback icon, never reject the whole store record. */
function optionalImageUrl(value: unknown): string | undefined {
  try {
    return imageUrl(value);
  } catch {
    return undefined;
  }
}

function imageUrl(value: unknown): string {
  if (!text(value)) throw new Error("Food service returned an invalid image URL.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Food service returned an invalid image URL.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Food service image URLs must use HTTPS.");
  }
  return url.toString();
}

function coordinate(value: unknown): DynamicGeoPoint {
  const point = record(value, "delivery coordinate");
  if (
    typeof point.lat !== "number" ||
    !Number.isFinite(point.lat) ||
    point.lat < -90 ||
    point.lat > 90 ||
    typeof point.lng !== "number" ||
    !Number.isFinite(point.lng) ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    throw new Error("Food service returned invalid delivery coordinates.");
  }
  return { lat: point.lat, lng: point.lng };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  if (!API_BASE_URL) throw new Error("Food ordering requires the Vonix API.");
  const response = await fetch(
    `${API_BASE_URL.replace(/\/+$/, "")}${path}`,
    init,
  );
  if (!response.ok) {
    let detail = `Food service returned ${response.status}.`;
    try {
      const body = record(await response.json(), "error");
      if (text(body.message)) detail = body.message;
    } catch {
      // Preserve the HTTP error when the service response has no JSON body.
    }
    throw new Error(detail);
  }
  return response.json();
}

function parseStoreAvailability(
  value: unknown,
): Pick<FoodRestaurant, "isOpen" | "opensAt" | "opensAtLocalFormatted"> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const availability = value as Record<string, unknown>;
  const result: Pick<
    FoodRestaurant,
    "isOpen" | "opensAt" | "opensAtLocalFormatted"
  > = {};
  if (typeof availability.openNow === "boolean") {
    result.isOpen = availability.openNow;
  }
  if (typeof availability.opensAt === "string" && availability.opensAt) {
    result.opensAt = availability.opensAt;
  }
  if (
    typeof availability.opensAtLocalFormatted === "string" &&
    availability.opensAtLocalFormatted
  ) {
    result.opensAtLocalFormatted = availability.opensAtLocalFormatted;
  }
  return result;
}

function parseRestaurant(value: unknown): FoodRestaurant {
  const item = record(value, "restaurant");
  // The nearest-franchise hint is optional metadata. If it is malformed or
  // lacks a usable coordinate we drop the hint and keep the store itself.
  const nearestBranchCandidate = item.nearestBranch === undefined
    ? undefined
    : record(item.nearestBranch, "nearest branch");
  const nearestBranchValue =
    nearestBranchCandidate &&
    text(nearestBranchCandidate.name) &&
    text(nearestBranchCandidate.address) &&
    (nearestBranchCandidate.id === null || text(nearestBranchCandidate.id)) &&
    isCoordinate(nearestBranchCandidate.location)
      ? nearestBranchCandidate
      : undefined;
  const nearestBranchLocation = nearestBranchValue
    ? nearestBranchValue.location
    : undefined;
  const recordRetailCategory = toRetailCategoryId(item.retailCategory);
  const categoryRetailCategory: FoodRestaurant["retailCategory"] =
    item.category === "restaurant"
      ? undefined
      : toRetailCategoryId(item.category);
  const retailCategory = recordRetailCategory ?? categoryRetailCategory;
  // Identity fields are the only hard requirement: without a usable id or
  // name the card cannot be rendered or opened. Everything else is normalized
  // with safe fallbacks so a single null/optional field on the server never
  // drops a valid active store out of the list.
  if (!text(item.id) || !text(item.name)) {
    throw new Error("Food service returned an invalid restaurant record.");
  }
  const town = text(item.town)
    ? item.town.trim()
    : text(item.region)
      ? item.region.trim()
      : text(item.address)
        ? item.address.trim()
        : "Armenia";
  const region = text(item.region)
    ? item.region.trim()
    : text(item.town)
      ? item.town.trim()
      : town;
  const address = text(item.address)
    ? item.address.trim()
    : text(item.town)
      ? item.town.trim()
      : town;
  const minimumOrderAmd = amount(item.minimumOrderAmd) ? item.minimumOrderAmd : 0;
  const rating =
    typeof item.rating === "number" &&
    Number.isFinite(item.rating) &&
    item.rating >= 0 &&
    item.rating <= 5
      ? item.rating
      : 0;
  const ratingCount = safeCount(item.ratingCount ?? item.reviewCount);
  const deliveryMinutes =
    typeof item.deliveryMinutes === "number" &&
    Number.isInteger(item.deliveryMinutes) &&
    item.deliveryMinutes >= 1
      ? item.deliveryMinutes
      : undefined;
  const distanceMeters =
    typeof item.distanceMeters === "number" &&
    Number.isFinite(item.distanceMeters) &&
    item.distanceMeters >= 0
      ? item.distanceMeters
      : undefined;
  return {
    id: item.id,
    ...(text(item.sectionName) ? { sectionName: item.sectionName } : {}),
    ...(text(item.sectionIconUrl)
      ? {
          sectionIconUrl: item.sectionIconUrl.startsWith("/")
            ? `${API_BASE_URL.replace(/\/+$/, "")}${item.sectionIconUrl}`
            : item.sectionIconUrl,
        }
      : {}),
    name: item.name.trim(),
    town,
    region,
    category:
      item.category === "grocery" ||
      item.category === "market" ||
      categoryRetailCategory
        ? "grocery"
        : "restaurant",
    ...(retailCategory ? { retailCategory } : {}),
    address,
    ...(optionalImageUrl(item.photoUrl)
      ? { photoUrl: optionalImageUrl(item.photoUrl) as string }
      : {}),
    ...(optionalImageUrl(item.coverImageUrl)
      ? { coverImageUrl: optionalImageUrl(item.coverImageUrl) as string }
      : {}),
    ...(typeof item.isSponsored === "boolean"
      ? { isSponsored: item.isSponsored }
      : {}),
    ...(text(item.sponsoredCampaignId)
      ? { sponsoredCampaignId: item.sponsoredCampaignId }
      : {}),
    ...(typeof item.isPinned === "boolean" ? { isPinned: item.isPinned } : {}),
    ...(typeof item.sponsoredRank === "number" &&
    Number.isFinite(item.sponsoredRank) &&
    item.sponsoredRank >= 0
      ? { sponsoredRank: item.sponsoredRank }
      : {}),
    rating,
    ...(ratingCount > 0 ? { ratingCount } : {}),
    ...(deliveryMinutes !== undefined ? { deliveryMinutes } : {}),
    minimumOrderAmd,
    ...parseStoreAvailability(item.availability),
    ...(typeof item.deliversToAddress === "boolean"
      ? { deliversToAddress: item.deliversToAddress }
      : {}),
    ...(item.deliveryBlockedReason === "OUT_OF_DELIVERY_ZONE" ||
    item.deliveryBlockedReason === "STORE_CLOSED" ||
    item.deliveryBlockedReason === null
      ? {
          deliveryBlockedReason: item.deliveryBlockedReason as
            | "OUT_OF_DELIVERY_ZONE"
            | "STORE_CLOSED"
            | null,
        }
      : {}),
    ...(distanceMeters !== undefined ? { distanceMeters } : {}),
    ...(nearestBranchValue
      ? {
          nearestBranch: {
            id: nearestBranchValue.id as string | null,
            name: nearestBranchValue.name as string,
            address: nearestBranchValue.address as string,
            ...(typeof nearestBranchValue.district === "string" ||
            nearestBranchValue.district === null
              ? { district: nearestBranchValue.district as string | null }
              : {}),
            ...(typeof nearestBranchValue.openNow === "boolean"
              ? { openNow: nearestBranchValue.openNow }
              : {}),
            ...(nearestBranchValue.opensAt === null ||
            typeof nearestBranchValue.opensAt === "string"
              ? { opensAt: nearestBranchValue.opensAt as string | null }
              : {}),
            ...(typeof nearestBranchValue.isFallback === "boolean"
              ? { isFallback: nearestBranchValue.isFallback }
              : {}),
            location: nearestBranchLocation as DynamicGeoPoint,
          },
        }
      : {}),
    ...(Array.isArray(item.fulfillingBranches)
      ? {
          fulfillingBranches: item.fulfillingBranches
            .filter(
              (branch): branch is Record<string, unknown> =>
                typeof branch === "object" && branch !== null,
            )
            .map((branch) => branch as Record<string, unknown>)
            .filter(
              (branch) =>
                text(branch.id) &&
                text(branch.name) &&
                typeof branch.openNow === "boolean",
            )
            .map((branch) => ({
              id: branch.id as string,
              name: branch.name as string,
              ...(typeof branch.district === "string" ||
              branch.district === null
                ? { district: branch.district as string | null }
                : {}),
              openNow: branch.openNow as boolean,
              ...(branch.opensAt === null ||
              typeof branch.opensAt === "string"
                ? { opensAt: branch.opensAt as string | null }
                : {}),
            })),
        }
      : {}),
  };
}

export async function getCuratedRestaurants(
  language: AppLanguage,
  signal?: AbortSignal,
  deliveryLocation?: DynamicGeoPoint,
  options?: { fresh?: boolean },
): Promise<FoodCatalogResult> {
  const cacheKey = deliveryLocation
    ? `restaurants-${language}-${deliveryLocation.lat.toFixed(3)}-${deliveryLocation.lng.toFixed(3)}`
    : `restaurants-${language}`;
  let response: unknown;
  try {
    const query = new URLSearchParams({ languageCode: language });
    if (deliveryLocation) {
      query.set("lat", String(deliveryLocation.lat));
      query.set("lng", String(deliveryLocation.lng));
    }
    response = await request(
      `/v1/food/restaurants?${query.toString()}`,
      {
        signal,
        ...(options?.fresh ? { cache: "no-store" } : {}),
      },
    );
  } catch (cause) {
    if (signal?.aborted) throw cause;
    const cached = await readCachedFood(
      cacheKey,
      parseRestaurantCatalog,
    );
    if (cached && cached.length > 0) {
      return {
        restaurants: cached,
        source: "offline_cache",
      };
    }
    throw cause;
  }
  const restaurants = parseRestaurantCatalog(response);
  await writeCachedFood(cacheKey, { restaurants });
  return {
    restaurants,
    source: "network",
  };
}

function parseRestaurantCatalog(value: unknown): FoodRestaurant[] {
  const result = record(value, "restaurant catalog");
  if (!Array.isArray(result.restaurants) || result.restaurants.length > 100) {
    throw new Error("Food catalog returned an invalid store list.");
  }
  // Skip individual malformed records instead of failing the whole catalog:
  // one bad store must never blank out every other valid store on the screen
  // (this was the "invalid restaurant record" blank-list bug).
  const restaurants: FoodRestaurant[] = [];
  const seen = new Set<string>();
  for (const value of result.restaurants) {
    let parsed: FoodRestaurant;
    try {
      parsed = parseRestaurant(value);
    } catch {
      continue;
    }
    if (seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    restaurants.push(parsed);
  }
  return restaurants;
}

function parseMenuItem(value: unknown): FoodMenuItem {
  const item = record(value, "menu item");
  if (
    !text(item.id) ||
    !text(item.name) ||
    !text(item.description) ||
    !amount(item.priceAmd) ||
    (item.requiresPrescription !== undefined &&
      typeof item.requiresPrescription !== "boolean") ||
    !Array.isArray(item.optionGroups)
  ) {
    throw new Error("Food service returned an invalid menu item.");
  }
  const optionGroups = item.optionGroups.map((groupValue): FoodOptionGroup => {
    const group = record(groupValue, "item option group");
    if (
      !text(group.id) ||
      !text(group.label) ||
      typeof group.required !== "boolean" ||
      typeof group.minSelections !== "number" ||
      !Number.isInteger(group.minSelections) ||
      typeof group.maxSelections !== "number" ||
      !Number.isInteger(group.maxSelections) ||
      group.minSelections < 0 ||
      group.maxSelections < group.minSelections ||
      !Array.isArray(group.options)
    ) {
      throw new Error("Food service returned an invalid option group.");
    }
    const options = group.options.map((optionValue): FoodAddon => {
      const option = record(optionValue, "item add-on");
      if (!text(option.id) || !text(option.label) || !amount(option.priceAmd)) {
        throw new Error("Food service returned an invalid add-on.");
      }
      return { id: option.id, label: option.label, priceAmd: option.priceAmd };
    });
    if (group.maxSelections > options.length) {
      throw new Error("Food service option limits exceed available choices.");
    }
    if (new Set(options.map(({ id }) => id)).size !== options.length) {
      throw new Error("Food service returned duplicate add-ons.");
    }
    const minSelections = group.required
      ? Math.max(1, group.minSelections)
      : group.minSelections;
    if (minSelections > group.maxSelections) {
      throw new Error("Food service option limits exceed available choices.");
    }
    return {
      id: group.id,
      label: group.label,
      required: group.required,
      minSelections,
      maxSelections: group.maxSelections,
      options,
    };
  });
  if (
    new Set(optionGroups.map(({ id }) => id)).size !== optionGroups.length
  ) {
    throw new Error("Food service returned duplicate option groups.");
  }
  return {
    id: item.id,
    ...(text(item.sectionName) ? { sectionName: item.sectionName } : {}),
    ...(text(item.sectionIconUrl)
      ? {
          sectionIconUrl: item.sectionIconUrl.startsWith("/")
            ? `${API_BASE_URL.replace(/\/+$/, "")}${item.sectionIconUrl}`
            : item.sectionIconUrl,
        }
      : {}),
    name: item.name,
    description: item.description,
    ...(text(item.unitLabel) ? { unitLabel: item.unitLabel } : {}),
    ...(item.photoUrl === undefined || item.photoUrl === null
      ? {}
      : { photoUrl: imageUrl(item.photoUrl) }),
    priceAmd: item.priceAmd,
    requiresPrescription: item.requiresPrescription === true,
    optionGroups,
  };
}

export async function getStoreOrganizationInfo(
  merchantId: string,
): Promise<FoodOrganizationInfo> {
  if (!text(merchantId)) {
    throw new Error("Store information requires a valid merchant.");
  }
  const response = record(
    await request(
      `/v1/food/restaurants/${encodeURIComponent(merchantId)}/info`,
      { cache: "no-store" },
    ),
    "store organization information",
  );
  const organization = record(response.organization, "store organization");
  const categories = ["FOOD", "GROCERY", "PHARMACY", "SHOP", "BEAUTY"];
  const optionalText = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  if (
    !text(organization.id) ||
    !text(organization.name) ||
    !text(organization.address) ||
    !categories.includes(String(organization.category)) ||
    !Array.isArray(organization.branches)
  ) {
    throw new Error("Store organization returned an invalid record.");
  }
  return {
    id: organization.id,
    name: organization.name,
    category: organization.category as FoodOrganizationInfo["category"],
    ownerName: optionalText(organization.ownerName),
    taxId: optionalText(organization.taxId),
    address: organization.address,
    branches: organization.branches.map((value) => {
      const branch = record(value, "store branch");
      if (!text(branch.id) || !text(branch.name) || !text(branch.address)) {
        throw new Error("Store organization returned an invalid branch.");
      }
      return {
        id: branch.id,
        name: branch.name,
        address: branch.address,
      };
    }),
    phone: optionalText(organization.phone),
    email: optionalText(organization.email),
    shopActivity: optionalText(organization.shopActivity),
  };
}

export async function getRestaurantMenu(
  restaurantId: string,
  language: AppLanguage,
  signal?: AbortSignal,
  branchId?: string | null,
): Promise<FoodMenuResult> {
  const cacheKey = `menu-${language}-${restaurantId}${branchId ? `-${branchId}` : ""}`;
  let response: unknown;
  try {
    const params = new URLSearchParams({ languageCode: language });
    if (branchId) params.set("branchId", branchId);
    response = await request(
      `/v1/food/restaurants/${encodeURIComponent(restaurantId)}/menu?${params.toString()}`,
      { signal },
    );
  } catch (cause) {
    if (signal?.aborted) throw cause;
    const cached = await readCachedFood(cacheKey, parseRestaurantMenu);
    if (cached && cached.length > 0) {
      return { items: cached, source: "offline_cache" };
    }
    throw cause;
  }
  const items = parseRestaurantMenu(response);
  await writeCachedFood(cacheKey, { items });
  return { items, source: "network" };
}

function parseRestaurantMenu(value: unknown): FoodMenuItem[] {
  const result = record(value, "menu");
  if (!Array.isArray(result.items)) {
    throw new Error("Food service returned an invalid menu.");
  }
  // Skip individual malformed items so one bad item never blanks the whole menu.
  const items: FoodMenuItem[] = [];
  for (const item of result.items) {
    try {
      items.push(parseMenuItem(item));
    } catch {
      // Skip malformed items; the rest of the menu still renders.
    }
  }
  return items;
}

const orderStatuses: readonly FoodOrderStatus[] = [
  "placed",
  "confirmed",
  "preparing",
  "picked_up",
  "delivering",
  "delivered",
  "cancelled",
  "failed",
];

function isFoodOrderStatus(value: unknown): value is FoodOrderStatus {
  return orderStatuses.some((status) => status === value);
}

function parseCourierProfile(value: unknown): CourierProfile {
  const profile = record(value, "courier profile");
  if (
    typeof profile.fullName !== "string" ||
    profile.fullName.trim().length === 0 ||
    typeof profile.rating !== "number" ||
    !Number.isFinite(profile.rating) ||
    profile.rating < 0 ||
    profile.rating > 5 ||
    (profile.vehicleType !== null &&
      profile.vehicleType !== undefined &&
      typeof profile.vehicleType !== "string") ||
    (profile.vehicleRegistration !== null &&
      profile.vehicleRegistration !== undefined &&
      typeof profile.vehicleRegistration !== "string") ||
    (profile.phone !== null &&
      profile.phone !== undefined &&
      typeof profile.phone !== "string") ||
    (profile.vehicleMake !== null &&
      profile.vehicleMake !== undefined &&
      typeof profile.vehicleMake !== "string") ||
    (profile.vehicleModel !== null &&
      profile.vehicleModel !== undefined &&
      typeof profile.vehicleModel !== "string") ||
    (profile.vehicleYear !== null &&
      profile.vehicleYear !== undefined &&
      typeof profile.vehicleYear !== "number") ||
    (profile.vehicleColor !== null &&
      profile.vehicleColor !== undefined &&
      typeof profile.vehicleColor !== "string") ||
    (profile.vehicleMakeModel !== null &&
      profile.vehicleMakeModel !== undefined &&
      typeof profile.vehicleMakeModel !== "string") ||
    (profile.plateNumber !== null &&
      profile.plateNumber !== undefined &&
      typeof profile.plateNumber !== "string")
  ) {
    throw new Error("Food service returned an invalid courier profile.");
  }
  const optionalString = (key: string) =>
    typeof profile[key] === "string" || profile[key] === null
      ? { [key]: profile[key] as string | null }
      : {};
  return {
    fullName: profile.fullName,
    rating: profile.rating,
    ...optionalString("phone"),
    ...optionalString("vehicleType"),
    ...optionalString("vehicleMake"),
    ...optionalString("vehicleModel"),
    ...(typeof profile.vehicleYear === "number" ||
    profile.vehicleYear === null
      ? { vehicleYear: profile.vehicleYear as number | null }
      : {}),
    ...optionalString("vehicleColor"),
    ...optionalString("vehicleMakeModel"),
    ...optionalString("plateNumber"),
    ...optionalString("vehicleRegistration"),
  };
}

function parseReceiptLines(value: unknown): FoodReceiptLine[] {
  const lines =
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "lines" in value
      ? value.lines
      : value;
  if (!Array.isArray(lines)) return [];
  return lines.flatMap((line) => {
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

function parseOrder(value: unknown): FoodOrder {
  const order = record(value, "order");
  const storeCategory =
    order.storeCategory === "restaurant" ||
    order.storeCategory === "grocery" ||
    order.storeCategory === "shop" ||
    order.storeCategory === "pharmacy" ||
    order.storeCategory === "beauty"
      ? order.storeCategory
      : undefined;
  const serviceType =
    order.serviceType === "taxi" ||
    order.serviceType === "moped" ||
    order.serviceType === "cargo"
      ? order.serviceType
      : undefined;
  const courierProfile =
    order.courierProfile === undefined
      ? undefined
      : parseCourierProfile(order.courierProfile);
  const fiscalReceipt =
    order.fiscalReceipt === undefined || order.fiscalReceipt === null
      ? undefined
      : parseFiscalReceipt(order.fiscalReceipt);
  if (
    !text(order.id) ||
    (order.orderNumber !== undefined &&
      (typeof order.orderNumber !== "string" ||
        !/^\d{1,12}$/u.test(order.orderNumber))) ||
    !isFoodOrderStatus(order.status) ||
    !text(order.restaurantName) ||
    !text(order.deliveryAddress) ||
    !amount(order.totalAmd) ||
    !text(order.updatedAt) ||
    (order.createdAt !== undefined &&
      (typeof order.createdAt !== "string" ||
        !Number.isFinite(Date.parse(order.createdAt)))) ||
    (order.etaAt !== undefined &&
      (typeof order.etaAt !== "string" ||
        !Number.isFinite(Date.parse(order.etaAt)))) ||
    (order.routeProgress !== undefined &&
      (typeof order.routeProgress !== "number" ||
        !Number.isFinite(order.routeProgress) ||
        order.routeProgress < 0 ||
        order.routeProgress > 1)) ||
    (order.courierPhone !== undefined &&
      (typeof order.courierPhone !== "string" ||
        !/^\+[1-9]\d{6,14}$/.test(order.courierPhone))) ||
    (order.merchantPhone !== undefined &&
      (typeof order.merchantPhone !== "string" ||
        !/^\+[1-9]\d{6,14}$/.test(order.merchantPhone))) ||
    (order.courierHeadingDeg !== undefined &&
      (typeof order.courierHeadingDeg !== "number" ||
        !Number.isFinite(order.courierHeadingDeg) ||
        order.courierHeadingDeg < 0 ||
        order.courierHeadingDeg > 360))
    ||
    (order.trackingMessage !== undefined &&
      typeof order.trackingMessage !== "string") ||
    (order.trackingStage !== undefined &&
      (typeof order.trackingStage !== "number" ||
        !Number.isInteger(order.trackingStage) ||
        order.trackingStage < 0 ||
        order.trackingStage > 5)) ||
    (order.pendingRefundAmd !== undefined &&
      !amount(order.pendingRefundAmd))
  ) {
    throw new Error("Food service returned an invalid order.");
  }
  return {
    id: order.id,
    ...(typeof order.orderNumber === "string"
      ? { orderNumber: order.orderNumber }
      : {}),
    status: order.status,
    ...(typeof order.isOnHold === "boolean"
      ? { isOnHold: order.isOnHold }
      : {}),
    ...(typeof order.notes === "string" ? { notes: order.notes } : {}),
    ...(typeof order.createdAt === "string"
      ? { createdAt: order.createdAt }
      : {}),
    restaurantName: order.restaurantName,
    ...(typeof order.merchantPhone === "string" &&
    /^\+[1-9]\d{6,14}$/u.test(order.merchantPhone)
      ? { merchantPhone: order.merchantPhone }
      : {}),
    ...(typeof order.merchantImageUrl === "string"
      ? { merchantImageUrl: order.merchantImageUrl }
      : {}),
    ...(storeCategory ? { storeCategory } : {}),
    ...(serviceType ? { serviceType } : {}),
    deliveryAddress: order.deliveryAddress,
    totalAmd: order.totalAmd,
    updatedAt: order.updatedAt,
    ...(typeof order.trackingMessage === "string"
      ? { trackingMessage: order.trackingMessage }
      : {}),
    ...(typeof order.etaAt === "string" ? { etaAt: order.etaAt } : {}),
    ...(typeof order.routeProgress === "number"
      ? { routeProgress: order.routeProgress }
      : {}),
    ...(typeof order.courierPhone === "string"
      ? { courierPhone: order.courierPhone }
      : {}),
    ...(courierProfile ? { courierProfile } : {}),
    ...(typeof order.courierHeadingDeg === "number"
      ? { courierHeadingDeg: order.courierHeadingDeg }
      : {}),
    ...(isCoordinate(order.pickupLocation)
      ? { pickupLocation: order.pickupLocation }
      : {}),
    ...(isCoordinate(order.dropoffLocation)
      ? { dropoffLocation: order.dropoffLocation }
      : {}),
    ...(isCoordinate(order.courierLocation)
      ? { courierLocation: order.courierLocation }
      : {}),
    ...(typeof order.trackingStage === "number"
      ? { trackingStage: order.trackingStage }
      : {}),
    ...(Array.isArray(order.receiptLines)
      ? { receiptLines: parseReceiptLines(order.receiptLines) }
      : {}),
    ...(typeof order.pendingRefundAmd === "number"
      ? { pendingRefundAmd: order.pendingRefundAmd }
      : {}),
    ...(fiscalReceipt ? { fiscalReceipt } : {}),
    ...(Array.isArray(order.items) ? { items: parseOrderItems(order.items) } : {}),
  };
}

function parseFiscalReceipt(value: unknown): FiscalReceiptSummary {
  const receipt = record(value, "digital fiscal summary");
  const payload = record(receipt.payload, "digital fiscal summary payload");
  if (
    (receipt.kind !== "CASH_SUMMARY" && receipt.kind !== "ELECTRONIC_RECEIPT") ||
    !text(receipt.receiptReference) ||
    receipt.currency !== "AMD" ||
    typeof receipt.issuedAt !== "string" ||
    !Number.isFinite(Date.parse(receipt.issuedAt)) ||
    receipt.externalProvider !== "INTERNAL_SUMMARY" ||
    !amount(receipt.platformCommissionAmd) ||
    !amount(receipt.stateDutyBaseAmd) ||
    !amount(receipt.stateDutyFeeAmd) ||
    typeof payload.notice !== "string"
  ) {
    throw new Error("Food service returned an invalid digital fiscal summary.");
  }
  return {
    kind: receipt.kind,
    receiptReference: receipt.receiptReference,
    currency: "AMD",
    issuedAt: receipt.issuedAt,
    externalProvider: "INTERNAL_SUMMARY",
    platformCommissionAmd: receipt.platformCommissionAmd,
    stateDutyBaseAmd: receipt.stateDutyBaseAmd,
    stateDutyFeeAmd: receipt.stateDutyFeeAmd,
    notice: payload.notice,
    ehdmIssued: receipt.ehdmIssued === true,
    ehdmReceiptNumber: typeof receipt.ehdmReceiptNumber === "string" ? receipt.ehdmReceiptNumber : undefined,
    qrData: typeof receipt.qrData === "string" ? receipt.qrData : undefined,
  };
}

function isCoordinate(value: unknown): value is DynamicGeoPoint {
  return (
    typeof value === "object" &&
    value !== null &&
    "lat" in value &&
    "lng" in value &&
    typeof value.lat === "number" &&
    Number.isFinite(value.lat) &&
    value.lat >= -90 &&
    value.lat <= 90 &&
    typeof value.lng === "number" &&
    Number.isFinite(value.lng) &&
    value.lng >= -180 &&
    value.lng <= 180
  );
}

function parseOrderItems(values: unknown[]): FoodOrderItem[] {
  return values.flatMap((value) => {
    if (
    typeof value !== "object" ||
    value === null ||
    !("name" in value) ||
    typeof value.name !== "string" ||
    !("quantity" in value) ||
    typeof value.quantity !== "number" ||
    !Number.isInteger(value.quantity) ||
    value.quantity < 1 ||
    !("unitPriceAmd" in value) ||
    typeof value.unitPriceAmd !== "number" ||
    !amount(value.unitPriceAmd) ||
    ("availability" in value &&
      value.availability !== "AVAILABLE" &&
      value.availability !== "OUT_OF_STOCK")
    ) {
      return [];
    }
    return [{
      ...("id" in value && typeof value.id === "string"
        ? { id: value.id }
        : {}),
      name: value.name,
      quantity: value.quantity,
      unitPriceAmd: value.unitPriceAmd,
      ...("availability" in value &&
      (value.availability === "AVAILABLE" ||
        value.availability === "OUT_OF_STOCK")
        ? { availability: value.availability }
        : {}),
    }];
  });
}

export async function placeFoodOrder(input: {
  restaurantId: string;
  quoteId: string;
  deliveryLocation?: DynamicGeoPoint;
  deliveryAddress?: string;
  items: FoodOrderLine[];
  language: AppLanguage;
  vonixCoinsToRedeem?: number;
  promoCode?: string;
  scheduledFor?: string;
  paymentMethod?: "CASH" | "CARD" | "WALLET";
  specialInstructions?: string;
  fulfillmentMode?: "delivery" | "pickup";
  includeCutlery?: boolean;
  preferredBranchId?: string;
  merchantName?: string;
  /** Commerce vertical for dashboard maintenance gating. */
  commerceService?: "food" | "market" | "shop";
}): Promise<FoodOrder> {
  if (!input.items.length) {
    throw new Error("Choose menu items first.");
  }
  assertServiceAvailable(input.commerceService ?? "food");
  if (
    !(await requireSignIn({
      type: "checkout",
      returnTo: "/checkout",
      context: input.merchantName ?? input.restaurantId,
    }))
  ) {
    throw new AuthRequiredError();
  }
  return parseOrder(
    await api.post<unknown>("/food/orders", {
      restaurantId: input.restaurantId,
      quoteId: input.quoteId,
      ...(input.deliveryLocation
        ? { deliveryLocation: coordinate(input.deliveryLocation) }
        : {}),
      ...(text(input.deliveryAddress)
        ? { deliveryAddress: input.deliveryAddress.trim().slice(0, 200) }
        : {}),
      languageCode: input.language,
      vonixCoinsToRedeem: input.vonixCoinsToRedeem ?? 0,
      ...(input.promoCode ? { promoCode: input.promoCode } : {}),
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(input.fulfillmentMode ? { fulfillmentMode: input.fulfillmentMode } : {}),
      ...(input.includeCutlery !== undefined
        ? { includeCutlery: input.includeCutlery }
        : {}),
      ...(input.preferredBranchId
        ? { preferredBranchId: input.preferredBranchId }
        : {}),
      items: input.items,
      ...(input.specialInstructions
        ? { specialInstructions: input.specialInstructions.slice(0, 500) }
        : {}),
    }, {
      headers: {
        // Fresh key per placement attempt: the backend rejects key reuse with
        // 409 DUPLICATE_REQUEST / IDEMPOTENCY_KEY_REUSED instead of replaying,
        // so each distinct submit must carry a unique key.
        "X-Idempotency-Key": `food-order-${input.quoteId}-${createOrderAttemptId()}`,
        // Last-clicked campaign banner → server-side attributedOrdersCount.
        ...(await getLastCampaignClick()
          ? { "x-vonix-campaign-id": (await getLastCampaignClick())! }
          : {}),
      },
    }),
  );
}

function createOrderAttemptId(): string {
  const cryptoApi = (
    globalThis as { crypto?: { randomUUID?: () => string } }
  ).crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function getFoodCheckoutQuote(input: {
  restaurantId: string;
  deliveryLocation?: DynamicGeoPoint;
  deliveryAddress?: string;
  items: FoodOrderLine[];
  language: AppLanguage;
  vonixCoinsToRedeem?: number;
  promoCode?: string;
  fulfillmentMode?: "delivery" | "pickup";
  includeCutlery?: boolean;
  preferredBranchId?: string;
  signal?: AbortSignal;
}): Promise<FoodCheckoutQuote> {
  if (!input.items.length) {
    throw new Error("Choose menu items first.");
  }
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Checkout quote request timed out.")),
    25_000,
  );
  const forwardAbort = () => controller.abort(input.signal?.reason);
  if (input.signal?.aborted) controller.abort(input.signal.reason);
  else input.signal?.addEventListener("abort", forwardAbort, { once: true });
  let payload: unknown;
  try {
    payload = await api.post<unknown>("/food/orders/quote", {
      restaurantId: input.restaurantId,
      ...(input.deliveryLocation
        ? { deliveryLocation: coordinate(input.deliveryLocation) }
        : {}),
      ...(text(input.deliveryAddress)
        ? { deliveryAddress: input.deliveryAddress.trim().slice(0, 200) }
        : {}),
      languageCode: input.language,
      vonixCoinsToRedeem: input.vonixCoinsToRedeem ?? 0,
      ...(input.promoCode ? { promoCode: input.promoCode } : {}),
      ...(input.fulfillmentMode ? { fulfillmentMode: input.fulfillmentMode } : {}),
      ...(input.includeCutlery !== undefined
        ? { includeCutlery: input.includeCutlery }
        : {}),
      ...(input.preferredBranchId
        ? { preferredBranchId: input.preferredBranchId }
        : {}),
      items: input.items,
    }, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", forwardAbort);
  }
  const result = record(payload, "checkout quote");
  const receivedAtMs = Date.now();
  const surge = record(result.surge, "delivery surge breakdown");
  const unroundedTotalAmd =
    typeof result.itemSubtotalAmd === "number" &&
    typeof result.deliveryFeeAmd === "number" &&
    typeof result.serviceFeeAmd === "number"
      ? result.itemSubtotalAmd + result.deliveryFeeAmd + result.serviceFeeAmd
      : Number.NaN;
  const coinRedemptionAmd = result.coinRedemptionAmd;
  const maxCoinRedemptionAmd = result.maxCoinRedemptionAmd;
  const welcomeDiscountAmd = result.welcomeDiscountAmd ?? 0;
  const promoDiscountAmd =
    typeof result.promoDiscountAmd === "number" &&
    Number.isSafeInteger(result.promoDiscountAmd) &&
    result.promoDiscountAmd >= 0
      ? result.promoDiscountAmd
      : 0;
  if (
    !text(result.quoteId) ||
    !amount(result.itemSubtotalAmd) ||
    !amount(result.deliveryFeeAmd) ||
    !amount(result.deliveryDistanceMeters) ||
    typeof result.deliveryDistanceKm !== "number" ||
    !Number.isFinite(result.deliveryDistanceKm) ||
    result.deliveryDistanceKm < 0 ||
    !text(result.deliveryZoneName) ||
    !amount(result.deliveryEtaMinutes) ||
    !amount(result.minimumOrderAmd) ||
    result.currency !== "AMD" ||
    typeof result.meetsMinimumOrder !== "boolean" ||
    result.meetsMinimumOrder !==
      (typeof result.itemSubtotalAmd === "number" &&
        typeof result.minimumOrderAmd === "number" &&
        result.itemSubtotalAmd >= result.minimumOrderAmd) ||
    typeof result.requiresAddressSelection !== "boolean" ||
    !text(result.resolvedDeliveryAddress) ||
    !amount(result.serviceFeeAmd) ||
    !amount(result.totalAmd) ||
    !amount(coinRedemptionAmd) ||
    !amount(maxCoinRedemptionAmd) ||
    !amount(welcomeDiscountAmd) ||
    welcomeDiscountAmd > 1_000 ||
    welcomeDiscountAmd > Math.floor(unroundedTotalAmd / 2) ||
    coinRedemptionAmd > maxCoinRedemptionAmd ||
    coinRedemptionAmd > Math.floor(result.itemSubtotalAmd / 2) ||
    !text(result.expiresAt) ||
    !Number.isFinite(Date.parse(result.expiresAt)) ||
    typeof result.expiresInSeconds !== "number" ||
    !Number.isFinite(result.expiresInSeconds) ||
    result.expiresInSeconds <= 0 ||
    result.expiresInSeconds > 5 * 60 ||
    !Number.isSafeInteger(unroundedTotalAmd) ||
    result.totalAmd !==
      cleanAmdTotal(unroundedTotalAmd) -
        coinRedemptionAmd -
        welcomeDiscountAmd -
        promoDiscountAmd ||
    !amount(surge.baseFeeAmd) ||
    !text(surge.zone) ||
    !text(surge.weatherCondition) ||
    !amount(surge.weatherSurchargeAmd) ||
    typeof surge.demandMultiplier !== "number" ||
    !Number.isFinite(surge.demandMultiplier) ||
    surge.demandMultiplier < 1 ||
    surge.demandMultiplier > 2.2 ||
    typeof surge.totalMultiplier !== "number" ||
    !Number.isFinite(surge.totalMultiplier) ||
    surge.totalMultiplier < 1 ||
    surge.totalMultiplier > 2.2
  ) {
    throw new Error("Food service returned an invalid or expired checkout quote.");
  }
  return {
    quoteId: result.quoteId,
    itemSubtotalAmd: result.itemSubtotalAmd,
    deliveryFeeAmd: result.deliveryFeeAmd,
    deliveryDistanceMeters: result.deliveryDistanceMeters,
    deliveryDistanceKm: result.deliveryDistanceKm,
    deliveryZoneName: result.deliveryZoneName,
    deliveryEtaMinutes: result.deliveryEtaMinutes,
    minimumOrderAmd: result.minimumOrderAmd,
    meetsMinimumOrder: result.meetsMinimumOrder,
    currency: result.currency,
    requiresAddressSelection: result.requiresAddressSelection,
    resolvedDeliveryAddress: result.resolvedDeliveryAddress,
    surge: {
      zone: surge.zone,
      baseFeeAmd: surge.baseFeeAmd,
      weatherCondition: surge.weatherCondition,
      weatherSurchargeAmd: surge.weatherSurchargeAmd,
      demandMultiplier: surge.demandMultiplier,
      totalMultiplier: surge.totalMultiplier,
    },
    serviceFeeAmd: result.serviceFeeAmd,
    totalAmd: result.totalAmd,
    promoDiscountAmd,
    ...(result.availability &&
    typeof result.availability === "object" &&
    !Array.isArray(result.availability) &&
    typeof (result.availability as Record<string, unknown>).openNow === "boolean"
      ? {
          availability: result.availability as FoodCheckoutQuote["availability"],
        }
      : {}),
    ...(result.fulfillingBranch &&
    typeof result.fulfillingBranch === "object" &&
    !Array.isArray(result.fulfillingBranch)
      ? {
          fulfillingBranch:
            result.fulfillingBranch as FoodCheckoutQuote["fulfillingBranch"],
        }
      : {}),
    ...(typeof result.promoCode === "string" && result.promoCode
      ? { promoCode: result.promoCode }
      : {}),
    coinRedemptionAmd,
    maxCoinRedemptionAmd,
    welcomeDiscountAmd,
    expiresAt: result.expiresAt,
    expiresInSeconds: result.expiresInSeconds,
    receivedAtMs,
  };
}

export function isFoodCheckoutQuoteExpired(
  quote: FoodCheckoutQuote,
  nowMs = Date.now(),
): boolean {
  return nowMs - quote.receivedAtMs >= quote.expiresInSeconds * 1_000;
}

export async function getFoodOrder(
  orderId: string,
  signal?: AbortSignal,
): Promise<FoodOrder> {
  return parseOrder(
    await api.get<unknown>(`/food/orders/${encodeURIComponent(orderId)}`, { signal }),
  );
}

export async function cancelFoodOrder(orderId: string): Promise<FoodOrder> {
  if (
    !(await requireSignIn({
      type: "orders",
      returnTo: "/(tabs)/activity",
      context: orderId,
    }))
  ) {
    throw new AuthRequiredError();
  }
  const result = record(
    await api.post<unknown>(
      `/orders/${encodeURIComponent(orderId)}/cancel`,
      {},
    ),
    "order cancellation",
  );
  if (result.status !== "CANCELLED") {
    throw new Error("Food service did not confirm the order cancellation.");
  }
  return getFoodOrder(orderId);
}

export async function getFoodOrderCancellationPreview(
  orderId: string,
): Promise<{ cancellationFeeAmd: number }> {
  const result = record(
    await api.get<unknown>(
      `/orders/${encodeURIComponent(orderId)}/cancellation-preview`,
    ),
    "order cancellation preview",
  );
  if (!amount(result.cancellationFeeAmd)) {
    throw new Error("Food service returned an invalid cancellation fee.");
  }
  return { cancellationFeeAmd: result.cancellationFeeAmd };
}

export function foodOrderStatusFromApi(
  value: unknown,
  storeStatus?: unknown,
): FoodOrderStatus {
  switch (value) {
    case "REQUESTED":
      if (storeStatus === "ACCEPTED") return "confirmed";
      if (storeStatus === "PREPARING" || storeStatus === "READY_FOR_PICKUP") {
        return "preparing";
      }
      return "placed";
    case "ACCEPTED":
    case "DRIVER_EN_ROUTE":
    case "ARRIVED_AT_PICKUP":
      return "confirmed";
    case "PREPARING":
    case "READY_FOR_PICKUP":
      return "preparing";
    case "READY_FOR_DELIVERY":
    case "PICKED_UP":
      return "picked_up";
    case "IN_TRANSIT":
      return "delivering";
    case "DELIVERED":
    case "COMPLETED":
      return "delivered";
    case "CANCELLED":
      return "cancelled";
    default:
      throw new Error("Food order history returned an unsupported order status.");
  }
}

export async function getCustomerFoodOrderHistory(): Promise<FoodOrder[]> {
  const response = record(
    await api.get<unknown>("/orders/history?limit=50"),
    "order history",
  );
  if (!Array.isArray(response.orders)) {
    throw new Error("Food service returned invalid order history.");
  }
  return response.orders.flatMap((value) => {
    const order = record(value, "order history item");
    if (
      typeof order.id !== "string" ||
      typeof order.type !== "string" ||
      ![
        "FOOD_DELIVERY",
        "GROCERY_PICKUP",
        "PHARMA_PRESCRIPTION",
        "RIDE",
        "EXPRESS_MOPED",
        "CARGO",
      ].includes(order.type) ||
      typeof order.pickupLabel !== "string" ||
      typeof order.dropoffLabel !== "string" ||
      !amount(order.fareAmd) ||
      typeof order.createdAt !== "string" ||
      !Number.isFinite(Date.parse(order.createdAt))
    ) {
      return [];
    }
    const merchant = order.merchant === null
      ? null
      : record(order.merchant, "merchant order summary");
    const merchantCategory =
      merchant?.category === "FOOD"
        ? "restaurant"
        : merchant?.category === "GROCERY"
          ? "grocery"
        : merchant?.category === "PHARMACY"
          ? "pharmacy"
          : merchant?.category === "BEAUTY"
            ? "beauty"
            : merchant?.category === "SHOP"
              ? "shop"
              : undefined;
    const updatedAt =
      typeof order.updatedAt === "string" ? order.updatedAt : order.createdAt;
    if (!Number.isFinite(Date.parse(updatedAt))) {
      return [];
    }
    return [{
      id: order.id,
      ...(typeof order.orderNumber === "string"
        ? { orderNumber: order.orderNumber }
        : {}),
      ...(typeof order.isOnHold === "boolean"
        ? { isOnHold: order.isOnHold }
        : {}),
      ...(typeof order.notes === "string" ? { notes: order.notes } : {}),
      createdAt: order.createdAt,
      status: foodOrderStatusFromApi(order.status, order.storeStatus),
      restaurantName: typeof merchant?.businessName === "string"
        ? merchant.businessName
        : order.pickupLabel,
      ...(order.type === "RIDE"
        ? { serviceType: "taxi" }
        : order.type === "EXPRESS_MOPED"
          ? { serviceType: "moped" }
          : order.type === "CARGO"
            ? { serviceType: "cargo" }
            : {}),
      ...(merchantCategory ? { storeCategory: merchantCategory } : {}),
      ...(typeof order.merchantPhone === "string" &&
      /^\+[1-9]\d{6,14}$/u.test(order.merchantPhone)
        ? { merchantPhone: order.merchantPhone }
        : {}),
      ...(typeof order.merchantImageUrl === "string"
        ? { merchantImageUrl: order.merchantImageUrl }
        : {}),
      deliveryAddress: order.dropoffLabel,
      totalAmd: order.fareAmd,
      updatedAt,
      ...(isCoordinate(order.pickupLocation)
        ? { pickupLocation: order.pickupLocation }
        : {}),
      ...(isCoordinate(order.dropoffLocation)
        ? { dropoffLocation: order.dropoffLocation }
        : {}),
      ...(isCoordinate(order.courierLocation)
        ? { courierLocation: order.courierLocation }
        : {}),
      ...(typeof order.trackingStage === "number"
        ? { trackingStage: order.trackingStage }
        : {}),
      ...(order.pricingReceipt !== undefined
        ? { receiptLines: parseReceiptLines(order.pricingReceipt) }
        : {}),
      ...(typeof order.pendingRefundAmd === "number"
        ? { pendingRefundAmd: order.pendingRefundAmd }
        : {}),
      ...(order.courierProfile !== undefined
        ? { courierProfile: parseCourierProfile(order.courierProfile) }
        : {}),
      ...(Array.isArray(order.items) ? { items: parseOrderItems(order.items) } : {}),
    }];
  });
}
