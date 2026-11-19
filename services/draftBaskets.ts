import AsyncStorage from "@react-native-async-storage/async-storage";
import type { FoodAddon, FoodMenuItem } from "@/services/foodOrders";

export const DRAFT_BASKET_TTL_MS = 36 * 60 * 60 * 1000;
const STORAGE_KEY = "vonix.food.draftBaskets.v1";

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
  deliveryMinutes: number;
  updatedAt: string;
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
    typeof value.deliveryMinutes === "number" &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt))
  );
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
  const serialized = await AsyncStorage.getItem(STORAGE_KEY);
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
      isDraftBasket(value) &&
      now - Date.parse(value.updatedAt) <= DRAFT_BASKET_TTL_MS,
  );
  const expired = parsed.length - valid.length;
  if (expired > 0) {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(valid)).catch(
      () => undefined,
    );
  }
  return valid.sort(
    (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
  );
}

export async function saveDraftBasket(draft: DraftBasket): Promise<void> {
  const baskets = await loadDraftBaskets();
  const next = [
    draft,
    ...baskets.filter((basket) => basket.merchantId !== draft.merchantId),
  ];
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export async function deleteDraftBasket(merchantId: string): Promise<void> {
  const baskets = await loadDraftBaskets();
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(baskets.filter((basket) => basket.merchantId !== merchantId)),
  );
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
  deliveryMinutes: number;
}): DraftBasket | null {
  if (!input.items.length) return null;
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
    deliveryMinutes: input.deliveryMinutes,
    updatedAt: new Date().toISOString(),
  };
}
