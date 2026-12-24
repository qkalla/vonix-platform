import { API_BASE_URL } from "@/config";
import {
  draftBasketFromCart,
  draftBasketItemCount,
  draftBasketTotalAmd,
  findDraftBasket,
  saveDraftBasket,
} from "@/services/draftBaskets";
import type { FoodMenuItem } from "@/services/foodOrders";

export type SearchMerchant = {
  id: string;
  name: string;
  category: string;
  imageUrl: string | null;
  open: boolean;
  verified: boolean;
  distanceKm: number | null;
  etaMinutes: number | null;
  latitude: number;
  longitude: number;
};

export type SearchItem = {
  id: string;
  name: string;
  baseName: string;
  description: string | null;
  priceAmd: number;
  currency: "AMD";
  imageUrl: string | null;
  requiresPrescription: boolean;
  merchantId: string;
  merchantName: string;
  category: string;
  sectionName: string;
};

export type SearchSection = {
  id: string;
  name: string;
  iconUrl: string | null;
  merchantId: string;
  merchantName: string;
  category: string;
};

export type UnifiedSearchResult = {
  query: string;
  merchants: SearchMerchant[];
  items: SearchItem[];
  sections: SearchSection[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function num(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseMerchant(value: unknown): SearchMerchant | null {
  if (!isRecord(value)) return null;
  if (
    !text(value.id) ||
    !text(value.name) ||
    !text(value.category) ||
    typeof value.open !== "boolean" ||
    !num(value.latitude) ||
    !num(value.longitude)
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    category: value.category,
    imageUrl: text(value.imageUrl) ? value.imageUrl : null,
    open: value.open,
    verified: value.verified === true,
    distanceKm: num(value.distanceKm) ? value.distanceKm : null,
    etaMinutes: num(value.etaMinutes) ? value.etaMinutes : null,
    latitude: value.latitude,
    longitude: value.longitude,
  };
}

function parseSection(value: unknown): SearchSection | null {
  if (!isRecord(value)) return null;
  if (
    !text(value.id) ||
    !text(value.name) ||
    !text(value.merchantId) ||
    !text(value.merchantName)
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    iconUrl: text(value.iconUrl) ? value.iconUrl : null,
    merchantId: value.merchantId,
    merchantName: value.merchantName,
    category: text(value.category) ? value.category : "",
  };
}

function parseItem(value: unknown): SearchItem | null {
  if (!isRecord(value)) return null;
  if (
    !text(value.id) ||
    !text(value.name) ||
    !text(value.merchantId) ||
    !text(value.merchantName) ||
    !num(value.priceAmd) ||
    value.priceAmd < 0
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    baseName: text(value.baseName) ? value.baseName : value.name,
    description: text(value.description) ? value.description : null,
    priceAmd: value.priceAmd,
    currency: "AMD",
    imageUrl: text(value.imageUrl) ? value.imageUrl : null,
    requiresPrescription: value.requiresPrescription === true,
    merchantId: value.merchantId,
    merchantName: value.merchantName,
    category: text(value.category) ? value.category : "",
    sectionName: text(value.sectionName) ? value.sectionName : "",
  };
}

export async function fetchUnifiedSearch(
  query: string,
  signal?: AbortSignal,
  location?: { lat: number; lng: number },
  language?: string,
  vertical?: "food" | "market",
): Promise<UnifiedSearchResult> {
  if (!API_BASE_URL) throw new Error("Search requires the Vonix API.");
  const params = new URLSearchParams({ q: query.trim() });
  if (language) params.set("lang", language);
  if (vertical) params.set("vertical", vertical);
  if (location) {
    params.set("lat", String(location.lat));
    params.set("lng", String(location.lng));
  }
  const response = await fetch(
    `${API_BASE_URL.replace(/\/+$/, "")}/v1/search?${params.toString()}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Search service returned ${response.status}.`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error("Search service returned invalid data.");
  return {
    query: text(body.query) ? body.query : query,
    merchants: Array.isArray(body.merchants)
      ? body.merchants.map(parseMerchant).filter((m): m is SearchMerchant => m !== null)
      : [],
    items: Array.isArray(body.items)
      ? body.items.map(parseItem).filter((i): i is SearchItem => i !== null)
      : [],
    sections: Array.isArray(body.sections)
      ? body.sections
          .map(parseSection)
          .filter((sec): sec is SearchSection => sec !== null)
      : [],
  };
}

/** Convert a search hit into the FoodMenuItem shape used by draft baskets. */
export function searchItemToMenuItem(item: SearchItem): FoodMenuItem {
  return {
    id: item.id,
    sectionName: item.sectionName || undefined,
    name: item.name,
    description: item.description ?? "",
    photoUrl: item.imageUrl ?? undefined,
    priceAmd: item.priceAmd,
    requiresPrescription: item.requiresPrescription,
    optionGroups: [],
  };
}

/**
 * Adds a search hit to the customer's draft basket for that merchant.
 * Respects the one-basket-per-merchant cart constraint used across the app.
 */
export async function addSearchItemToBasket(item: SearchItem): Promise<void> {
  const menuItem = searchItemToMenuItem(item);
  const existing = await findDraftBasket(item.merchantId);
  const lines = existing ? [...existing.items] : [];
  const duplicate = lines.find((line) => line.menuItemId === item.id);
  if (duplicate) {
    duplicate.quantity += 1;
    duplicate.item = menuItem;
  } else {
    lines.push({
      key: `${item.merchantId}:${item.id}:${Date.now()}`,
      menuItemId: item.id,
      quantity: 1,
      selectedAddons: [],
      item: menuItem,
      addons: [],
    });
  }
  if (!lines.length) return;
  const draft = draftBasketFromCart({
    merchantId: item.merchantId,
    merchantName: item.merchantName,
    merchantImageUrl: null,
    storeCategory: item.category.toLowerCase() || null,
    retailCategory:
      item.category === "GROCERY" ||
      item.category === "SHOP" ||
      item.category === "PHARMACY" ||
      item.category === "BEAUTY"
        ? item.category.toLowerCase()
        : null,
    items: lines,
    deliveryMinutes: 30,
  });
  if (!draft) return;
  draft.itemCount = draftBasketItemCount(lines);
  draft.totalAmd = draftBasketTotalAmd(lines);
  await saveDraftBasket(draft);
}
