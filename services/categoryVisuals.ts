import type Ionicons from "@expo/vector-icons/Ionicons";
import type { ImageSourcePropType, ImageStyle, ViewStyle } from "react-native";

export type CategoryVisualGroup = "food" | "market" | "hub";

export type FoodCategoryId =
  | "burgers"
  | "pizza"
  | "shawarma"
  | "kebab"
  | "sushi"
  | "salads"
  | "soups"
  | "pasta"
  | "bakery"
  | "desserts"
  | "coffee_tea"
  | "drinks"
  | "combo_meals";

export type MarketDepartmentId =
  | "promotions"
  | "fruits_veg"
  | "dairy_eggs"
  | "meat_poultry"
  | "frozen"
  | "beverages"
  | "snacks"
  | "household"
  | "baby_kids"
  | "pets"
  | "pharmacy"
  | "beauty"
  | "jewelry"
  | "electronics";

export type CategoryVisual = {
  id: string;
  group: CategoryVisualGroup;
  /** Standardized 35-degree isometric transparent 3D PNG cutout in assets/3d/categories/ */
  source?: ImageSourcePropType;
  /** Crisp vector fallback when a dedicated 3D render is not yet generated */
  iconName: keyof typeof Ionicons.glyphMap;
  accentColor: string;
};

/**
 * Shared container & image styles for 3D category visuals:
 * - Zero clipping (`overflow: "visible"`)
 * - Subtle elevation shadow compatible with Light (#F5F7FA) & Dark (#0F1115)
 * - `resizeMode="contain"` on the rendered Image
 */
export const CATEGORY_VISUAL_CONTAINER_STYLE: ViewStyle = {
  alignItems: "center",
  justifyContent: "center",
  overflow: "visible",
  shadowColor: "#000000",
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.14,
  shadowRadius: 8,
  elevation: 3,
};

export const CATEGORY_VISUAL_IMAGE_STYLE: ImageStyle = {
  width: "100%",
  height: "100%",
};

export const FOOD_CATEGORY_VISUALS: Record<FoodCategoryId, CategoryVisual> = {
  burgers: {
    id: "burgers",
    group: "food",
    source: require("@/assets/3d/categories/burgers.png"),
    iconName: "fast-food-outline",
    accentColor: "#F59E0B",
  },
  pizza: {
    id: "pizza",
    group: "food",
    source: require("@/assets/3d/categories/pizza.png"),
    iconName: "pizza-outline",
    accentColor: "#EF4444",
  },
  shawarma: {
    id: "shawarma",
    group: "food",
    source: require("@/assets/3d/categories/shawarma.png"),
    iconName: "restaurant-outline",
    accentColor: "#F97316",
  },
  kebab: {
    id: "kebab",
    group: "food",
    source: require("@/assets/3d/categories/kebab.png"),
    iconName: "flame-outline",
    accentColor: "#DC2626",
  },
  sushi: {
    id: "sushi",
    group: "food",
    source: require("@/assets/categories/food/sushi.png"),
    iconName: "fish-outline",
    accentColor: "#EC4899",
  },
  salads: {
    id: "salads",
    group: "food",
    source: require("@/assets/categories/food/salads.png"),
    iconName: "leaf-outline",
    accentColor: "#10B981",
  },
  soups: {
    id: "soups",
    group: "food",
    source: require("@/assets/3d/food_ramen.png"),
    iconName: "cafe-outline",
    accentColor: "#EA580C",
  },
  pasta: {
    id: "pasta",
    group: "food",
    source: require("@/assets/3d/categories/pasta.png"),
    iconName: "restaurant-outline",
    accentColor: "#D97706",
  },
  bakery: {
    id: "bakery",
    group: "food",
    source: require("@/assets/categories/market/bakery.png"),
    iconName: "nutrition-outline",
    accentColor: "#B45309",
  },
  desserts: {
    id: "desserts",
    group: "food",
    source: require("@/assets/categories/food/desserts.png"),
    iconName: "ice-cream-outline",
    accentColor: "#DB2777",
  },
  coffee_tea: {
    id: "coffee_tea",
    group: "food",
    source: require("@/assets/3d/categories/coffee_tea.png"),
    iconName: "cafe-outline",
    accentColor: "#78350F",
  },
  drinks: {
    id: "drinks",
    group: "food",
    source: require("@/assets/categories/food/drinks.png"),
    iconName: "wine-outline",
    accentColor: "#0284C7",
  },
  combo_meals: {
    id: "combo_meals",
    group: "food",
    iconName: "fast-food-outline",
    accentColor: "#7C3AED",
  },
};

