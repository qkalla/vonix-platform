import type { FoodRestaurant } from "@/services/foodOrders";

export const GROCERY_MARKET_CATEGORY_IDS = new Set([
  "groceries",
  "butchery",
  "bakery",
  "fruits_veg",
  "dairy_eggs",
  "drinks_water",
  "kids_baby",
  "organic_health",
  "household_cleaning",
  "pet_supplies",
  "seafood",
]);

export function isGroceryMarketCategory(categoryId: string): boolean {
  return GROCERY_MARKET_CATEGORY_IDS.has(categoryId);
}

export function isGroceryMarketStore(
  store: Pick<FoodRestaurant, "category" | "retailCategory">,
): boolean {
  return (
    store.category === "grocery" &&
    (store.retailCategory === undefined || store.retailCategory === "grocery")
  );
}
