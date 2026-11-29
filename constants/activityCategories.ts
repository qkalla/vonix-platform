import type { ImageSourcePropType } from "react-native";

/** Stable activity keys — the merchant's actual business type. */
export type ActivityId =
  | "candy_sweets_bakery"
  | "restaurants"
  | "grocery_supermarket"
  | "pharmacy"
  | "electronics"
  | "flowers_gifts"
  | "beauty_cosmetics"
  | "oils_pantry"
  | "pet_supplies"
  | "home_living"
  | "stationery_books"
  | "kids_baby"
  | "hardware_tools"
  | "drinks_beverages"
  | "specialty_local"
  | "fashion_clothes"
  | "shoes_bags"
  | "jewelry_watches";

export type ActivityCategory = {
  /** Stable key used by catalog matching and i18n (`retail.cat.<key>`). */
  id: string;
  /** Human-readable label shown on the category pill. */
  label: string;
  /** Dedicated 3D / isometric asset (Fluent 3D PNG from assets/). */
  icon?: ImageSourcePropType;
  /** Ionicons fallback glyph name. */
  iconName?: string;
};

export type ActivityDefinition = {
  id: ActivityId;
  label: string;
  /** Short descriptor shown under the activity title. */
  subtitle: string;
  /** Categories dynamically resolved for this activity. */
  categories: readonly ActivityCategory[];
  /** Dedicated 3D hero artwork for the activity header. */
  heroIcon?: ImageSourcePropType;
  heroIconName?: string;
};

/** Candy & Sweets / Bakery — dedicated models, never beauty. */
const CANDY_SWEETS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "cakes_pastries", label: "Cakes & Pastries", iconName: "cake-outline" },
  { id: "chocolates", label: "Chocolates", iconName: "ice-cream-outline" },
  { id: "truffles", label: "Truffles", iconName: "ice-cream-outline" },
  { id: "oriental_sweets", label: "Oriental Sweets & Nuts", iconName: "bowl-outline" },
  { id: "jellies_candies", label: "Jellies & Candies", iconName: "ice-cream-outline" },
  { id: "cookies", label: "Cookies & Biscuits", iconName: "bowl-outline" },
];

/** Restaurants — dedicated dish 3D models. */
const RESTAURANT_CATEGORIES: readonly ActivityCategory[] = [
  { id: "pizza", label: "Pizza", iconName: "pizza-outline" },
  { id: "burgers", label: "Burgers", iconName: "hamburger-outline" },
  { id: "shawarma", label: "Shawarma", iconName: "rocket-outline" },
  { id: "kebab", label: "Kebab / Khorovats", iconName: "meat-outline" },
  { id: "khachapuri", label: "Khachapuri", iconName: "pie-outline" },
  { id: "chicken", label: "Chicken", iconName: "drumstick-outline" },
  { id: "pasta", label: "Pasta", iconName: "pizza-outline" },
  { id: "poke", label: "Poke Bowls", iconName: "bowl-outline" },
  { id: "steaks", label: "Steaks", iconName: "meat-outline" },
  { id: "wok", label: "Wok & Stir-fry", iconName: "bowl-outline" },
  { id: "sushi", label: "Sushi", iconName: "fish-outline" },
  { id: "salad", label: "Salads", iconName: "bowl-outline" },
  { id: "coffee_pastry", label: "Coffee & Pastry", iconName: "coffee-outline" },
  { id: "desserts", label: "Desserts", iconName: "ice-cream-outline" },
];

/** Grocery / Supermarket — dedicated produce & pantry 3D models. */
const GROCERY_CATEGORIES: readonly ActivityCategory[] = [
  { id: "produce", label: "Fresh Produce", iconName: "bowl-outline" },
  { id: "dairy", label: "Dairy & Milk", iconName: "bowl-outline" },
  { id: "bakery", label: "Fresh Bread", iconName: "bread-outline" },
  { id: "beverages", label: "Beverages", iconName: "wine-outline" },
  { id: "snacks", label: "Snacks", iconName: "bowl-outline" },
  { id: "meat_deli", label: "Meat & Deli", iconName: "meat-outline" },
  { id: "household", label: "Household Cleaning", iconName: "spray-outline" },
  { id: "baby_pet", label: "Baby & Pet Care", iconName: "paw-outline" },
];

