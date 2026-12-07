import type { FoodMenuItem, FoodMenuResult } from "@/services/foodOrders";

const PLACEHOLDER_NAMES = new Set([
  "signature dish",
  "classic choice",
  "fresh salad",
  "demo item",
]);
const RAW_LOCALE_KEYS = new Set(["en", "ru", "hy", "fr"]);

export function isRawLocaleKey(value: unknown): boolean {
  return (
    typeof value === "string" &&
    RAW_LOCALE_KEYS.has(value.trim().toLowerCase())
  );
}

function isPlaceholderMenuItem(item: FoodMenuItem): boolean {
  const name = item.name.trim().toLocaleLowerCase();
  const description = item.description.trim().toLocaleLowerCase();
  return (
    PLACEHOLDER_NAMES.has(name) ||
    name.startsWith("demo item ") ||
    description.startsWith("demo ")
  );
}

export function customerFacingMenu(result: FoodMenuResult): {
  items: FoodMenuItem[];
  unavailable: boolean;
} {
  if (result.source === "bundled_catalog") {
    return { items: [], unavailable: true };
  }

  const items = result.items
    .filter(
      (item) => !isPlaceholderMenuItem(item) && !isRawLocaleKey(item.name),
    )
    .map((item) => {
      if (
        !isRawLocaleKey(item.description) &&
        !isRawLocaleKey(item.sectionName) &&
        !isRawLocaleKey(item.brand)
      ) {
        return item;
      }

      return {
        ...item,
        description: isRawLocaleKey(item.description) ? "" : item.description,
        sectionName: isRawLocaleKey(item.sectionName)
          ? undefined
          : item.sectionName,
        brand: isRawLocaleKey(item.brand) ? undefined : item.brand,
      };
    });
  return {
    items,
    unavailable: result.items.length > 0 && items.length === 0,
  };
}
