import type { ImageSourcePropType } from "react-native";
import { CATEGORY_VISUALS, getCategoryVisual } from "@/services/categoryVisuals";

/**
 * Unified 3D category artwork registry — one exact real 3D render per
 * category across Food, Market, Pharmacy, Shops and Beauty. Mirrors the
 * mapping used by `constants/fluentCategories.ts` so every card (customer
 * rails, filters and the Vonix Business category pickers) shows the same
 * true model for a category name. No vector fallbacks, no duplicate candy
 * (`sweets.png`) icons.
 */
export const CATEGORY_ICONS = {
  // Hubs
  restaurants: require("@/assets/3d/categories/hub_restaurants.png"),
  groceries: require("@/assets/3d/categories/hub_groceries.png"),
  grocery: require("@/assets/3d/categories/grocery.png"),
  boutiques: require("@/assets/3d/categories/hub_boutiques.png"),
  pharmacy: require("@/assets/3d/categories/pharmacy.png"),
  beauty: require("@/assets/3d/categories/beauty.png"),

  // Food cuisines
  pizza: require("@/assets/3d/categories/pizza.png"),
  burgers: require("@/assets/3d/categories/burgers.png"),
  shawarma: require("@/assets/3d/categories/shawarma.png"),
  kebab: require("@/assets/3d/categories/kebab.png"),
  khachapuri: require("@/assets/3d/categories/khachapuri.png"),
  armenian_cuisine: require("@/assets/categories/food/armenian_cuisine.png"),
  sushi: require("@/assets/categories/food/sushi_japanese.png"),
  sushi_japanese: require("@/assets/categories/food/sushi_japanese.png"),
  chicken: require("@/assets/categories/food/fried_chicken_fastfood.png"),
  fried_chicken_fastfood: require("@/assets/categories/food/fried_chicken_fastfood.png"),
  pasta: require("@/assets/3d/categories/pasta.png"),
  pasta_italian: require("@/assets/3d/categories/pasta.png"),
  asian_wok: require("@/assets/3d/categories/wok.png"),
  wok: require("@/assets/3d/categories/wok.png"),
  steaks: require("@/assets/3d/categories/steaks.png"),
  poke: require("@/assets/3d/categories/poke.png"),
  salads: require("@/assets/categories/food/salads.png"),
  salads_healthy: require("@/assets/categories/food/salads.png"),
  soups: require("@/assets/categories/food/soups_stews.png"),
  soups_stews: require("@/assets/categories/food/soups_stews.png"),
  breakfast: require("@/assets/categories/food/breakfast_brunch.png"),
  breakfast_brunch: require("@/assets/categories/food/breakfast_brunch.png"),
  desserts: require("@/assets/categories/food/desserts.png"),
  desserts_cakes: require("@/assets/categories/food/desserts.png"),
  ice_cream: require("@/assets/categories/food/ice_cream.png"),
  coffee_tea: require("@/assets/3d/categories/coffee_tea.png"),
  cafes: require("@/assets/3d/categories/coffee_tea.png"),
  drinks: require("@/assets/categories/food/drinks.png"),
  fresh_juices_smoothies: require("@/assets/categories/food/drinks.png"),

  // Market / grocery departments
  fruits_veg: require("@/assets/3d/categories/fruits_veg.png"),
  dairy_eggs: require("@/assets/3d/categories/dairy_eggs.png"),
  bakery: require("@/assets/categories/market/bakery.png"),
  meat: require("@/assets/categories/market/meat.png"),
  butchery: require("@/assets/categories/market/meat.png"),
  seafood: require("@/assets/3d/categories/seafood.png"),
  drinks_water: require("@/assets/categories/market/drinks_water.png"),
  snacks: require("@/assets/3d/categories/snacks.png"),
  sweets: require("@/assets/categories/market/sweets.png"),
  household: require("@/assets/3d/categories/household.png"),
  household_cleaning: require("@/assets/3d/categories/household.png"),
  baby: require("@/assets/3d/categories/baby_kids.png"),
  baby_kids: require("@/assets/3d/categories/baby_kids.png"),
  kids_baby: require("@/assets/3d/categories/baby_kids.png"),
  organic_health: require("@/assets/categories/market/organic_health.png"),
  pet_supplies: require("@/assets/categories/market/pet_supplies.png"),

  // Pharmacy
  pain: require("@/assets/3d/categories/pain.png"),
  vitamins: require("@/assets/categories/food/sub_vitamins.png"),
  firstaid: require("@/assets/categories/food/sub_firstaid.png"),

  // Shops
  bouquets: require("@/assets/3d/categories/bouquets.png"),
  flowers: require("@/assets/3d/categories/bouquets.png"),
  roses: require("@/assets/3d/categories/roses.png"),
  gifts: require("@/assets/3d/categories/gifts.png"),
  gifts_stationery: require("@/assets/3d/categories/gifts.png"),
  electronics: require("@/assets/3d/categories/electronics.png"),
  fashion: require("@/assets/categories/market/womens_fashion.png"),
  womens_fashion: require("@/assets/categories/market/womens_fashion.png"),
  home_decor: require("@/assets/categories/market/home_decor.png"),

  // Beauty
  haircare: require("@/assets/3d/categories/haircare.png"),
  salon_barber: require("@/assets/3d/categories/haircare.png"),
  skincare: require("@/assets/categories/food/sub_skincare.png"),
  cosmetics: require("@/assets/categories/food/sub_cosmetics.png"),
} as const satisfies Record<string, ImageSourcePropType>;

export type CategoryIconKey = keyof typeof CATEGORY_ICONS;

export function getCategoryIcon(id: string): ImageSourcePropType | undefined {
  const normalized = id.trim().toLowerCase().replace(/[\s-]+/gu, "_");
  if (normalized === "chicken" || normalized === "fried_chicken_fastfood") {
    return CATEGORY_ICONS.fried_chicken_fastfood;
  }
  const visual = getCategoryVisual(id);
  if (visual?.source) return visual.source;
  if (normalized in CATEGORY_ICONS) {
    return CATEGORY_ICONS[normalized as CategoryIconKey];
  }
  return undefined;
}

/**
 * Safe resolver: free-form catalog/category text in, a bundled studio icon out.
 * Returns undefined instead of throwing so callers can show a neutral
 * placeholder — never a vector `[X]` icon.
 */
export function getIconForText(
  ...parts: (string | null | undefined)[]
): ImageSourcePropType | undefined {
  const flat = parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (!flat) return undefined;
  if (/\b(?:fried\s+)?chicken\b|\bpoultry\b/u.test(flat)) {
    return CATEGORY_ICONS.fried_chicken_fastfood;
  }
  const entries = Object.entries(CATEGORY_VISUALS);
  const ordered = [...entries].sort((left, right) => right[0].length - left[0].length);
  for (const [key, visual] of ordered) {
    if (visual.source && flat.includes(key)) return visual.source;
  }
  return undefined;
}
