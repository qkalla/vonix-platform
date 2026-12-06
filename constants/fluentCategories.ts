import type { ImageSourcePropType } from "react-native";

/**
 * Canonical Vonix category system — Microsoft Fluent UI Emoji 3D PNGs.
 * FOOD: 22 restaurant/cuisine categories. MARKET: 24 shop/market departments.
 * Single source of truth for both the consumer app rails and the
 * Vonix Business catalog manager.
 */

export type FluentCategory = {
  id: string;
  /** English fallback label; screens may map this to a localized labelKey. */
  label: string;
  icon: ImageSourcePropType;
  /** Lowercase keywords matched against store name, cuisineTags, retailCategory. */
  keywords: string[];
};

export const FOOD_FLUENT_CATEGORIES: readonly FluentCategory[] = [
  { id: "armenian_cuisine", label: "Armenian Traditional", icon: require("@/assets/categories/food/armenian_cuisine.png"), keywords: ["armenian", "armenia", "դոլմա", "dolma", "harissa", "abdju", "traditional"] },
  { id: "khorovats_grill", label: "Khorovats & BBQ Grill", icon: require("@/assets/categories/food/khorovats_grill.png"), keywords: ["khorovats", "kebab", "bbq", "grill", "shashlik", "tavern", "cowboy"] },
  { id: "khachapuri_lavash", label: "Khachapuri & Lavash", icon: require("@/assets/categories/food/khachapuri_lavash.png"), keywords: ["khachapuri", "lavash", "adjara", "georgian", "bread", "pie"] },
  { id: "arabic_middle_eastern", label: "Arabic & Middle Eastern", icon: require("@/assets/categories/food/arabic_middle_eastern.png"), keywords: ["arabic", "middle eastern", "falafel", "hummus", "shawarma", "kebab", "mezze", "lebanese", "turkish"] },
  { id: "shawarma_wraps", label: "Shawarma & Wraps", icon: require("@/assets/categories/food/shawarma_wraps.png"), keywords: ["shawarma", "shaurma", "wrap", "gyro", "doner", "lavash roll"] },
  { id: "burgers", label: "Burgers", icon: require("@/assets/categories/food/burgers.png"), keywords: ["burger", "cheeseburger", "fast food", "grill"] },
  { id: "pizza", label: "Pizza", icon: require("@/assets/categories/food/pizza.png"), keywords: ["pizza", "pizzeria", "italian", "pizzeria"] },
  { id: "sushi_japanese", label: "Sushi & Japanese", icon: require("@/assets/categories/food/sushi_japanese.png"), keywords: ["sushi", "japanese", "ramen", "rolls", "wok", "asian", "poke"] },
  { id: "fried_chicken_fastfood", label: "Fast Food & Fried Chicken", icon: require("@/assets/categories/food/fried_chicken_fastfood.png"), keywords: ["chicken", "fried", "fast food", "kfc", "wings", "fries", "nuggets", "burger"] },
  { id: "pasta_italian", label: "Pasta & Italian", icon: require("@/assets/categories/food/pasta_italian.png"), keywords: ["pasta", "spaghetti", "lasagna", "italian", "risotto", "gnocchi"] },
  { id: "asian_wok", label: "Asian & Wok", icon: require("@/assets/categories/food/asian_wok.png"), keywords: ["asian", "wok", "stir fry", "noodle", "chinese", "thai", "takeout", "bento"] },
  { id: "soups_stews", label: "Soups & Hot Meals", icon: require("@/assets/categories/food/soups_stews.png"), keywords: ["soup", "stew", "hot meal", "borscht", "lagman", "plov", "goulash", "casserole"] },
  { id: "salads_healthy", label: "Salads & Healthy Bowls", icon: require("@/assets/categories/food/salads_healthy.png"), keywords: ["salad", "healthy", "bowl", "poke", "vegan", "vegetarian", "fresh", "greens"] },
  { id: "seafood", label: "Seafood & Fish", icon: require("@/assets/categories/food/seafood.png"), keywords: ["seafood", "fish", "shrimp", "salmon", "tuna", "crab", "marine"] },
  { id: "breakfast_brunch", label: "Breakfast & Eggs", icon: require("@/assets/categories/food/breakfast_brunch.png"), keywords: ["breakfast", "brunch", "egg", "omelette", "pancake", "waffle", "cereal"] },
  { id: "sandwiches_streetfood", label: "Sandwiches & Street Food", icon: require("@/assets/categories/food/sandwiches_streetfood.png"), keywords: ["sandwich", "street food", "sub", "panini", "hot dog", "taco", "burrito", "street"] },
  { id: "desserts_cakes", label: "Desserts & Pastries", icon: require("@/assets/categories/food/desserts_cakes.png"), keywords: ["dessert", "cake", "pastry", "sweet", "bakery", "croissant", "tiramisu", "macaron"] },
  { id: "ice_cream", label: "Ice Cream & Gelato", icon: require("@/assets/categories/food/ice_cream.png"), keywords: ["ice cream", "gelato", "frozen", "sorbet", "milkshake"] },
  { id: "coffee_tea", label: "Coffee & Tea", icon: require("@/assets/categories/food/coffee_tea.png"), keywords: ["coffee", "tea", "cafe", "espresso", "latte", "cappuccino", "matcha"] },
  { id: "fresh_juices_smoothies", label: "Smoothies & Juices", icon: require("@/assets/categories/food/fresh_juices_smoothies.png"), keywords: ["juice", "smoothie", "fresh", "tropical", "drink", "lemonade", "shake"] },
  { id: "vegan_vegetarian", label: "Vegan & Vegetarian", icon: require("@/assets/categories/food/vegan_vegetarian.png"), keywords: ["vegan", "vegetarian", "plant based", "tofu", "veggie"] },
  { id: "kids_meals", label: "Kids Meals & Combos", icon: require("@/assets/categories/food/kids_meals.png"), keywords: ["kids", "children", "combo", "family", "meal deal"] },
];

