import AsyncStorage from "@react-native-async-storage/async-storage";
import type { VonixPlace } from "@/type";
import type { DraftBasketItem } from "@/services/draftBaskets";
import {
  draftBasketFromCart,
  draftBasketItemCount,
  draftBasketTotalAmd,
  saveDraftBasket,
} from "@/services/draftBaskets";
import type { AppLanguage } from "@/services/language";
import {
  getRestaurantMenu,
  type FoodMenuItem,
} from "@/services/foodOrders";

/**
 * Vonix Smart Habits engine.
 *
 * Persists real user behavior on-device (AsyncStorage, safe fallbacks):
 *  - place visits (ride/cargo/moped destinations) with visit counts,
 *  - past restaurant & store orders (items + AMD totals, split by vertical),
 *  - recent unified-search queries.
 *
 * Everything here is best-effort: reads return empty collections and writes
 * never throw, so a corrupted payload can never break startup or checkout.
 */

const HABITS_KEY = "vonix.passenger.habits.v1";
const MAX_PLACE_VISITS = 12;
const MAX_ORDERS = 15;
const MAX_SEARCHES = 10;

export type HabitPlaceVisit = {
  key: string;
  label: string;
  place: VonixPlace;
  visitCount: number;
  lastVisitedAt: string;
};

export type HabitOrderVertical = "restaurants" | "magasins";

export type HabitOrder = {
  id: string;
  vertical: HabitOrderVertical;
  merchantId: string;
  merchantName: string;
  merchantImageUrl: string | null;
  storeCategory: string | null;
  retailCategory: string | null;
  deliveryMinutes: number;
  items: DraftBasketItem[];
  totalAmd: number;
  orderedAt: string;
};

export type ReorderableMerchant = {
  merchantId: string;
  merchantName: string;
  merchantImageUrl: string | null;
  storeCategory: string | null;
  retailCategory: string | null;
  deliveryMinutes: number;
  lastOrderedAt: string;
  timesOrdered: number;
  lifetimeTotalAmd: number;
  items: DraftBasketItem[];
};

export type HabitSearch = {
  query: string;
  searchedAt: string;
};

type HabitsState = {
  places: HabitPlaceVisit[];
  orders: HabitOrder[];
  searches: HabitSearch[];
};