export const MARKET_DEPARTMENT_VISUALS: Record<
  MarketDepartmentId,
  CategoryVisual
> = {
  promotions: {
    id: "promotions",
    group: "market",
    iconName: "pricetag-outline",
    accentColor: "#EF4444",
  },
  fruits_veg: {
    id: "fruits_veg",
    group: "market",
    source: require("@/assets/categories/market/vegetables.png"),
    iconName: "leaf-outline",
    accentColor: "#16A34A",
  },
  dairy_eggs: {
    id: "dairy_eggs",
    group: "market",
    source: require("@/assets/categories/market/dairy.png"),
    iconName: "egg-outline",
    accentColor: "#0EA5E9",
  },
  meat_poultry: {
    id: "meat_poultry",
    group: "market",
    source: require("@/assets/categories/market/meat.png"),
    iconName: "flame-outline",
    accentColor: "#B91C1C",
  },
  frozen: {
    id: "frozen",
    group: "market",
    iconName: "snow-outline",
    accentColor: "#06B6D4",
  },
  beverages: {
    id: "beverages",
    group: "market",
    source: require("@/assets/categories/market/beverages.png"),
    iconName: "water-outline",
    accentColor: "#2563EB",
  },
  snacks: {
    id: "snacks",
    group: "market",
    source: require("@/assets/categories/market/sweets.png"),
    iconName: "sparkles-outline",
    accentColor: "#F59E0B",
  },
  household: {
    id: "household",
    group: "market",
    source: require("@/assets/categories/market/household.png"),
    iconName: "home-outline",
    accentColor: "#4F46E5",
  },
  baby_kids: {
    id: "baby_kids",
    group: "market",
    source: require("@/assets/categories/market/baby.png"),
    iconName: "happy-outline",
    accentColor: "#EC4899",
  },
  pets: {
    id: "pets",
    group: "market",
    iconName: "paw-outline",
    accentColor: "#9333EA",
  },
  pharmacy: {
    id: "pharmacy",
    group: "market",
    source: require("@/assets/categories/market/pharmacy.png"),
    iconName: "medkit-outline",
    accentColor: "#10B981",
  },
  beauty: {
    id: "beauty",
    group: "market",
    source: require("@/assets/3d/categories/beauty.png"),
    iconName: "sparkles-outline",
    accentColor: "#E11D48",
  },
  jewelry: {
    id: "jewelry",
    group: "market",
    iconName: "diamond-outline",
    accentColor: "#8B5CF6",
  },
  electronics: {
    id: "electronics",
    group: "market",
    source: require("@/assets/3d/categories/electronics.png"),
    iconName: "hardware-chip-outline",
    accentColor: "#2563EB",
  },
};

