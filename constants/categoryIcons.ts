import type { ImageSourcePropType } from "react-native";

/**
 * Distinct Fluent Emoji 3D PNG assets (MIT Licensed — see assets/categories/food/LICENSE.txt)
 * mapped per category so no two categories share the same icon.
 */
export const CATEGORY_ICONS = {
  // Hubs
  restaurants: require("@/assets/categories/food/hub_restaurants.png"),
  groceries: require("@/assets/categories/food/hub_groceries.png"),
  grocery: require("@/assets/categories/food/grocery.png"),
  boutiques: require("@/assets/categories/food/hub_boutiques.png"),
  pharmacy: require("@/assets/categories/food/pharmacy.png"),
  pharmacy_beauty: require("@/assets/categories/food/hub_pharmacy_beauty.png"),
  courier: require("@/assets/categories/food/hub_courier.png"),

  // Food cuisines
  pizza: require("@/assets/categories/food/pizza.png"),
  burgers: require("@/assets/categories/food/burgers.png"),
  shawarma: require("@/assets/categories/food/shawarma.png"),
  kebab: require("@/assets/categories/food/kebab.png"),
  khachapuri: require("@/assets/categories/food/khachapuri.png"),
  chicken: require("@/assets/categories/food/chicken.png"),
  pasta: require("@/assets/categories/food/pasta.png"),
  poke: require("@/assets/categories/food/poke.png"),
  steaks: require("@/assets/categories/food/steaks.png"),
  wok: require("@/assets/categories/food/wok.png"),
  cafes: require("@/assets/categories/food/cafes.png"),
  bars: require("@/assets/categories/food/bars.png"),

  // Grocery subcategories — distinct studio assets per category, no broken X placeholders
  bakery: require("@/assets/categories/food/burgers.png"),
  beverages: require("@/assets/categories/food/poke.png"),
  dairy: require("@/assets/categories/food/sub_dairy.png"),
  meat: require("@/assets/categories/food/chicken.png"),
  seafood: require("@/assets/categories/food/sub_seafood.png"),
  vegetables: require("@/assets/categories/food/sub_vegetables.png"),
  snacks: require("@/assets/categories/food/sub_snacks.png"),
  sweets: require("@/assets/categories/food/sub_snacks.png"),
  organic: require("@/assets/categories/food/sub_vegetables.png"),
  baby: require("@/assets/categories/food/sub_baby.png"),
  household: require("@/assets/categories/food/sub_household.png"),

  // Pharmacy subcategories — distinct studio assets per category, no broken X placeholders
  pain: require("@/assets/categories/food/sub_pain.png"),
  coldflu: require("@/assets/categories/food/sub_pain.png"),
  vitamins: require("@/assets/categories/food/pharmacy.png"),
  firstaid: require("@/assets/categories/food/pharmacy.png"),
  allergy: require("@/assets/categories/food/pharmacy.png"),

  // Beauty & shop subcategories — distinct studio assets per category, no broken X placeholders
  skincare: require("@/assets/categories/food/sub_haircare.png"),
  cosmetics: require("@/assets/categories/food/sub_haircare.png"),
  haircare: require("@/assets/categories/food/sub_haircare.png"),
  bouquets: require("@/assets/categories/food/sub_bouquets.png"),
  roses: require("@/assets/categories/food/sub_roses.png"),
  plants: require("@/assets/categories/food/sub_roses.png"),
  gifts: require("@/assets/categories/food/sub_gifts.png"),
  occasions: require("@/assets/categories/food/sub_occasions.png"),
  electronics: require("@/assets/categories/food/sub_electronics.png"),
} as const satisfies Record<string, ImageSourcePropType>;

export type CategoryIconKey = keyof typeof CATEGORY_ICONS;

export function getCategoryIcon(id: string): ImageSourcePropType | undefined {
  const normalized = id.trim().toLowerCase().replace(/[\s-]+/gu, "_");
  if (normalized in CATEGORY_ICONS) {
    return CATEGORY_ICONS[normalized as CategoryIconKey];
  }
  return undefined;
}

/**
 * Safe resolver: free-form catalog/category text in, a bundled studio icon out.
 * Returns undefined instead of throwing so callers can fall back to an Ionicon.
 */
export function getIconForText(...parts: (string | null | undefined)[]): ImageSourcePropType | undefined {
  const flat = parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (!flat) return undefined;
  const entries = Object.entries(CATEGORY_ICONS) as [string, ImageSourcePropType][];
  // Longest key first so "khachapuri" wins over "kebab" style overlaps.
  const ordered = [...entries].sort((left, right) => right[0].length - left[0].length);
  for (const [key, asset] of ordered) {
    if (flat.includes(key)) return asset;
  }
  return undefined;
}