/** Pharmacy — dedicated health & wellness 3D models. */
const PHARMACY_CATEGORIES: readonly ActivityCategory[] = [
  { id: "medicine", label: "Medicine & Capsules", iconName: "medkit-outline" },
  { id: "firstaid", label: "First-Aid Cross Kit", iconName: "medkit-outline" },
  { id: "thermometer", label: "Thermometer / Wellness", iconName: "thermometer-outline" },
  { id: "skincare", label: "Skincare & Dermocosmetics", iconName: "hand-outline" },
  { id: "mother_baby", label: "Mother & Baby Care", iconName: "bottle-outline" },
  { id: "vitamins", label: "Vitamins & Supplements", iconName: "pill-outline" },
];

/** Electronics — dedicated gadget 3D models. */
const ELECTRONICS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "phones", label: "Smartphones", iconName: "phone-portrait-outline" },
  { id: "laptops", label: "Laptops", iconName: "laptop-outline" },
  { id: "audio", label: "Earphones / Audio", iconName: "headphones-outline" },
  { id: "chargers", label: "Chargers / Cables", iconName: "battery-charging-outline" },
  { id: "tablets", label: "Tablets / iPads", iconName: "tablet-outline" },
  { id: "wearables", label: "Smartwatches", iconName: "watch-outline" },
  { id: "gaming", label: "Gaming", iconName: "game-controller-outline" },
];

/** Flowers & Gifts — dedicated floral 3D models. */
const FLOWERS_GIFTS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "bouquets", label: "Bouquets", iconName: "rose-outline" },
  { id: "roses", label: "Roses", iconName: "rose-outline" },
  { id: "plants", label: "Potted Plants", iconName: "leaf-outline" },
  { id: "orchids", label: "Orchids", iconName: "leaf-outline" },
  { id: "giftboxes", label: "Gift Boxes", iconName: "gift-outline" },
  { id: "hampers", label: "Hampers", iconName: "gift-outline" },
];

/** Beauty & Cosmetics — dedicated beauty 3D models. */
const BEAUTY_CATEGORIES: readonly ActivityCategory[] = [
  { id: "skincare", label: "Skincare", iconName: "hand-outline" },
  { id: "cosmetics", label: "Makeup", iconName: "makeup-outline" },
  { id: "haircare", label: "Hair Care", iconName: "brush-outline" },
  { id: "fragrance", label: "Fragrance", iconName: "wine-outline" },
  { id: "nail_body", label: "Nail & Body", iconName: "hand-outline" },
];

/** Oils & Pantry — dedicated oil 3D models (olive oil, essential oils, care oils). */
const OILS_PANTRY_CATEGORIES: readonly ActivityCategory[] = [
  { id: "cooking_oil", label: "Cooking Oil", iconName: "bowl-outline" },
  { id: "olive_oil", label: "Olive Oil", iconName: "bowl-outline" },
  { id: "essential_oil", label: "Essential Oil", iconName: "bowl-outline" },
  { id: "care_oil", label: "Care Oil", iconName: "bowl-outline" },
  { id: "grains", label: "Grains & Pasta", iconName: "bowl-outline" },
  { id: "spices", label: "Spices & Condiments", iconName: "bowl-outline" },
];

/** Pet Supplies — dedicated pet 3D models. */
const PET_SUPPLIES_CATEGORIES: readonly ActivityCategory[] = [
  { id: "dog", label: "Dog", iconName: "paw-outline" },
  { id: "cat", label: "Cat", iconName: "paw-outline" },
  { id: "toys", label: "Toys", iconName: "basket-outline" },
  { id: "grooming", label: "Grooming", iconName: "brush-outline" },
];

/** Home & Living — dedicated home 3D models. */
const HOME_LIVING_CATEGORIES: readonly ActivityCategory[] = [
  { id: "kitchen", label: "Kitchen", iconName: "bowl-outline" },
  { id: "bedding", label: "Bedding", iconName: "bed-outline" },
  { id: "lighting", label: "Lighting", iconName: "bulb-outline" },
  { id: "storage", label: "Storage", iconName: "box-outline" },
];

/** Stationery & Books — dedicated office 3D models. */
const STATIONERY_BOOKS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "books", label: "Books", iconName: "book-outline" },
  { id: "notebooks", label: "Notebooks", iconName: "book-outline" },
  { id: "art", label: "Art", iconName: "color-palette-outline" },
  { id: "office", label: "Office", iconName: "briefcase-outline" },
];

/** Kids & Baby — dedicated kids 3D models. */
const KIDS_BABY_CATEGORIES: readonly ActivityCategory[] = [
  { id: "educational", label: "Educational", iconName: "school-outline" },
  { id: "babygear", label: "Baby Gear", iconName: "bottle-outline" },
  { id: "plush", label: "Plush", iconName: "heart-outline" },
  { id: "school", label: "School", iconName: "book-outline" },
];

