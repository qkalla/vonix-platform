import type { ImageSourcePropType } from "react-native";
import { CATEGORY_VISUALS, getCategoryVisual } from "@/services/categoryVisuals";

/**
 * Standardized transparent 3D PNG assets (assets/3d/categories/) mapped per category
 * so no two categories share a misleading duplicate asset.
 */
export const CATEGORY_ICONS = {
  // Hubs
  restaurants: require("@/assets/3d/categories/hub_restaurants.png"),
  groceries: require("@/assets/3d/categories/hub_groceries.png"),
  grocery: require("@/assets/3d/categories/grocery.png"),
  boutiques: require("@/assets/3d/categories/hub_boutiques.png"),
  pharmacy: require("@/assets/3d/categories/pharmacy.png"),
  pharmacy_beauty: require("@/assets/3d/categories/beauty.png"),
  courier: require("@/assets/3d/categories/hub_courier.png"),

  // Food cuisines
  pizza: require("@/assets/3d/categories/pizza.png"),
  burgers: require("@/assets/3d/categories/burgers.png"),
  shawarma: require("@/assets/3d/categories/shawarma.png"),
  kebab: require("@/assets/3d/categories/kebab.png"),
  khachapuri: require("@/assets/3d/categories/khachapuri.png"),
  chicken: require("@/assets/3d/categories/chicken.png"),
  pasta: require("@/assets/3d/categories/pasta.png"),
  poke: require("@/assets/3d/categories/poke.png"),
  steaks: require("@/assets/3d/categories/steaks.png"),
  wok: require("@/assets/3d/categories/wok.png"),
  cafes: require("@/assets/3d/categories/coffee_tea.png"),
  bars: require("@/assets/3d/categories/bars.png"),
  soups: require("@/assets/3d/food_ramen.png"),

  // Market & shop departments
  dairy: require("@/assets/3d/categories/dairy_eggs.png"),
  seafood: require("@/assets/3d/categories/seafood.png"),
  vegetables: require("@/assets/3d/categories/fruits_veg.png"),
  snacks: require("@/assets/3d/categories/snacks.png"),
  baby: require("@/assets/3d/categories/baby_kids.png"),
  household: require("@/assets/3d/categories/household.png"),
  pain: require("@/assets/3d/categories/pain.png"),
  haircare: require("@/assets/3d/categories/haircare.png"),
  bouquets: require("@/assets/3d/categories/bouquets.png"),
  roses: require("@/assets/3d/categories/roses.png"),
  gifts: require("@/assets/3d/categories/gifts.png"),
  occasions: require("@/assets/3d/categories/occasions.png"),
  electronics: require("@/assets/3d/categories/electronics.png"),
} as const satisfies Record<string, ImageSourcePropType>;

export type CategoryIconKey = keyof typeof CATEGORY_ICONS;

export function getCategoryIcon(id: string): ImageSourcePropType | undefined {
  const visual = getCategoryVisual(id);
  if (visual?.source) return visual.source;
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
  const entries = Object.entries(CATEGORY_VISUALS);
  const ordered = [...entries].sort((left, right) => right[0].length - left[0].length);
  for (const [key, visual] of ordered) {
    if (visual.source && flat.includes(key)) return visual.source;
  }
  return undefined;
}
