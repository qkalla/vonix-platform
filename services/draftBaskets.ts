import AsyncStorage from "@react-native-async-storage/async-storage";
import { getAuthenticatedUserId } from "@/services/authState";
import type { FoodAddon, FoodMenuItem } from "@/services/foodOrders";

export const DRAFT_BASKET_TTL_MS = 48 * 60 * 60 * 1000;
const DRAFT_BASKET_KEY_PREFIX = "vonix.food.draftBaskets.v1";

function basketStorageKey(): string {
  const userId = getAuthenticatedUserId();
  return userId ? `${DRAFT_BASKET_KEY_PREFIX}.${userId}` : DRAFT_BASKET_KEY_PREFIX;
}

export type DraftBasketItem = {
  key: string;
  menuItemId: string;
  quantity: number;
  selectedAddons: { groupId: string; optionIds: string[] }[];
  item: FoodMenuItem;
  addons: FoodAddon[];
};

export type DraftBasket = {
  id: string;
  merchantId: string;
  merchantName: string;
  merchantImageUrl: string | null;
  storeCategory: string | null;
  retailCategory: string | null;
  items: DraftBasketItem[];
  itemCount: number;
  totalAmd: number;
  deliveryMinutes?: number;
  updatedAt: string;
  createdAt: string;
  expiresAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDraftBasket(value: unknown): value is DraftBasket {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.merchantId === "string" &&
    typeof value.merchantName === "string" &&
    Array.isArray(value.items) &&
    value.items.every(
      (item) =>
        isRecord(item) &&
        typeof item.key === "string" &&
        typeof item.menuItemId === "string" &&
        typeof item.quantity === "number" &&
        isRecord(item.item) &&
        typeof item.item.id === "string" &&
        typeof item.item.name === "string" &&
        typeof item.item.priceAmd === "number",
    ) &&
    typeof value.itemCount === "number" &&
    typeof value.totalAmd === "number" &&
    (value.deliveryMinutes === undefined ||
      (typeof value.deliveryMinutes === "number" &&
        Number.isInteger(value.deliveryMinutes) &&
        value.deliveryMinutes > 0)) &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    (value.createdAt === undefined ||
      (typeof value.createdAt === "string" &&
        Number.isFinite(Date.parse(value.createdAt)))) &&
    (value.expiresAt === undefined ||
      (typeof value.expiresAt === "string" &&
        Number.isFinite(Date.parse(value.expiresAt))))
  );
}

export function draftBasketExpiresAt(basket: DraftBasket): number {
  if (typeof basket.expiresAt === "string") {
    const parsed = Date.parse(basket.expiresAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  const created = typeof basket.createdAt === "string" ? Date.parse(basket.createdAt) : NaN;
  const base = Number.isFinite(created) ? created : Date.parse(basket.updatedAt);
  return base + DRAFT_BASKET_TTL_MS;
}

export function isDraftBasketExpired(basket: DraftBasket, now = Date.now()): boolean {
  return now >= draftBasketExpiresAt(basket);
}

export function draftBasketTotalAmd(items: readonly DraftBasketItem[]): number {
  return items.reduce((sum, line) => {
    const addonsTotal = (line.addons ?? []).reduce(
      (value, addon) => value + (addon?.priceAmd ?? 0),
      0,
    );
    return sum + ((line.item?.priceAmd ?? 0) + addonsTotal) * line.quantity;
  }, 0);
}

export function draftBasketItemCount(items: readonly DraftBasketItem[]): number {
  return items.reduce((sum, line) => sum + line.quantity, 0);
}

export async function loadDraftBaskets(): Promise<DraftBasket[]> {
  const serialized = await AsyncStorage.getItem(basketStorageKey());
  if (!serialized) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const now = Date.now();
  const valid = parsed.filter(
    (value): value is DraftBasket =>
      isDraftBasket(value) && !isDraftBasketExpired(value as DraftBasket, now),
  );
  const expired = parsed.length - valid.length;
  if (expired > 0) {
    await AsyncStorage.setItem(basketStorageKey(), JSON.stringify(valid)).catch(
      () => undefined,
    );
  }
  return valid.sort(
    (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
  );
}

export async function saveDraftBasket(draft: DraftBasket): Promise<void> {
  const baskets = await loadDraftBaskets();
  const existing = baskets.find((basket) => basket.merchantId === draft.merchantId);
  const createdAt =
    existing?.createdAt ?? draft.createdAt ?? new Date().toISOString();
  const expiresAt =
    existing?.expiresAt ??
    draft.expiresAt ??
    new Date(Date.parse(createdAt) + DRAFT_BASKET_TTL_MS).toISOString();
  const next = [
    { ...draft, createdAt, expiresAt },
    ...baskets.filter((basket) => basket.merchantId !== draft.merchantId),
  ];
  await AsyncStorage.setItem(basketStorageKey(), JSON.stringify(next));
}

/** Purge baskets past their 48h expiry; call on launch and app foreground. */
export async function purgeExpiredDraftBaskets(): Promise<number> {
  const serialized = await AsyncStorage.getItem(basketStorageKey());
  if (!serialized) return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    await AsyncStorage.removeItem(basketStorageKey()).catch(() => undefined);
    return 0;
  }
  if (!Array.isArray(parsed)) return 0;
  const now = Date.now();
  const valid = parsed.filter(
    (value) =>
      isDraftBasket(value) &&
      !isDraftBasketExpired(value as DraftBasket, now),
  );
  const purged = parsed.length - valid.length;
  if (purged > 0) {
    await AsyncStorage.setItem(basketStorageKey(), JSON.stringify(valid)).catch(
      () => undefined,
    );
  }
  return purged;
}

export async function deleteDraftBasket(merchantId: string): Promise<void> {
  const baskets = await loadDraftBaskets();
  await AsyncStorage.setItem(
    basketStorageKey(),
    JSON.stringify(baskets.filter((basket) => basket.merchantId !== merchantId)),
  );
}

export async function clearAllDraftBaskets(): Promise<void> {
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const basketKeys = allKeys.filter((key) =>
      key.startsWith(DRAFT_BASKET_KEY_PREFIX),
    );
    await AsyncStorage.multiRemove(basketKeys);
  } catch {
    // Ignore storage errors during cleanup.
  }
}

export async function findDraftBasket(
  merchantId: string,
): Promise<DraftBasket | null> {
  const baskets = await loadDraftBaskets();
  return baskets.find((basket) => basket.merchantId === merchantId) ?? null;
}

export function draftBasketFromCart(input: {
  merchantId: string;
  merchantName: string;
  merchantImageUrl: string | null;
  storeCategory: string | null;
  retailCategory: string | null;
  items: DraftBasketItem[];
  deliveryMinutes?: number;
  createdAt?: string;
}): DraftBasket | null {
  if (!input.items.length) return null;
  const createdAt = input.createdAt ?? new Date().toISOString();
  return {
    id: input.merchantId,
    merchantId: input.merchantId,
    merchantName: input.merchantName,
    merchantImageUrl: input.merchantImageUrl,
    storeCategory: input.storeCategory,
    retailCategory: input.retailCategory,
    items: input.items,
    itemCount: draftBasketItemCount(input.items),
    totalAmd: draftBasketTotalAmd(input.items),
    ...(input.deliveryMinutes !== undefined
      ? { deliveryMinutes: input.deliveryMinutes }
      : {}),
    updatedAt: new Date().toISOString(),
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + DRAFT_BASKET_TTL_MS).toISOString(),
  };
}