/** Hardware & Tools — dedicated tool 3D models. */
const HARDWARE_TOOLS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "tools", label: "Tools", iconName: "construct-outline" },
  { id: "hardware", label: "Hardware", iconName: "construct-outline" },
  { id: "tape", label: "Tape & Adhesives", iconName: "construct-outline" },
];

/** Drinks & Beverages — dedicated drink 3D models. */
const DRINKS_BEVERAGES_CATEGORIES: readonly ActivityCategory[] = [
  { id: "soft_drinks", label: "Soft Drinks", iconName: "wine-outline" },
  { id: "water", label: "Water", iconName: "wine-outline" },
  { id: "juice", label: "Juice", iconName: "wine-outline" },
  { id: "coffee_tea", label: "Coffee & Tea", iconName: "coffee-outline" },
];

/** Specialty Local — dedicated local 3D models. */
const SPECIALTY_LOCAL_CATEGORIES: readonly ActivityCategory[] = [
  { id: "local_crafts", label: "Local Crafts", iconName: "gift-outline" },
  { id: "souvenirs", label: "Souvenirs", iconName: "gift-outline" },
];

/** Fashion & Clothes — dedicated fashion 3D models. */
const FASHION_CLOTHES_CATEGORIES: readonly ActivityCategory[] = [
  { id: "men", label: "Men", iconName: "shirt-outline" },
  { id: "women", label: "Women", iconName: "shirt-outline" },
  { id: "kids", label: "Kids", iconName: "shirt-outline" },
  { id: "outerwear", label: "Outerwear", iconName: "shirt-outline" },
  { id: "activewear", label: "Activewear", iconName: "shirt-outline" },
];

/** Shoes & Bags — dedicated footwear 3D models. */
const SHOES_BAGS_CATEGORIES: readonly ActivityCategory[] = [
  { id: "sneakers", label: "Sneakers", iconName: "footsteps-outline" },
  { id: "formal", label: "Formal", iconName: "footsteps-outline" },
  { id: "backpacks", label: "Backpacks", iconName: "backpack-outline" },
  { id: "handbags", label: "Handbags", iconName: "bag-handle-outline" },
];

/** Jewelry & Watches — dedicated jewelry 3D models. */
const JEWELRY_WATCHES_CATEGORIES: readonly ActivityCategory[] = [
  { id: "watches", label: "Watches", iconName: "watch-outline" },
  { id: "rings", label: "Rings & Necklaces", iconName: "diamond-outline" },
  { id: "sunglasses", label: "Sunglasses", iconName: "glasses-outline" },
];

