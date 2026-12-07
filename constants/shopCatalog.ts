import type { ImageSourcePropType } from "react-native";

/**
 * The 15 shop verticals. Each one has its own nested sub-categories and its own
 * studio artwork; no two verticals share an image, and food/cuisine artwork is
 * never reused across verticals (Pizza is not Khachapuri, Electronics is not Flowers).
 *
 * Artwork resolves to the bundled studio PNGs in `assets/`.
 */
export type ShopVerticalId =
  | "pharmacy"
  | "beauty"
  | "electronics"
  | "flowers"
  | "fashion"
  | "shoes"
  | "bakery"
  | "home"
  | "gifts"
  | "pet"
  | "kids"
  | "sports"
  | "books"
  | "jewelry"
  | "convenience";

export type ShopSubCategory = {
  /** Stable key used by catalog matching and i18n (`retail.sub.<key>`). */
  id: string;
  label: string;
};

export type ShopVertical = {
  id: ShopVerticalId;
  label: string;
  /** Unique bundled studio artwork for this vertical. */
  icon: ImageSourcePropType;
  /** Sub-categories shown as pills inside the vertical. */
  subcategories: readonly ShopSubCategory[];
};

const sub = (id: string, label: string): ShopSubCategory => ({ id, label });

export const SHOP_VERTICALS: readonly ShopVertical[] = [
  {
    id: "pharmacy",
    label: "Pharmacy",
    icon: require("@/assets/3d/categories/pharmacy.png"),
    subcategories: [
      sub("pain", "Pain & Fever"),
      sub("firstaid", "First Aid"),
      sub("vitamins", "Vitamins"),
      sub("coldflu", "Cold & Allergy"),
      sub("skincare", "Skincare"),
      sub("baby", "Baby"),
    ],
  },
  {
    id: "beauty",
    label: "Beauty & Cosmetics",
    icon: require("@/assets/3d/categories/beauty.png"),
    subcategories: [
      sub("skincare", "Skincare"),
      sub("cosmetics", "Makeup"),
      sub("haircare", "Hair Care"),
      sub("gifts", "Fragrance"),
      sub("occasions", "Nail & Body"),
    ],
  },
  {
    id: "electronics",
    label: "Electronics",
    icon: require("@/assets/3d/categories/electronics.png"),
    subcategories: [
      sub("phones", "Smartphones"),
      sub("tablets", "Tablets / iPads"),
      sub("tv", "TVs & Displays"),
      sub("laptops", "Laptops"),
      sub("audio", "Earphones & Audio"),
      sub("chargers", "Chargers & Cables"),
      sub("wearables", "Smartwatches"),
      sub("gaming", "Gaming"),
    ],
  },
  {
    id: "flowers",
    label: "Flowers & Plants",
    icon: require("@/assets/categories/market/flowers.png"),
    subcategories: [
      sub("bouquets", "Bouquets"),
      sub("roses", "Roses"),
      sub("plants", "Potted Plants"),
      sub("orchids", "Orchids"),
      sub("giftcombos", "Gift Combos"),
    ],
  },
  {
    id: "fashion",
    label: "Fashion & Clothes",
    icon: require("@/assets/categories/market/womens_fashion.png"),
    subcategories: [
      sub("men", "Men"),
      sub("women", "Women"),
      sub("kids", "Kids"),
      sub("outerwear", "Outerwear"),
      sub("activewear", "Activewear"),
    ],
  },
  {
    id: "shoes",
    label: "Shoes & Bags",
    icon: require("@/assets/categories/market/shoes_bags.png"),
    subcategories: [
      sub("sneakers", "Sneakers"),
      sub("formal", "Formal"),
      sub("backpacks", "Backpacks"),
      sub("handbags", "Handbags"),
    ],
  },
  {
    id: "bakery",
    label: "Bakery & Patisserie",
    icon: require("@/assets/categories/market/bakery.png"),
    subcategories: [
      sub("bread", "Artisan Bread"),
      sub("cakes", "Cakes"),
      sub("croissants", "Croissants"),
      sub("cookies", "Cookies"),
    ],
  },
  {
    id: "home",
    label: "Home & Living",
    icon: require("@/assets/categories/market/home_decor.png"),
    subcategories: [
      sub("kitchen", "Kitchen"),
      sub("bedding", "Bedding"),
      sub("lighting", "Lighting"),
      sub("storage", "Storage"),
    ],
  },
  {
    id: "gifts",
    label: "Gifts & Celebrations",
    icon: require("@/assets/3d/categories/gifts.png"),
    subcategories: [
      sub("giftboxes", "Gift Boxes"),
      sub("balloons", "Balloons"),
      sub("cards", "Cards"),
      sub("hampers", "Hampers"),
    ],
  },
  {
    id: "pet",
    label: "Pet Shop",
    icon: require("@/assets/categories/market/pet_supplies.png"),
    subcategories: [
      sub("dog", "Dog"),
      sub("cat", "Cat"),
      sub("toys", "Toys"),
      sub("grooming", "Grooming"),
    ],
  },
  {
    id: "kids",
    label: "Kids & Toys",
    icon: require("@/assets/categories/market/kids_baby.png"),
    subcategories: [
      sub("educational", "Educational"),
      sub("babygear", "Baby Gear"),
      sub("plush", "Plush"),
      sub("school", "School"),
    ],
  },
  {
    id: "sports",
    label: "Sports & Fitness",
    icon: require("@/assets/categories/market/sports_fitness.png"),
    subcategories: [
      sub("gym", "Gym"),
      sub("supplements", "Supplements"),
      sub("sportswear", "Sportswear"),
      sub("outdoor", "Outdoor"),
    ],
  },
  {
    id: "books",
    label: "Books & Stationery",
    icon: require("@/assets/categories/market/gifts_stationery.png"),
    subcategories: [
      sub("books", "Books"),
      sub("notebooks", "Notebooks"),
      sub("art", "Art"),
      sub("office", "Office"),
    ],
  },
  {
    id: "jewelry",
    label: "Jewelry & Watches",
    icon: require("@/assets/3d/categories/occasions.png"),
    subcategories: [
      sub("watches", "Watches"),
      sub("rings", "Rings & Necklaces"),
      sub("sunglasses", "Sunglasses"),
    ],
  },
  {
    id: "convenience",
    label: "Everyday Convenience",
    icon: require("@/assets/categories/market/groceries.png"),
    subcategories: [
      sub("travel", "Travel"),
      sub("umbrellas", "Umbrellas"),
      sub("bottles", "Bottles"),
      sub("hardware", "Hardware"),
    ],
  },
] as const;