export const EXTRA_CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  restaurants: {
    id: "restaurants",
    group: "hub",
    source: require("@/assets/3d/categories/hub_restaurants.png"),
    iconName: "restaurant-outline",
    accentColor: "#EA580C",
  },
  groceries: {
    id: "groceries",
    group: "hub",
    source: require("@/assets/3d/categories/hub_groceries.png"),
    iconName: "basket-outline",
    accentColor: "#16A34A",
  },
  grocery: {
    id: "grocery",
    group: "hub",
    source: require("@/assets/3d/categories/grocery.png"),
    iconName: "basket-outline",
    accentColor: "#16A34A",
  },
  boutiques: {
    id: "boutiques",
    group: "hub",
    source: require("@/assets/3d/categories/hub_boutiques.png"),
    iconName: "bag-outline",
    accentColor: "#8B5CF6",
  },
  courier: {
    id: "courier",
    group: "hub",
    source: require("@/assets/3d/categories/hub_courier.png"),
    iconName: "cube-outline",
    accentColor: "#2563EB",
  },
  khachapuri: {
    id: "khachapuri",
    group: "food",
    source: require("@/assets/3d/categories/khachapuri.png"),
    iconName: "pizza-outline",
    accentColor: "#D97706",
  },
  chicken: {
    id: "chicken",
    group: "food",
    source: require("@/assets/3d/categories/chicken.png"),
    iconName: "flame-outline",
    accentColor: "#EA580C",
  },
  poke: {
    id: "poke",
    group: "food",
    source: require("@/assets/3d/categories/poke.png"),
    iconName: "leaf-outline",
    accentColor: "#10B981",
  },
  steaks: {
    id: "steaks",
    group: "food",
    source: require("@/assets/3d/categories/steaks.png"),
    iconName: "flame-outline",
    accentColor: "#B91C1C",
  },
  wok: {
    id: "wok",
    group: "food",
    source: require("@/assets/3d/categories/wok.png"),
    iconName: "restaurant-outline",
    accentColor: "#EA580C",
  },
  bars: {
    id: "bars",
    group: "food",
    source: require("@/assets/3d/categories/bars.png"),
    iconName: "wine-outline",
    accentColor: "#7C3AED",
  },
  seafood: {
    id: "seafood",
    group: "market",
    source: require("@/assets/categories/market/seafood.png"),
    iconName: "fish-outline",
    accentColor: "#0284C7",
  },
  haircare: {
    id: "haircare",
    group: "market",
    source: require("@/assets/3d/categories/haircare.png"),
    iconName: "sparkles-outline",
    accentColor: "#DB2777",
  },
  gifts: {
    id: "gifts",
    group: "market",
    source: require("@/assets/3d/categories/gifts.png"),
    iconName: "gift-outline",
    accentColor: "#E11D48",
  },
  roses: {
    id: "roses",
    group: "market",
    source: require("@/assets/3d/categories/roses.png"),
    iconName: "flower-outline",
    accentColor: "#E11D48",
  },
  bouquets: {
    id: "bouquets",
    group: "market",
    source: require("@/assets/3d/categories/bouquets.png"),
    iconName: "flower-outline",
    accentColor: "#EC4899",
  },
  pain: {
    id: "pain",
    group: "market",
    source: require("@/assets/3d/categories/pain.png"),
    iconName: "medkit-outline",
    accentColor: "#10B981",
  },
  occasions: {
    id: "occasions",
    group: "market",
    source: require("@/assets/3d/categories/occasions.png"),
    iconName: "gift-outline",
    accentColor: "#8B5CF6",
  },
};

const ALIASES: Record<string, string> = {
  burger: "burgers",
  cafes: "coffee_tea",
  cafe: "coffee_tea",
  coffee: "coffee_tea",
  tea: "coffee_tea",
  vegetables: "fruits_veg",
  fruits: "fruits_veg",
  produce: "fruits_veg",
  dairy: "dairy_eggs",
  eggs: "dairy_eggs",
  meat: "meat_poultry",
  poultry: "meat_poultry",
  baby: "baby_kids",
  kids: "baby_kids",
  pet: "pets",
  promo: "promotions",
  offers: "promotions",
  combo: "combo_meals",
  combos: "combo_meals",
  soup: "soups",
  salad: "salads",
  dessert: "desserts",
  sweets: "desserts",
  drink: "drinks",
};

export const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  ...FOOD_CATEGORY_VISUALS,
  ...MARKET_DEPARTMENT_VISUALS,
  ...EXTRA_CATEGORY_VISUALS,
};

export function getCategoryVisual(id: string): CategoryVisual | undefined {
  const normalized = id.trim().toLowerCase().replace(/[\s-]+/gu, "_");
  const resolved = ALIASES[normalized] ?? normalized;
  return CATEGORY_VISUALS[resolved];
}

export function getCategoryVisualForText(
  ...parts: (string | null | undefined)[]
): CategoryVisual | undefined {
  const flat = parts
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join(" ")
    .toLowerCase();
  if (!flat) return undefined;
  const entries = Object.entries(CATEGORY_VISUALS);
  const ordered = [...entries].sort(
    (left, right) => right[0].length - left[0].length,
  );
  for (const [key, visual] of ordered) {
    if (flat.includes(key)) return visual;
  }
  for (const [alias, target] of Object.entries(ALIASES)) {
    if (flat.includes(alias)) return CATEGORY_VISUALS[target];
  }
  return undefined;
}
