import type { FoodMenuItem, FoodMenuResult } from "@/services/foodOrders";

const PLACEHOLDER_NAMES = new Set([
  "signature dish",
  "classic choice",
  "fresh salad",
  "demo item",
]);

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

  const items = result.items.filter((item) => !isPlaceholderMenuItem(item));
  return {
    items,
    unavailable: result.items.length > 0 && items.length === 0,
  };
}