export const SHOP_VERTICAL_IDS = SHOP_VERTICALS.map((vertical) => vertical.id);

export function getShopVertical(id: string | null | undefined): ShopVertical | undefined {
  if (!id) return undefined;
  return SHOP_VERTICALS.find((vertical) => vertical.id === id);
}

export type ShopVerticalMatch = {
  vertical: ShopVertical;
  subcategory: ShopSubCategory | null;
};

const MATCH_RULES: readonly {
  vertical: ShopVerticalId;
  any: readonly string[];
  subs: readonly { ids: readonly string[]; sub: string }[];
}[] = [
    {
      vertical: "pharmacy", any: ["pharma", "medic", "drug"], subs: [
        { ids: ["pain", "fever", "headache"], sub: "pain" },
        { ids: ["first aid", "bandage", "antiseptic", "wipes"], sub: "firstaid" },
        { ids: ["vitamin", "supplement", "immunity"], sub: "vitamins" },
        { ids: ["cold", "flu", "allergy", "cough"], sub: "coldflu" },
        { ids: ["skin", "cream", "lotion"], sub: "skincare" },
        { ids: ["baby", "infant"], sub: "baby" },
      ]
    },
    {
      vertical: "beauty", any: ["beauty", "cosmetic", "makeup", "skincare", "perfum", "salon"], subs: [
        { ids: ["skin", "serum", "cream"], sub: "skincare" },
        { ids: ["makeup", "lipstick", "mascara"], sub: "cosmetics" },
        { ids: ["hair", "shampoo", "conditioner"], sub: "haircare" },
        { ids: ["fragrance", "perfume", "parfum"], sub: "gifts" },
        { ids: ["nail", "body"], sub: "occasions" },
      ]
    },
    {
      vertical: "electronics", any: ["electronic", "tech", "phone", "laptop", "gadget", "computer"], subs: [
        { ids: ["phone", "smartphone", "iphone"], sub: "phones" },
        { ids: ["laptop", "notebook pc", "macbook"], sub: "laptops" },
        { ids: ["earphone", "headphone", "audio", "buds", "speaker"], sub: "audio" },
        { ids: ["charger", "cable", "power bank"], sub: "chargers" },
        { ids: ["tablet", "ipad"], sub: "tablets" },
        { ids: ["watch", "smartwatch", "band"], sub: "wearables" },
        { ids: ["gaming", "console", "controller"], sub: "gaming" },
      ]
    },
    {
      vertical: "flowers", any: ["flower", "floral", "plant", "bouquet"], subs: [
        { ids: ["bouquet"], sub: "bouquets" },
        { ids: ["rose"], sub: "roses" },
        { ids: ["plant", "potted", "orchid"], sub: "plants" },
        { ids: ["gift"], sub: "giftcombos" },
      ]
    },
    {
      vertical: "fashion", any: ["fashion", "clothing", "apparel", "boutique", "wear"], subs: [
        { ids: ["men"], sub: "men" },
        { ids: ["women", "dress"], sub: "women" },
        { ids: ["kid", "child"], sub: "kids" },
        { ids: ["jacket", "coat", "outerwear"], sub: "outerwear" },
        { ids: ["sport", "activewear", "legging"], sub: "activewear" },
      ]
    },
    {
      vertical: "shoes", any: ["shoe", "sneaker", "bag", "footwear"], subs: [
        { ids: ["sneaker"], sub: "sneakers" },
        { ids: ["formal", "dress shoe"], sub: "formal" },
        { ids: ["backpack"], sub: "backpacks" },
        { ids: ["handbag", "purse"], sub: "handbags" },
      ]
    },
    {
      vertical: "bakery", any: ["bakery", "patisserie", "pastry", "cake"], subs: [
        { ids: ["bread", "lavash"], sub: "bread" },
        { ids: ["cake"], sub: "cakes" },
        { ids: ["croissant"], sub: "croissants" },
        { ids: ["cookie", "biscuit"], sub: "cookies" },
      ]
    },
    {
      vertical: "home", any: ["home", "kitchen", "living", "household", "furniture"], subs: [
        { ids: ["kitchen", "cookware", "utensil"], sub: "kitchen" },
        { ids: ["bedding", "pillow", "sheet"], sub: "bedding" },
        { ids: ["light", "lamp", "bulb"], sub: "lighting" },
        { ids: ["storage", "box", "organizer"], sub: "storage" },
      ]
    },
    {
      vertical: "gifts", any: ["gift", "celebration", "balloon", "hamper"], subs: [
        { ids: ["gift box", "gift set"], sub: "giftboxes" },
        { ids: ["balloon"], sub: "balloons" },
        { ids: ["card"], sub: "cards" },
        { ids: ["hamper"], sub: "hampers" },
      ]
    },
    {
      vertical: "pet", any: ["pet", "dog", "cat", "animal"], subs: [
        { ids: ["dog"], sub: "dog" },
        { ids: ["cat"], sub: "cat" },
        { ids: ["toy", "play"], sub: "toys" },
        { ids: ["groom", "shampoo"], sub: "grooming" },
      ]
    },
    {
      vertical: "kids", any: ["kid", "toy", "baby gear", "children"], subs: [
        { ids: ["educational", "puzzle", "learning"], sub: "educational" },
        { ids: ["stroller", "baby gear"], sub: "babygear" },
        { ids: ["plush", "teddy"], sub: "plush" },
        { ids: ["school", "backpack"], sub: "school" },
      ]
    },
    {
      vertical: "sports", any: ["sport", "fitness", "gym", "outdoor"], subs: [
        { ids: ["gym", "dumbbell", "mat"], sub: "gym" },
        { ids: ["supplement", "protein"], sub: "supplements" },
        { ids: ["sportswear", "legging", "jersey"], sub: "sportswear" },
        { ids: ["outdoor", "camp", "hiking"], sub: "outdoor" },
      ]
    },
    {
      vertical: "books", any: ["book", "stationery", "paper", "office"], subs: [
        { ids: ["book"], sub: "books" },
        { ids: ["notebook", "journal"], sub: "notebooks" },
        { ids: ["art", "paint", "brush"], sub: "art" },
        { ids: ["office", "pen", "folder"], sub: "office" },
      ]
    },
    {
      vertical: "jewelry", any: ["jewel", "watch", "ring", "sunglass", "necklace"], subs: [
        { ids: ["watch"], sub: "watches" },
        { ids: ["ring", "necklace", "bracelet"], sub: "rings" },
        { ids: ["sunglass"], sub: "sunglasses" },
      ]
    },
    {
      vertical: "convenience", any: ["convenience", "travel", "everyday", "umbrella", "hardware"], subs: [
        { ids: ["travel", "luggage"], sub: "travel" },
        { ids: ["umbrella"], sub: "umbrellas" },
        { ids: ["bottle", "flask"], sub: "bottles" },
        { ids: ["hardware", "tool", "tape"], sub: "hardware" },
      ]
    },
  ];

/**
 * Best-effort mapping from free-form catalog text to a vertical + sub-category.
 * Returns null when nothing matches so the caller can keep the raw category
 * instead of inventing one.
 */
export function matchShopVertical(...parts: (string | null | undefined)[]): ShopVerticalMatch | null {
  const haystack = parts.filter(Boolean).join(" ").toLowerCase();
  if (!haystack) return null;
  for (const rule of MATCH_RULES) {
    if (!rule.any.some((token) => haystack.includes(token))) continue;
    const vertical = getShopVertical(rule.vertical);
    if (!vertical) continue;
    const matched = rule.subs.find((entry) => entry.ids.some((token) => haystack.includes(token)));
    const subcategory = matched
      ? vertical.subcategories.find((entry) => entry.id === matched.sub) ?? null
      : null;
    return { vertical, subcategory };
  }
  return null;
}
