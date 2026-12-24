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
  /** Exact real 3D render bound to this category — never a duplicate candy icon. */
  source?: ImageSourcePropType;
  /** Vector fallback only for categories with no 3D render generated yet. */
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
    source: require("@/assets/categories/food/sushi_japanese.png"),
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
    source: require("@/assets/categories/food/soups_stews.png"),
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
    source: require("@/assets/3d/categories/chicken.png"),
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
    source: require("@/assets/3d/categories/fruits_veg.png"),
    iconName: "leaf-outline",
    accentColor: "#16A34A",
  },
  dairy_eggs: {
    id: "dairy_eggs",
    group: "market",
    source: require("@/assets/3d/categories/dairy_eggs.png"),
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
    source: require("@/assets/categories/market/drinks_water.png"),
    iconName: "water-outline",
    accentColor: "#32BB78",
  },
  snacks: {
    id: "snacks",
    group: "market",
    source: require("@/assets/3d/categories/snacks.png"),
    iconName: "sparkles-outline",
    accentColor: "#F59E0B",
  },
  household: {
    id: "household",
    group: "market",
    source: require("@/assets/3d/categories/household.png"),
    iconName: "home-outline",
    accentColor: "#4F46E5",
  },
  baby_kids: {
    id: "baby_kids",
    group: "market",
    source: require("@/assets/3d/categories/baby_kids.png"),
    iconName: "happy-outline",
    accentColor: "#EC4899",
  },
  pets: {
    id: "pets",
    group: "market",
    source: require("@/assets/categories/market/pet_supplies.png"),
    iconName: "paw-outline",
    accentColor: "#9333EA",
  },
  pharmacy: {
    id: "pharmacy",
    group: "market",
    source: require("@/assets/3d/categories/pharmacy.png"),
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
    accentColor: "#32BB78",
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
  fried_chicken_fastfood: {
    id: "fried_chicken_fastfood",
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
  asian_wok: {
    id: "asian_wok",
    group: "food",
    source: require("@/assets/3d/categories/wok.png"),
    iconName: "restaurant-outline",
    accentColor: "#EA580C",
  },
  seafood: {
    id: "seafood",
    group: "market",
    source: require("@/assets/3d/categories/seafood.png"),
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
  salon_barber: {
    id: "salon_barber",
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
  gifts_stationery: {
    id: "gifts_stationery",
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
  flowers: {
    id: "flowers",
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
  vitamins: {
    id: "vitamins",
    group: "market",
    source: require("@/assets/categories/food/sub_vitamins.png"),
    iconName: "medkit-outline",
    accentColor: "#10B981",
  },
  firstaid: {
    id: "firstaid",
    group: "market",
    source: require("@/assets/categories/food/sub_firstaid.png"),
    iconName: "medkit-outline",
    accentColor: "#10B981",
  },
  skincare: {
    id: "skincare",
    group: "market",
    source: require("@/assets/categories/food/sub_skincare.png"),
    iconName: "sparkles-outline",
    accentColor: "#E11D48",
  },
  cosmetics: {
    id: "cosmetics",
    group: "market",
    source: require("@/assets/categories/food/sub_cosmetics.png"),
    iconName: "sparkles-outline",
    accentColor: "#E11D48",
  },
  beauty_cosmetics: {
    id: "beauty_cosmetics",
    group: "market",
    source: require("@/assets/3d/categories/beauty.png"),
    iconName: "sparkles-outline",
    accentColor: "#E11D48",
  },
  armenian_cuisine: {
    id: "armenian_cuisine",
    group: "food",
    source: require("@/assets/categories/food/armenian_cuisine.png"),
    iconName: "restaurant-outline",
    accentColor: "#DC2626",
  },
  khorovats_grill: {
    id: "khorovats_grill",
    group: "food",
    source: require("@/assets/3d/categories/kebab.png"),
    iconName: "flame-outline",
    accentColor: "#DC2626",
  },
  khachapuri_lavash: {
    id: "khachapuri_lavash",
    group: "food",
    source: require("@/assets/3d/categories/khachapuri.png"),
    iconName: "pizza-outline",
    accentColor: "#D97706",
  },
  arabic_middle_eastern: {
    id: "arabic_middle_eastern",
    group: "food",
    source: require("@/assets/3d/categories/kebab.png"),
    iconName: "restaurant-outline",
    accentColor: "#F97316",
  },
  shawarma_wraps: {
    id: "shawarma_wraps",
    group: "food",
    source: require("@/assets/3d/categories/shawarma.png"),
    iconName: "restaurant-outline",
    accentColor: "#F97316",
  },
  sushi_japanese: {
    id: "sushi_japanese",
    group: "food",
    source: require("@/assets/categories/food/sushi_japanese.png"),
    iconName: "fish-outline",
    accentColor: "#EC4899",
  },
  pasta_italian: {
    id: "pasta_italian",
    group: "food",
    source: require("@/assets/3d/categories/pasta.png"),
    iconName: "restaurant-outline",
    accentColor: "#D97706",
  },
  soups_stews: {
    id: "soups_stews",
    group: "food",
    source: require("@/assets/categories/food/soups_stews.png"),
    iconName: "cafe-outline",
    accentColor: "#EA580C",
  },
  salads_healthy: {
    id: "salads_healthy",
    group: "food",
    source: require("@/assets/categories/food/salads.png"),
    iconName: "leaf-outline",
    accentColor: "#10B981",
  },
  breakfast_brunch: {
    id: "breakfast_brunch",
    group: "food",
    source: require("@/assets/categories/food/breakfast_brunch.png"),
    iconName: "cafe-outline",
    accentColor: "#B45309",
  },
  desserts_cakes: {
    id: "desserts_cakes",
    group: "food",
    source: require("@/assets/categories/food/desserts.png"),
    iconName: "ice-cream-outline",
    accentColor: "#DB2777",
  },
  ice_cream: {
    id: "ice_cream",
    group: "food",
    source: require("@/assets/categories/food/ice_cream.png"),
    iconName: "ice-cream-outline",
    accentColor: "#DB2777",
  },
  fresh_juices_smoothies: {
    id: "fresh_juices_smoothies",
    group: "food",
    source: require("@/assets/categories/food/drinks.png"),
    iconName: "wine-outline",
    accentColor: "#0284C7",
  },
  vegan_vegetarian: {
    id: "vegan_vegetarian",
    group: "food",
    source: require("@/assets/categories/food/salads.png"),
    iconName: "leaf-outline",
    accentColor: "#10B981",
  },
  kids_meals: {
    id: "kids_meals",
    group: "food",
    source: require("@/assets/3d/categories/baby_kids.png"),
    iconName: "happy-outline",
    accentColor: "#7C3AED",
  },
  bakery_market: {
    id: "bakery_market",
    group: "market",
    source: require("@/assets/categories/market/bakery.png"),
    iconName: "nutrition-outline",
    accentColor: "#B45309",
  },
  butchery: {
    id: "butchery",
    group: "market",
    source: require("@/assets/categories/market/meat.png"),
    iconName: "flame-outline",
    accentColor: "#B91C1C",
  },
  dairy: {
    id: "dairy",
    group: "market",
    source: require("@/assets/3d/categories/dairy_eggs.png"),
    iconName: "egg-outline",
    accentColor: "#0EA5E9",
  },
  drinks_water: {
    id: "drinks_water",
    group: "market",
    source: require("@/assets/categories/market/drinks_water.png"),
    iconName: "water-outline",
    accentColor: "#32BB78",
  },
  sweets: {
    id: "sweets",
    group: "market",
    source: require("@/assets/categories/market/sweets.png"),
    iconName: "sparkles-outline",
    accentColor: "#F59E0B",
  },
  household_cleaning: {
    id: "household_cleaning",
    group: "market",
    source: require("@/assets/3d/categories/household.png"),
    iconName: "home-outline",
    accentColor: "#4F46E5",
  },
  kids_baby: {
    id: "kids_baby",
    group: "market",
    source: require("@/assets/3d/categories/baby_kids.png"),
    iconName: "happy-outline",
    accentColor: "#EC4899",
  },
  organic_health: {
    id: "organic_health",
    group: "market",
    source: require("@/assets/categories/market/organic_health.png"),
    iconName: "leaf-outline",
    accentColor: "#16A34A",
  },
  pet_supplies: {
    id: "pet_supplies",
    group: "market",
    source: require("@/assets/categories/market/pet_supplies.png"),
    iconName: "paw-outline",
    accentColor: "#9333EA",
  },
  womens_fashion: {
    id: "womens_fashion",
    group: "market",
    source: require("@/assets/categories/market/womens_fashion.png"),
    iconName: "bag-outline",
    accentColor: "#8B5CF6",
  },
  mens_fashion: {
    id: "mens_fashion",
    group: "market",
    source: require("@/assets/categories/market/womens_fashion.png"),
    iconName: "bag-outline",
    accentColor: "#8B5CF6",
  },
  home_decor: {
    id: "home_decor",
    group: "market",
    source: require("@/assets/categories/market/home_decor.png"),
    iconName: "home-outline",
    accentColor: "#4F46E5",
  },
  electronics_shop: {
    id: "electronics_shop",
    group: "market",
    source: require("@/assets/3d/categories/electronics.png"),
    iconName: "hardware-chip-outline",
    accentColor: "#32BB78",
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
  pets_supplies: "pet_supplies",
  promo: "promotions",
  offers: "promotions",
  combo: "combo_meals",
  combos: "combo_meals",
  soup: "soups",
  salad: "salads",
  dessert: "desserts",
  sweets: "sweets",
  drink: "drinks",
  juice: "drinks",
  smoothie: "drinks",
  vitamin: "vitamins",
  vitamins_supplements: "vitamins",
  first_aid: "firstaid",
  skincare_beauty: "skincare",
  makeup: "cosmetics",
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
    if (visual.source && flat.includes(key)) return visual;
  }
  for (const [alias, target] of Object.entries(ALIASES)) {
    if (flat.includes(alias)) return CATEGORY_VISUALS[target];
  }
  return undefined;
}