export const ACTIVITY_DEFINITIONS: readonly ActivityDefinition[] = [
  {
    id: "candy_sweets_bakery",
    label: "Sweets & Bakery",
    subtitle: "Cakes, chocolates, truffles & oriental sweets",
    categories: CANDY_SWEETS_CATEGORIES,
    heroIconName: "cake-outline",
  },
  {
    id: "restaurants",
    label: "Restaurants",
    subtitle: "Pizza, khachapuri, shawarma, sushi & more",
    categories: RESTAURANT_CATEGORIES,
    heroIconName: "restaurant-outline",
  },
  {
    id: "grocery_supermarket",
    label: "Markets & Grocery",
    subtitle: "Fresh produce, dairy, beverages & household",
    categories: GROCERY_CATEGORIES,
    heroIconName: "basket-outline",
  },
  {
    id: "pharmacy",
    label: "Pharmacy",
    subtitle: "Medicine, first-aid, skincare & vitamins",
    categories: PHARMACY_CATEGORIES,
    heroIconName: "medkit-outline",
  },
  {
    id: "electronics",
    label: "Electronics",
    subtitle: "Phones, laptops, audio & gaming",
    categories: ELECTRONICS_CATEGORIES,
    heroIconName: "laptop-outline",
  },
  {
    id: "flowers_gifts",
    label: "Flowers & Gifts",
    subtitle: "Bouquets, roses, plants & gift boxes",
    categories: FLOWERS_GIFTS_CATEGORIES,
    heroIconName: "rose-outline",
  },
  {
    id: "beauty_cosmetics",
    label: "Beauty & Cosmetics",
    subtitle: "Skincare, makeup, haircare & fragrance",
    categories: BEAUTY_CATEGORIES,
    heroIconName: "makeup-outline",
  },
  {
    id: "oils_pantry",
    label: "Oils & Pantry",
    subtitle: "Cooking oil, olive oil, essential oils & spices",
    categories: OILS_PANTRY_CATEGORIES,
    heroIconName: "bowl-outline",
  },
  {
    id: "pet_supplies",
    label: "Pet Supplies",
    subtitle: "Food, toys & grooming for cats & dogs",
    categories: PET_SUPPLIES_CATEGORIES,
    heroIconName: "paw-outline",
  },
  {
    id: "home_living",
    label: "Home & Living",
    subtitle: "Kitchen, bedding, lighting & storage",
    categories: HOME_LIVING_CATEGORIES,
    heroIconName: "home-outline",
  },
  {
    id: "stationery_books",
    label: "Books & Stationery",
    subtitle: "Books, notebooks, art & office supplies",
    categories: STATIONERY_BOOKS_CATEGORIES,
    heroIconName: "book-outline",
  },
  {
    id: "kids_baby",
    label: "Kids & Baby",
    subtitle: "Educational toys, baby gear & plush",
    categories: KIDS_BABY_CATEGORIES,
    heroIconName: "baby-outline",
  },
  {
    id: "hardware_tools",
    label: "Hardware & Tools",
    subtitle: "Tools, hardware & home improvement",
    categories: HARDWARE_TOOLS_CATEGORIES,
    heroIconName: "construct-outline",
  },
  {
    id: "drinks_beverages",
    label: "Drinks & Beverages",
    subtitle: "Soft drinks, water, juice & coffee",
    categories: DRINKS_BEVERAGES_CATEGORIES,
    heroIconName: "wine-outline",
  },
  {
    id: "specialty_local",
    label: "Specialty Local",
    subtitle: "Local crafts & Armenian souvenirs",
    categories: SPECIALTY_LOCAL_CATEGORIES,
    heroIconName: "gift-outline",
  },
  {
    id: "fashion_clothes",
    label: "Fashion & Clothes",
    subtitle: "Men, women, kids & activewear",
    categories: FASHION_CLOTHES_CATEGORIES,
    heroIconName: "shirt-outline",
  },
  {
    id: "shoes_bags",
    label: "Shoes & Bags",
    subtitle: "Sneakers, formal, backpacks & handbags",
    categories: SHOES_BAGS_CATEGORIES,
    heroIconName: "footsteps-outline",
  },
  {
    id: "jewelry_watches",
    label: "Jewelry & Watches",
    subtitle: "Watches, rings, necklaces & sunglasses",
    categories: JEWELRY_WATCHES_CATEGORIES,
    heroIconName: "diamond-outline",
  },
] as const;

export type ActivityIdFromDefinitions = (typeof ACTIVITY_DEFINITIONS)[number]["id"];

/** Resolve an activity definition by its stable id. */
export function getActivityDefinition(id: string | null | undefined): ActivityDefinition | undefined {
  if (!id) return undefined;
  return ACTIVITY_DEFINITIONS.find((activity) => activity.id === id) as ActivityDefinition | undefined;
}

/**
 * Smart Activity & Category Resolver.
 *
 * Resolves the merchant's real activity + product catalog into the correct
 * set of category pills. A candy/sweets bakery never resolves to beauty
 * categories — it resolves to cakes, chocolates, truffles, oriental sweets,
 * jellies & candies. Falls back to `All` plus the activity's default categories.
 */
export function resolveActivityCategories(
  activityId: string | null | undefined,
  catalogTerms: readonly string[],
): readonly ActivityCategory[] {
  const activity = getActivityDefinition(activityId);
  if (!activity) return [];

  const activityCategories = activity.categories;

  // If catalog terms match specific categories, prioritize those first.
  if (catalogTerms.length > 0) {
    const haystack = catalogTerms.join(" ").toLowerCase();
    const prioritized = activityCategories.filter((cat) =>
      haystack.includes(cat.id.replace(/_/g, " ")) ||
      haystack.includes(cat.label.toLowerCase()),
    );
    const rest = activityCategories.filter(
      (cat) => !prioritized.some((p) => p.id === cat.id),
    );
    if (prioritized.length > 0) return [...prioritized, ...rest];
  }

  return activityCategories;
}

/** Default "All" plus activity categories for a storefront browse view. */
export function resolveStorefrontCategories(
  activityId: string | null | undefined,
  catalogTerms: readonly string[],
): { id: string; label: string }[] {
  const categories = resolveActivityCategories(activityId, catalogTerms);
  return [
    { id: "all", label: "All" },
    ...categories.map((cat) => ({ id: cat.id, label: cat.label })),
  ];
}