const EMPTY_STATE: HabitsState = { places: [], orders: [], searches: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function placeKey(place: VonixPlace): string {
  const { lat, lng } = place.location;
  return `${lat.toFixed(5)},${lng.toFixed(5)}`;
}

function validCoordinate(value: unknown): boolean {
  return (
    isRecord(value) &&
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

function isPlaceVisit(value: unknown): value is HabitPlaceVisit {
  if (!isRecord(value)) return false;
  const place = value.place as Partial<VonixPlace> | undefined;
  return (
    typeof value.key === "string" &&
    typeof value.label === "string" &&
    value.label.trim().length > 0 &&
    typeof value.visitCount === "number" &&
    value.visitCount > 0 &&
    typeof value.lastVisitedAt === "string" &&
    Number.isFinite(Date.parse(value.lastVisitedAt)) &&
    typeof place?.description === "string" &&
    validCoordinate(place?.location)
  );
}

function isDraftBasketItem(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const item = value.item as Partial<FoodMenuItem> | undefined;
  return (
    typeof value.key === "string" &&
    typeof value.menuItemId === "string" &&
    typeof value.quantity === "number" &&
    value.quantity > 0 &&
    Array.isArray(value.selectedAddons) &&
    isRecord(item) &&
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    typeof item.priceAmd === "number" &&
    Number.isFinite(item.priceAmd)
  );
}

function isHabitOrder(value: unknown): value is HabitOrder {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    (value.vertical === "restaurants" || value.vertical === "magasins") &&
    typeof value.merchantId === "string" &&
    typeof value.merchantName === "string" &&
    Array.isArray(value.items) &&
    value.items.length > 0 &&
    value.items.every(isDraftBasketItem) &&
    typeof value.totalAmd === "number" &&
    Number.isFinite(value.totalAmd) &&
    typeof value.orderedAt === "string" &&
    Number.isFinite(Date.parse(value.orderedAt))
  );
}

function isHabitSearch(value: unknown): value is HabitSearch {
  return (
    isRecord(value) &&
    typeof value.query === "string" &&
    value.query.trim().length >= 2 &&
    typeof value.searchedAt === "string" &&
    Number.isFinite(Date.parse(value.searchedAt))
  );
}

async function loadHabits(): Promise<HabitsState> {
  try {
    const serialized = await AsyncStorage.getItem(HABITS_KEY);
    if (!serialized) return EMPTY_STATE;
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed)) return EMPTY_STATE;
    return {
      places: Array.isArray(parsed.places)
        ? parsed.places.filter(isPlaceVisit).slice(0, MAX_PLACE_VISITS)
        : [],
      orders: Array.isArray(parsed.orders)
        ? parsed.orders.filter(isHabitOrder).slice(0, MAX_ORDERS)
        : [],
      searches: Array.isArray(parsed.searches)
        ? parsed.searches.filter(isHabitSearch).slice(0, MAX_SEARCHES)
        : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

async function saveHabits(state: HabitsState): Promise<void> {
  try {
    await AsyncStorage.setItem(HABITS_KEY, JSON.stringify(state));
  } catch {
    // Persistence is best-effort; never break the caller.
  }
}

/* ---------------------------------- places --------------------------------- */

/** Records a visited/booked destination. Safe to call fire-and-forget. */
export async function recordPlaceVisit(
  label: string,
  place: VonixPlace,
): Promise<void> {
  const normalizedLabel = label.trim();
  if (!normalizedLabel || !validCoordinate(place.location)) return;
  const state = await loadHabits();
  const key = placeKey(place);
  const now = new Date().toISOString();
  const existing = state.places.find((entry) => entry.key === key);
  const visit: HabitPlaceVisit = existing
    ? {
        ...existing,
        label: normalizedLabel,
        place,
        visitCount: existing.visitCount + 1,
        lastVisitedAt: now,
      }
    : { key, label: normalizedLabel, place, visitCount: 1, lastVisitedAt: now };
  state.places = [
    visit,
    ...state.places.filter((entry) => entry.key !== key),
  ].slice(0, MAX_PLACE_VISITS);
  await saveHabits(state);
}

/** Most-visited places first (frequency, then recency). */
export async function getFrequentPlaces(
  limit = 6,
): Promise<HabitPlaceVisit[]> {
  const state = await loadHabits();
  return [...state.places]
    .sort(
      (a, b) =>
        b.visitCount - a.visitCount ||
        Date.parse(b.lastVisitedAt) - Date.parse(a.lastVisitedAt),
    )
    .slice(0, limit);
}

/* ---------------------------------- orders --------------------------------- */

export type RecordOrderInput = {
  vertical: HabitOrderVertical;
  merchantId: string;
  merchantName: string;
  merchantImageUrl?: string | null;
  storeCategory?: string | null;
  retailCategory?: string | null;
  deliveryMinutes?: number;
  items: DraftBasketItem[];
  totalAmd?: number;
  orderedAt?: string;
};

/** Records a completed order so it can power "Order again" shelves. */
export async function recordHabitOrder(input: RecordOrderInput): Promise<void> {
  if (
    !input.merchantId ||
    !input.merchantName ||
    !input.items.length ||
    input.items.some((item) => !isDraftBasketItem(item))
  ) {
    return;
  }
  const state = await loadHabits();
  const order: HabitOrder = {
    id: `${input.merchantId}-${Date.now()}`,
    vertical: input.vertical,
    merchantId: input.merchantId,
    merchantName: input.merchantName,
    merchantImageUrl: input.merchantImageUrl ?? null,
    storeCategory: input.storeCategory ?? null,
    retailCategory: input.retailCategory ?? null,
    deliveryMinutes: input.deliveryMinutes ?? 30,
    items: input.items.map((item) => ({ ...item })),
    totalAmd:
      typeof input.totalAmd === "number" && Number.isFinite(input.totalAmd)
        ? input.totalAmd
        : draftBasketTotalAmd(input.items),
    orderedAt: input.orderedAt ?? new Date().toISOString(),
  };
  state.orders = [order, ...state.orders].slice(0, MAX_ORDERS);
  await saveHabits(state);
}

/** Past orders, newest first, optionally scoped to one vertical. */
export async function getHabitOrders(
  vertical?: HabitOrderVertical,
): Promise<HabitOrder[]> {
  const state = await loadHabits();
  const orders = vertical
    ? state.orders.filter((order) => order.vertical === vertical)
    : state.orders;
  return [...orders].sort(
    (a, b) => Date.parse(b.orderedAt) - Date.parse(a.orderedAt),
  );
}

/**
 * Groups past orders by merchant (latest order wins for the item snapshot)
 * so each merchant appears once in an "Order again" shelf.
 */
export async function getReorderableMerchants(
  vertical: HabitOrderVertical,
  limit = 10,
): Promise<ReorderableMerchant[]> {
  const orders = await getHabitOrders(vertical);
  const byMerchant = new Map<string, ReorderableMerchant>();
  for (const order of orders) {
    const existing = byMerchant.get(order.merchantId);
    if (existing) {
      existing.timesOrdered += 1;
      existing.lifetimeTotalAmd += order.totalAmd;
      continue;
    }
    byMerchant.set(order.merchantId, {
      merchantId: order.merchantId,
      merchantName: order.merchantName,
      merchantImageUrl: order.merchantImageUrl,
      storeCategory: order.storeCategory,
      retailCategory: order.retailCategory,
      deliveryMinutes: order.deliveryMinutes,
      lastOrderedAt: order.orderedAt,
      timesOrdered: 1,
      lifetimeTotalAmd: order.totalAmd,
      items: order.items,
    });
  }
  return [...byMerchant.values()]
    .sort(
      (a, b) =>
        Date.parse(b.lastOrderedAt) - Date.parse(a.lastOrderedAt) ||
        b.timesOrdered - a.timesOrdered,
    )
    .slice(0, limit);
}

/* --------------------------------- searches -------------------------------- */

export async function recordSearch(query: string): Promise<void> {
  const normalized = query.trim();
  if (normalized.length < 2) return;
  const state = await loadHabits();
  const lowered = normalized.toLowerCase();
  state.searches = [
    { query: normalized, searchedAt: new Date().toISOString() },
    ...state.searches.filter(
      (entry) => entry.query.toLowerCase() !== lowered,
    ),
  ].slice(0, MAX_SEARCHES);
  await saveHabits(state);
}

export async function getRecentSearches(limit = 8): Promise<HabitSearch[]> {
  const state = await loadHabits();
  return state.searches.slice(0, limit);
}

/* ---------------------------------- reorder -------------------------------- */

/**
 * Rebuilds basket lines for a past order. When a fresh menu is supplied,
 * item names/prices/addons are re-resolved against it so reorder totals use
 * current ֏ prices; stored snapshots are the fallback for delisted items.
 */
export function buildReorderItems(
  stored: DraftBasketItem[],
  freshMenu: readonly FoodMenuItem[] | null,
): DraftBasketItem[] {
  return stored
    .map((line, index) => {
      const fresh = freshMenu?.find((menu) => menu.id === line.menuItemId);
      const baseItem = fresh ?? line.item;
      const optionGroups = fresh
        ? fresh.optionGroups
        : (line.item.optionGroups ?? []);
      const selectedAddons = line.selectedAddons
        .map((selection) => {
          const group = optionGroups.find((g) => g.id === selection.groupId);
          if (!group) return null;
          const optionIds = selection.optionIds.filter((id) =>
            group.options.some((option) => option.id === id),
          );
          return optionIds.length ? { groupId: selection.groupId, optionIds } : null;
        })
        .filter((selection): selection is NonNullable<typeof selection> =>
          Boolean(selection),
        );
      const addons = selectedAddons.flatMap((selection) => {
        const group = optionGroups.find((g) => g.id === selection.groupId);
        if (!group) return [];
        return selection.optionIds
          .map((id) => group.options.find((option) => option.id === id))
          .filter((option): option is NonNullable<typeof option> =>
            Boolean(option),
          );
      });
      return {
        key: `${baseItem.id}-reorder-${index}`,
        menuItemId: baseItem.id,
        quantity: line.quantity,
        selectedAddons,
        item: baseItem,
        addons: fresh ? addons : line.addons,
      };
    })
    .filter((line) => line.quantity > 0);
}

/**
 * Loads a merchant's latest past order into the draft basket (fresh menu
 * prices when reachable) so the storefront opens straight into the cart.
 */
export async function reorderMerchantToCart(
  merchant: ReorderableMerchant,
  language: AppLanguage,
): Promise<boolean> {
  let freshMenu: FoodMenuItem[] | null = null;
  try {
    const menu = await getRestaurantMenu(merchant.merchantId, language);
    freshMenu = menu.items;
  } catch {
    freshMenu = null;
  }
  const items = buildReorderItems(merchant.items, freshMenu);
  if (!items.length) return false;
  const draft = draftBasketFromCart({
    merchantId: merchant.merchantId,
    merchantName: merchant.merchantName,
    merchantImageUrl: merchant.merchantImageUrl,
    storeCategory: merchant.storeCategory,
    retailCategory: merchant.retailCategory,
    items,
    deliveryMinutes: merchant.deliveryMinutes,
  });
  if (!draft) return false;
  draft.itemCount = draftBasketItemCount(items);
  draft.totalAmd = draftBasketTotalAmd(items);
  await saveDraftBasket(draft);
  return true;
}