export const MARKET_FLUENT_CATEGORIES: readonly FluentCategory[] = [
  { id: "groceries", label: "Groceries & Supermarket", icon: require("@/assets/categories/market/groceries.png"), keywords: ["grocery", "supermarket", "market", "sas", "city", "spar", "prodmart"] },
  { id: "butchery", label: "Butcher & Fresh Meat", icon: require("@/assets/categories/market/butchery.png"), keywords: ["butcher", "meat", "poultry", "sausage", "deli", "charcuterie"] },
  { id: "bakery", label: "Bakery & Bread", icon: require("@/assets/categories/market/bakery.png"), keywords: ["bakery", "bread", "pastry", "croissant", "lavash", "patisserie"] },
  { id: "fruits_veg", label: "Fruits & Vegetables", icon: require("@/assets/categories/market/fruits_veg.png"), keywords: ["fruit", "vegetable", "produce", "fresh", "organic", "greens", "farm"] },
  { id: "dairy_eggs", label: "Dairy & Eggs", icon: require("@/assets/categories/market/dairy_eggs.png"), keywords: ["dairy", "milk", "cheese", "yogurt", "butter", "egg", "cream"] },
  { id: "drinks_water", label: "Drinks, Water & Juices", icon: require("@/assets/categories/market/drinks_water.png"), keywords: ["beverage", "drink", "water", "juice", "soda", "mineral", "smoothie"] },
  { id: "pharmacy", label: "Pharmacy & Medicine", icon: require("@/assets/categories/market/pharmacy.png"), keywords: ["pharmacy", "pharma", "medicine", "otc", "vitamin", "medical", "drug"] },
  { id: "beauty_cosmetics", label: "Beauty & Cosmetics", icon: require("@/assets/categories/market/beauty_cosmetics.png"), keywords: ["beauty", "cosmetic", "makeup", "lipstick", "perfume", "skincare"] },
  { id: "salon_barber", label: "Salon & Barber", icon: require("@/assets/categories/market/salon_barber.png"), keywords: ["salon", "barber", "hair", "beauty studio", "nails", "spa"] },
  { id: "womens_fashion", label: "Women's Clothing & Dresses", icon: require("@/assets/categories/market/womens_fashion.png"), keywords: ["women", "dress", "female", "boutique", "ladies"] },
  { id: "mens_fashion", label: "Men's Clothing", icon: require("@/assets/categories/market/mens_fashion.png"), keywords: ["men", "mens", "male", "suit", "shirt"] },
  { id: "kids_baby", label: "Kids & Baby Care", icon: require("@/assets/categories/market/kids_baby.png"), keywords: ["kids", "baby", "children", "infant", "toy", "diaper"] },
  { id: "shoes_bags", label: "Shoes & Bags", icon: require("@/assets/categories/market/shoes_bags.png"), keywords: ["shoe", "sneaker", "bag", "handbag", "backpack", "footwear", "luggage"] },
  { id: "electronics", label: "Electronics & Gadgets", icon: require("@/assets/categories/market/electronics.png"), keywords: ["electronic", "gadget", "phone", "laptop", "tech", "appliance", "computer"] },
  { id: "home_appliances", label: "Home Appliances", icon: require("@/assets/categories/market/home_appliances.png"), keywords: ["appliance", "home appliance", "fridge", "washer", "tv", "electronics"] },
  { id: "tools_hardware", label: "Tools & Hardware", icon: require("@/assets/categories/market/tools_hardware.png"), keywords: ["tool", "hardware", "fix", "screw", "drill", "construction"] },
  { id: "home_decor", label: "Home & Kitchen", icon: require("@/assets/categories/market/home_decor.png"), keywords: ["home", "kitchen", "decor", "furniture", "interior", "couch", "lamp"] },
  { id: "flowers", label: "Flowers & Bouquets", icon: require("@/assets/categories/market/flowers.png"), keywords: ["flower", "bouquet", "rose", "plant", "floral", "orchid"] },
  { id: "gifts_stationery", label: "Gifts & Stationery", icon: require("@/assets/categories/market/gifts_stationery.png"), keywords: ["gift", "stationery", "card", "present", "book", "pen", "notebook"] },
  { id: "pet_supplies", label: "Pet Supplies", icon: require("@/assets/categories/market/pet_supplies.png"), keywords: ["pet", "dog", "cat", "animal", "paw", "vet"] },
  { id: "sports_fitness", label: "Sports & Fitness", icon: require("@/assets/categories/market/sports_fitness.png"), keywords: ["sport", "fitness", "gym", "outdoor", "ball", "yoga", "bike"] },
  { id: "auto_parts", label: "Auto Accessories", icon: require("@/assets/categories/market/auto_parts.png"), keywords: ["auto", "car", "vehicle", "tire", "oil", "garage", "parts"] },
  { id: "organic_health", label: "Organic & Health Foods", icon: require("@/assets/categories/market/organic_health.png"), keywords: ["organic", "health", "bio", "natural", "superfood", "honey"] },
  { id: "household_cleaning", label: "Household & Cleaning", icon: require("@/assets/categories/market/household_cleaning.png"), keywords: ["household", "cleaning", "clean", "detergent", "soap", "paper", "home care"] },
];

/** i18n key for a canonical category label (English fallback lives in i18n.ts). */
export function fluentLabelKey(group: "food" | "market", id: string): string {
  return group === "food" ? `food.cat.${id}` : `market.cat.${id}`;
}

/** Keyword match used by consumer store rails — first match wins. */
export function fluentCategoryMatches(
  category: FluentCategory,
  haystack: readonly string[],
): boolean {
  const text = haystack.join(" ").toLowerCase();
  return category.keywords.some((keyword) => text.includes(keyword.toLowerCase()));
}

/** Best Fluent icon for an arbitrary catalog/section name (business manager). */
export function fluentIconForName(
  group: "food" | "market",
  name: string,
): ImageSourcePropType | undefined {
  const needle = name.trim().toLowerCase();
  if (!needle) return undefined;
  const list = group === "food" ? FOOD_FLUENT_CATEGORIES : MARKET_FLUENT_CATEGORIES;
  const exact = list.find((c) => c.id === needle || c.label.toLowerCase() === needle);
  if (exact) return exact.icon;
  return list.find((c) => fluentCategoryMatches(c, [needle]))?.icon;
}
