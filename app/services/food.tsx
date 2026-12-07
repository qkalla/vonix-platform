import {
  AppText as Text,
  EmptyState,
  ErrorState,
  IconButton,
  SearchBar,
  SecondaryButton,
} from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Easing, FlatList, Image, InteractionManager, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, TouchableOpacity, View, type ViewStyle } from "react-native";
import * as Location from "expo-location";
import { useDispatch, useSelector } from "react-redux";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { AIAssistantSheet } from "@/components/AIAssistantSheet";
import { CartScreen as FoodCartScreen } from "@/components/CartScreen";
import { CheckoutScreen as FoodCheckoutScreen } from "@/components/CheckoutScreen";

import { OrderRatingScreen } from "@/components/OrderRatingScreen";
import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import {
  fetchActiveAnnouncements,
  type LiveAnnouncement,
} from "@/services/announcements";
import { useLockedPress } from "@/components/useLockedPress";
import { useTokens } from "@/components/ui/useTokens";
import {
  merchantCatalogCategories,
  normalizeMerchantCategory,
} from "@/constants/merchantCatalog";
import { retailCatalogCategories } from "@/constants/retailCatalog";
import { SHOP_VERTICALS, type ShopVerticalId } from "@/constants/shopCatalog";
import { useLanguage } from "@/services/language";
import {
  addSearchItemToBasket,
  fetchUnifiedSearch,
  type SearchItem,
  type UnifiedSearchResult,
} from "@/services/search";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { ServiceLoadingState } from "@/components/ServiceLoadingState";
import { formatRatingDisplay } from "@/components/commerce/StoreMedia";
import { customerFacingMenu } from "@/components/commerce/catalogItems";
import { selectionHaptic } from "@/services/haptics";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import {
  deleteDraftBasket,
  draftBasketFromCart,
  findDraftBasket,
  saveDraftBasket,
} from "@/services/draftBaskets";
import { recordHabitOrder } from "@/services/habits";
import { shouldApplyFoodOrderUpdate } from "@/services/foodOrderTracking";
import {
  foodOrderLiveActivityState,
} from "@/services/liveActivity";
import { useOrderLiveActivity } from "@/hooks/useOrderLiveActivity";
import {
  getCuratedRestaurants,
  getFoodCheckoutQuote,
  isFoodCheckoutQuoteExpired,
  foodOrderStatusTranslationKey,
  foodOrderTimelineTranslationKey,
  getFoodOrder,
  getRestaurantMenu,
  placeFoodOrder,
  type FoodAddon,
  type FoodCheckoutQuote,
  type FoodDataSource,
  type FoodMenuItem,
  type FoodOrder,
  type FoodOrderLine,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { ApiError } from "@/services/api";
import {
  parseAssistantCatalogResult,
  type AssistantCatalogResult,
} from "@/services/VonixAssistantEngine";
import { selectDestination, orderReadyForRating } from "@/store/vonixSlices";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { AuthRequiredError } from "@/services/authGuard";

type Stage = "restaurants" | "menu" | "cart" | "checkout" | "tracking";
const stageBackTarget: Partial<Record<Stage, Stage>> = {
  menu: "restaurants",
  cart: "menu",
  checkout: "cart",
  tracking: "restaurants",
};
const cuisineKeywords: Record<string, string[]> = {
  pizza: ["pizza", "պիցցա"],
  khachapuri: ["khachapuri"],
  burgers: ["burger"],
  shawarma: ["shawarma", "shaurma"],
  kebab: ["kebab", "kabab", "qebab"],
  chicken: ["chicken"],
  wok: ["wok", "ramen", "noodle", "asian"],
  steaks: ["steak", "grill", "meat"],
  pasta: ["pasta", "spaghetti", "italian"],
  poke: ["poke", "hawaiian"],
  cafes: ["cafe", "coffee"],
  bars: ["bar", "cocktail", "pub"],
};

/** Grocery rail chips → store-name keywords (same haystack as cuisine filters). */
const groceryKeywords: Record<string, string[]> = {
  dairy: ["dairy", "կաթ"],
  fruits: ["fruit"],
  vegetables: ["vegetable", "green"],
  beverages: ["beverage", "drink"],
  meat: ["meat", "butcher"],
  bakery: ["bakery", "bread"],
};
type CartLine = FoodOrderLine & {
  key: string;
  item: FoodMenuItem;
  addons: FoodAddon[];
};
type Filter = "all" | "Yerevan" | "Regional Armenia";
type CategoryFilter = "all" | "restaurant" | "grocery";
type RetailCategory = ShopVerticalId | "grocery" | "shop";

const SHOP_VERTICAL_IDS: readonly RetailCategory[] = [
  "grocery",
  ...SHOP_VERTICALS.map((vertical) => vertical.id as RetailCategory),
];

const isRetailCategory = (value: unknown): value is RetailCategory =>
  typeof value === "string" && SHOP_VERTICAL_IDS.includes(value as RetailCategory);

/** Per-vertical search affordance — never the old generic craving placeholder. */
const RETAIL_SEARCH_PLACEHOLDER: Record<RetailCategory, string> = {
  pharmacy: "Medicines, vitamins, first aid",
  beauty: "Skincare, makeup, fragrance",
  electronics: "Phones, laptops, audio",
  flowers: "Bouquets, plants, gifts",
  fashion: "Clothes, dresses, outerwear",
  shoes: "Sneakers, boots, bags",
  bakery: "Bread, cakes, pastries",
  home: "Home, kitchen, decor",
  gifts: "Gifts for every occasion",
  pet: "Pet food, care, supplies",
  kids: "Kids clothes, toys, games",
  sports: "Sportswear, gym, outdoors",
  books: "Books, stationery, learning",
  jewelry: "Rings, necklaces, watches",
  convenience: "Everyday essentials",
  grocery: "Search groceries",
  shop: "Search shops and stores",
};
function retailSearchPlaceholder(category?: RetailCategory, hub?: string): string {
  if (category) return RETAIL_SEARCH_PLACEHOLDER[category] ?? "Search products";
  if (hub === "grocery") return "Search groceries";
  if (hub === "shop" || hub === "market" || hub === "retail") return "Search shops";
  return "Search products";
}
type BrowseCategory =
  | "pizza" | "khachapuri" | "burgers" | "shawarma" | "kebab"
  | "chicken" | "wok" | "steaks" | "pasta" | "poke"
  | "cafes" | "bars" | "pharmacy" | "grocery"
  | "beauty" | "haircare" | "baby" | "electronics" | "boutiques"
  | "firstaid" | "vitamins" | "coldflu" | "pain" | "skincare"
  | "cosmetics" | "gifts" | "bouquets" | "occasions"
  | "organic" | "plants" | "allergy"
  | "vegetables" | "meat" | "seafood" | "dairy"
  | "beverages" | "snacks" | "sweets" | "bakery" | "fruits";

const browseCategoryArt: Record<BrowseCategory, number> = {
  pizza: require("@/assets/3d/categories/pizza.png"),
  khachapuri: require("@/assets/3d/categories/khachapuri.png"),
  burgers: require("@/assets/3d/categories/burgers.png"),
  shawarma: require("@/assets/3d/categories/shawarma.png"),
  kebab: require("@/assets/3d/categories/kebab.png"),
  chicken: require("@/assets/3d/categories/chicken.png"),
  wok: require("@/assets/3d/categories/wok.png"),
  steaks: require("@/assets/3d/categories/steaks.png"),
  pasta: require("@/assets/3d/categories/pasta.png"),
  poke: require("@/assets/3d/categories/poke.png"),
  cafes: require("@/assets/3d/categories/coffee_tea.png"),
  bars: require("@/assets/3d/categories/bars.png"),
  pharmacy: require("@/assets/3d/categories/pharmacy.png"),
  grocery: require("@/assets/3d/categories/grocery.png"),
  beauty: require("@/assets/3d/categories/beauty.png"),
  haircare: require("@/assets/3d/categories/haircare.png"),
  baby: require("@/assets/3d/categories/baby_kids.png"),
  electronics: require("@/assets/3d/categories/electronics.png"),
  boutiques: require("@/assets/3d/categories/hub_boutiques.png"),
  firstaid: require("@/assets/3d/categories/pharmacy.png"),
  vitamins: require("@/assets/3d/categories/pharmacy.png"),
  coldflu: require("@/assets/3d/categories/pain.png"),
  pain: require("@/assets/3d/categories/pain.png"),
  skincare: require("@/assets/3d/categories/beauty.png"),
  cosmetics: require("@/assets/3d/categories/beauty.png"),
  gifts: require("@/assets/3d/categories/gifts.png"),
  bouquets: require("@/assets/3d/categories/bouquets.png"),
  occasions: require("@/assets/3d/categories/occasions.png"),
  organic: require("@/assets/3d/categories/fruits_veg.png"),
  plants: require("@/assets/3d/categories/roses.png"),
  allergy: require("@/assets/3d/categories/pharmacy.png"),
  vegetables: require("@/assets/3d/categories/fruits_veg.png"),
  meat: require("@/assets/3d/categories/steaks.png"),
  seafood: require("@/assets/3d/categories/seafood.png"),
  dairy: require("@/assets/3d/categories/dairy_eggs.png"),
  beverages: require("@/assets/3d/categories/bars.png"),
  snacks: require("@/assets/3d/categories/snacks.png"),
  sweets: require("@/assets/3d/categories/snacks.png"),
  bakery: require("@/assets/3d/categories/khachapuri.png"),
  fruits: require("@/assets/3d/categories/fruits_veg.png"),
};

type CategoryArtRule = readonly [readonly string[], number];

/**
 * Single source of truth for category → artwork matching.
 * Used by BOTH the listing category rail and the inside-store menu pills so
 * every vertical keeps the same icon in both places (one require list only).
 * Order matters: the first matching rule wins, so specific verticals are
 * listed before the generic grocery keywords.
 */
const categoryArtRules: readonly CategoryArtRule[] = [
  [["pizza", "margherita", "pepperoni"], browseCategoryArt.pizza],
  [["khachapuri", "adjarian", "imeruli", "georgian"], browseCategoryArt.khachapuri],
  [["burger", "cheeseburger", "whopper"], browseCategoryArt.burgers],
  [["shawarma", "shaurma", "wrap", "sandwich", "gyro", "lavash"], browseCategoryArt.shawarma],
  [["kebab", "kabab", "skewer", "shashlik", "lula"], browseCategoryArt.kebab],
  [["chicken", "poultry", "wings", "nugget"], browseCategoryArt.chicken],
  [["wok", "noodle", "ramen", "asian", "stir fry", "sushi"], browseCategoryArt.wok],
  [["steak", "grill", "bbq", "ribeye"], browseCategoryArt.steaks],
  [["pasta", "spaghetti", "lasagna", "italian"], browseCategoryArt.pasta],
  [["poke", "hawaiian", "grain bowl"], browseCategoryArt.poke],
  [["cafe", "coffee", "tea", "dessert", "bakery", "pastry", "ciabatta"], browseCategoryArt.cafes],
  [["bar", "cocktail", "alcohol", "wine", "beer", "spirits"], browseCategoryArt.bars],
  [["first aid", "firstaid", "bandage", "antiseptic", "plaster", "gauze"], browseCategoryArt.firstaid],
  [["vitamin", "supplement", "omega", "collagen", "mineral", "zinc"], browseCategoryArt.vitamins],
  [["cold", "flu", "allergy", "cough", "throat", "sinus"], browseCategoryArt.coldflu],
  [["pain", "fever", "ibuprofen", "paracetamol", "headache", "analgesic", "aspirin"], browseCategoryArt.pain],
  [["skincare", "serum", "lotion", "spf", "sunscreen", "moistur", "cleanser"], browseCategoryArt.skincare],
  [["makeup", "cosmetic", "lipstick", "mascara", "foundation", "palette"], browseCategoryArt.cosmetics],
  [["fragrance", "perfume", "eau de", "bath", "body care"], browseCategoryArt.beauty],
  [["haircare", "shampoo", "conditioner", "hair mask"], browseCategoryArt.haircare],
  [["beauty", "makeup artistry", "nails", "salon"], browseCategoryArt.beauty],
  [["baby", "diaper", "infant", "formula"], browseCategoryArt.baby],
  [["electronic", "gadget", "tech", "phone", "laptop", "headphone", "charger"], browseCategoryArt.electronics],
  [["fashion", "cloth", "apparel", "accessor", "shoes", "sneaker", "jewel", "watch"], browseCategoryArt.boutiques],
  [["sport", "fitness", "gym", "outdoor"], browseCategoryArt.boutiques],
  [["toy", "kids", "game", "puzzle"], browseCategoryArt.gifts],
  [["stationery", "book", "pen", "notebook", "pet", "home", "kitchen", "household", "cleaning"], browseCategoryArt.grocery],
  [["plant", "flower", "bouquet", "rose"], browseCategoryArt.bouquets],
  [["occasion", "anniversary", "wedding", "celebration"], browseCategoryArt.occasions],
  [["gift", "present", "souvenir"], browseCategoryArt.gifts],
  [["organic", "bio", "natural", "farm"], browseCategoryArt.organic],
  [["pharmacy", "medicine", "prescription", "otc", "medical", "health"], browseCategoryArt.pharmacy],
  [["fruit", "vegetable", "produce", "greens"], browseCategoryArt.vegetables],
  [["meat", "poultry counter", "sausage", "deli"], browseCategoryArt.meat],
  [["seafood", "fish", "shrimp"], browseCategoryArt.seafood],
  [["dairy", "milk", "cheese", "yogurt", "butter"], browseCategoryArt.dairy],
  [["beverage", "juice", "water", "soda", "drink"], browseCategoryArt.beverages],
  [["snack", "chip", "cracker", "nut"], browseCategoryArt.snacks],
  [["sweet", "chocolate", "candy", "cookie"], browseCategoryArt.sweets],
  [["bakery", "bread", "lavash", "croissant"], browseCategoryArt.bakery],
  [["grocery", "groceries", "supermarket", "market", "all"], browseCategoryArt.grocery],
];

/** Icon shown when a product has no photo — matched to the product name. */
const itemIconRules: readonly [readonly string[], keyof typeof Ionicons.glyphMap][] = [
  [["pill", "tab", "capsule", "ibuprofen", "paracetamol", "aspirin", "mg"], "medkit-outline"],
  [["syrup", "drop", "spray", "balm", "cream", "ointment"], "flask-outline"],
  [["vitamin", "supplement", "omega", "zinc", "magnesium"], "nutrition-outline"],
  [["shampoo", "conditioner", "hair"], "sparkles-outline"],
  [["serum", "lotion", "skincare", "moistur", "spf", "sunscreen"], "water-outline"],
  [["lipstick", "mascara", "makeup", "foundation", "palette"], "color-palette-outline"],
  [["perfume", "fragrance", "eau"], "rose-outline"],
  [["phone", "smartphone", "iphone", "galaxy", "gb", "tb"], "phone-portrait-outline"],
  [["laptop", "macbook", "computer", "notebook"], "laptop-outline"],
  [["headphone", "earbud", "speaker", "audio"], "headset-outline"],
  [["charger", "cable", "power bank", "adapter"], "battery-charging-outline"],
  [["watch", "band"], "watch-outline"],
  [["milk", "dairy", "cheese", "yogurt", "butter"], "cafe-outline"],
  [["bread", "bakery", "croissant", "lavash"], "pizza-outline"],
  [["meat", "chicken", "beef", "pork", "sausage"], "restaurant-outline"],
  [["fish", "seafood", "shrimp", "salmon"], "fish-outline"],
  [["vegetable", "fruit", "tomato", "apple", "banana", "potato", "onion"], "leaf-outline"],
  [["water", "juice", "drink", "cola", "coffee", "tea"], "beer-outline"],
  [["chocolate", "sweet", "candy", "cookie", "cake"], "ice-cream-outline"],
  [["soap", "detergent", "clean", "paper", "tissue"], "water-outline"],
  [["baby", "diaper", "wipes"], "happy-outline"],
  [["toy", "gift", "bouquet", "flower"], "gift-outline"],
  [["book", "pen", "notebook", "stationery"], "book-outline"],
  [["shirt", "jacket", "jeans", "dress", "shoe", "sneaker"], "shirt-outline"],
  [["ring", "necklace", "earring", "jewel"], "diamond-outline"],
  [["ball", "fitness", "yoga", "dumbbell", "bike"], "barbell-outline"],
];

/** Seed/demo catalog rows ship "Demo item from …" copy — never show it. */
const customerFacingDescription = (description?: string | null): string | null => {
  const value = description?.trim();
  if (!value || value.toLowerCase().startsWith("demo ")) return null;
  return value;
};

function itemIcon(item: { name: string; description?: string }): keyof typeof Ionicons.glyphMap {
  const haystack = `${item.name} ${item.description ?? ""}`.toLocaleLowerCase();
  for (const [keys, icon] of itemIconRules) {
    if (keys.some((key) => haystack.includes(key))) return icon;
  }
  return "cube-outline";
}

const browseCategories: readonly {
  id: BrowseCategory;
  category: Exclude<CategoryFilter, "all">;
}[] = [
  { id: "pizza", category: "restaurant" },
  { id: "khachapuri", category: "restaurant" },
  { id: "burgers", category: "restaurant" },
  { id: "shawarma", category: "restaurant" },
  { id: "kebab", category: "restaurant" },
  { id: "chicken", category: "restaurant" },
  { id: "wok", category: "restaurant" },
  { id: "steaks", category: "restaurant" },
  { id: "pasta", category: "restaurant" },
  { id: "poke", category: "restaurant" },
  { id: "cafes", category: "restaurant" },
  { id: "bars", category: "restaurant" },
  { id: "dairy", category: "grocery" },
  { id: "fruits", category: "grocery" },
  { id: "vegetables", category: "grocery" },
  { id: "beverages", category: "grocery" },
  { id: "meat", category: "grocery" },
  { id: "bakery", category: "grocery" },
];



const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

const terminalStatuses = new Set<FoodOrder["status"]>([
  "delivered",
  "cancelled",
  "failed",
]);
export default function FoodScreen() {
  const dispatch = useDispatch();
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const { state: connectionState, retry } = useConnectivity();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    category: routeCategory,
    retailCategory: routeRetailCategory,
    assistantResult: routeAssistantResult,
    hub: routeHub,
    merchantId: routeMerchantId,
    store: routeStoreId,
    subcategory: routeSubcategory,
  } = useLocalSearchParams<{
    category?: string;
    retailCategory?: string;
    assistantResult?: string;
    hub?: string;
    merchantId?: string;
    store?: string;
    subcategory?: string;
  }>();
  // Retail store deep-link (from the Shops list) opens that store's own menu.
  const storeParamId = routeStoreId ?? routeMerchantId;
  const retailCategory = isRetailCategory(routeRetailCategory)
    ? routeRetailCategory
    : undefined;
  const hub =
    routeHub === "restaurants" ||
    routeHub === "grocery" ||
    routeHub === "shop" ||
    routeHub === "retail" ||
    routeHub === "market"
      ? routeHub
      : undefined;
  const retailCategories = useMemo<RetailCategory[]>(
    () =>
      retailCategory
        ? [retailCategory]
        : hub === "shop" || hub === "retail" || hub === "market"
          ? (SHOP_VERTICALS.map((vertical) => vertical.id as RetailCategory) as RetailCategory[])
          : [],
    [hub, retailCategory],
  );
  // Retail / grocery / pharmacy catalogs render as a 2-column product grid.
  const catalogGrid = retailCategories.length > 0;
  // Auto GPS origin keeps the delivery header truthful while the store resolves.
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const deliveryLocation = deliveryPlace?.location;
  const [gpsPoint, setGpsPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const deliveryPinKey = deliveryPlace
    ? `${deliveryPlace.location.lat}:${deliveryPlace.location.lng}:${deliveryPlace.description}`
    : null;
  const [stage, setStage] = useState<Stage>("restaurants");
  const handleStageBack = useCallback(() => {
    const target = stageBackTarget[stage];
    if (target) {
      selectionHaptic();
      setStage(target);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, [router, setStage, stage]);
  usePreventRemove(stage !== "restaurants", () => handleStageBack());
  const filter: Filter = "all";
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(
    hub === "grocery" || retailCategory || routeCategory === "grocery"
      ? "grocery"
      : hub === "restaurants" || routeCategory === "restaurant" || !hub && !routeCategory && !retailCategory
        ? "restaurant"
        : "all",
  );
  const [cuisineFilter, setCuisineFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [unifiedSearch, setUnifiedSearch] =
    useState<UnifiedSearchResult | null>(null);
  const [unifiedSearching, setUnifiedSearching] = useState(false);
  const [addedSearchItem, setAddedSearchItem] = useState<string | null>(null);
  const [restaurants, setRestaurants] = useState<FoodRestaurant[]>([]);
  const [headerBanners, setHeaderBanners] = useState<LiveAnnouncement[]>([]);
  const catalogLoadedRef = useRef(false);
  const [foodDataSource, setFoodDataSource] =
    useState<FoodDataSource>("network");
  const [restaurant, setRestaurant] = useState<FoodRestaurant | null>(null);
  const [menu, setMenu] = useState<FoodMenuItem[]>([]);
  const [menuUnavailable, setMenuUnavailable] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [detailItem, setDetailItem] = useState<FoodMenuItem | null>(null);
  const pendingFoodAddRef = useRef<{
    item: FoodMenuItem;
    dismissDetail: boolean;
  } | null>(null);
  const [configurations, setConfigurations] = useState<
    Record<string, Record<string, string[]>>
  >({});
  const [order, setOrder] = useState<FoodOrder | null>(null);
  const [checkoutQuote, setCheckoutQuote] = useState<{
    quote: FoodCheckoutQuote;
    requestKey: string;
  } | null>(null);
  const [coinRedemptionAmd, setCoinRedemptionAmd] = useState(0);
  const [coinAvailability, setCoinAvailability] = useState<{
    basketKey: string;
    maxAmd: number;
  } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteRevision, setQuoteRevision] = useState(0);
  const quoteRetryKeyRef = useRef<string | null>(null);
  const placingRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [assistantVisible, setAssistantVisible] = useState(false);
  const [assistantSessionKey] = useState(0);
  const [confirmedDeliveryPinKey, setConfirmedDeliveryPinKey] = useState<string | null>(null);
  const [cashPaymentConfirmed, setCashPaymentConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuRequest = useRef<AbortController | null>(null);
  const draftRestorePending = useRef(false);
  const consumedAssistantResult = useRef<string | null>(null);
  const liveActivityEndedFor = useRef<string | null>(null);
  const liveActivityServiceLabel = useMemo(() => {
    if (order?.serviceType === "taxi") return "Vonix";
    if (order?.serviceType === "moped") return "Moped Express";
    if (order?.serviceType === "cargo") return "Vonix Cargo";
    return restaurant?.category === "grocery" ? "Vonix Grocery" : "Vonix Food";
  }, [order?.serviceType, restaurant?.category]);
  const { publish: publishLiveActivity, end: endLiveActivity } =
    useOrderLiveActivity({
      orderId: order?.id ?? null,
      serviceLabel: liveActivityServiceLabel,
      serviceKind:
        order?.serviceType === "taxi"
          ? "ride"
          : order?.serviceType === "moped"
            ? "moped"
            : order?.serviceType === "cargo"
              ? "cargo"
              : "food",
      active: Boolean(order),
    });

  useEffect(
    () => () => menuRequest.current?.abort(),
    [],
  );

  useEffect(() => {
    if (deliveryLocation) return;
    let active = true;
    void (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted || !active) return;
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (active) {
          setGpsPoint({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          });
        }
      } catch (cause) {
        console.warn("Could not read GPS location for nearby venues.", cause);
      }
    })();
    return () => {
      active = false;
    };
  }, [deliveryLocation]);

  const catalogLocation = deliveryLocation ?? gpsPoint ?? undefined;
  const consumedMerchantParam = useRef<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    if (!catalogLoadedRef.current) setLoading(true);
    void getCuratedRestaurants(language, controller.signal, catalogLocation)
      .then((catalog) => {
        setRestaurants(catalog.restaurants);
        catalogLoadedRef.current = true;
        setFoodDataSource(catalog.source);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load the curated food catalog.", cause);
        setError(t("food.searchUnavailable"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [
    catalogLocation,
    connectionState,
    language,
    t,
  ]);

  useEffect(() => {
    let active = true;
    void fetchActiveAnnouncements(language, "FOOD_HEADER")
      .then((list) => {
        if (active) {
          setHeaderBanners(
            list.filter(
              (a) =>
                a.placement === "FOOD_HEADER" ||
                (a.placement == null && a.type === "BANNER"),
            ),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [language]);

  const normalizedSearch = searchQuery.trim();
  const updateSearchQuery = (query: string) => {
    setSearchQuery(query);
    setUnifiedSearch(null);
    setUnifiedSearching(query.trim().length >= 2);
  };
  useEffect(() => {
    if (normalizedSearch.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setUnifiedSearching(true);
      void fetchUnifiedSearch(normalizedSearch, controller.signal, catalogLocation, language)
        .then((data) => {
          if (!controller.signal.aborted) setUnifiedSearch(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) setUnifiedSearch(null);
        })
        .finally(() => {
          if (!controller.signal.aborted) setUnifiedSearching(false);
        });
    }, 280);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [catalogLocation, language, normalizedSearch]);

  const openSearchMerchant = useCallback(
    (merchant: { id: string }) => {
      selectionHaptic();
      router.setParams({ merchantId: merchant.id });
    },
    [router],
  );

  const addSearchResult = useCallback(
    async (item: SearchItem) => {
      selectionHaptic();
      try {
        await addSearchItemToBasket(item);
        setAddedSearchItem(item.id);
        setTimeout(() => setAddedSearchItem(null), 1600);
      } catch (cause) {
        console.warn("Could not add search result to the draft basket.", cause);
      }
    },
    [],
  );

  useEffect(() => {
    const orderId = order?.id;
    const orderStatus = order?.status;
    if (
      stage !== "tracking" ||
      !orderId ||
      !orderStatus ||
      terminalStatuses.has(orderStatus)
    ) return;
    let active = true;
    const refresh = async () => {
      try {
        const next = await getFoodOrder(orderId);
        if (active) {
          setOrder((current) => {
            if (!current) return current;
            const trackingAdvanced =
              next.trackingStage !== undefined &&
              next.trackingStage > (current.trackingStage ?? 0);
            return shouldApplyFoodOrderUpdate(
              current.status,
              current.trackingStage,
              next.status,
              next.trackingStage,
            ) ||
              current.status === next.status ||
              trackingAdvanced
              ? next
              : current;
          });
        }
      } catch (cause) {
        if (active) {
          console.error("Could not refresh food order tracking.", cause);
          setError(t("food.trackingUnavailable"));
        }
      }
    };
    const unsubscribe = subscribeToOrderStatus(orderId, (event) => {
      if (event.orderId === orderId) void refresh();
    });
    const timer = setInterval(() => void refresh(), 12000);
    return () => {
      active = false;
      clearInterval(timer);
      unsubscribe();
    };
  }, [order?.id, order?.status, stage, t]);

  useEffect(() => {
    if (!order) return;
    if (terminalStatuses.has(order.status)) {
      if (liveActivityEndedFor.current !== order.id) {
        liveActivityEndedFor.current = order.id;
        if (order.status === "delivered") {
          dispatch(orderReadyForRating(order.id));
          const state = foodOrderLiveActivityState(order);
          const {
            etaMinutes: _etaMinutes,
            distanceLeftMeters: _distanceLeftMeters,
            ...completedState
          } = state;
          endLiveActivity(order.status, {
            ...completedState,
            orderStatus: "COMPLETED",
            progressRatio: 1,
          });
        } else {
          endLiveActivity(order.status);
        }
      }
      return;
    }
    publishLiveActivity(foodOrderLiveActivityState(order));
  }, [dispatch, endLiveActivity, order, publishLiveActivity]);
  const visibleRestaurants = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return restaurants.filter((item) => {
      if (filter !== "all" && item.region !== filter) return false;
      if (retailCategories.length) {
        const itemCategory = item.retailCategory as RetailCategory | undefined;
        if (!itemCategory || !retailCategories.includes(itemCategory)) {
          return false;
        }
      } else if (categoryFilter !== "all") {
        if (item.category !== categoryFilter) return false;
        if (categoryFilter === "grocery" && item.retailCategory) return false;
      }
      if (query && !item.name.toLowerCase().includes(query)) return false;
      if (cuisineFilter && (hub === "restaurants" || categoryFilter === "grocery")) {
        const keywords =
          categoryFilter === "grocery"
            ? (groceryKeywords[cuisineFilter] ?? [])
            : (cuisineKeywords[cuisineFilter] ?? []);
        const haystack = `${item.name} ${item.town}`.toLowerCase();
        if (!keywords.some((keyword) => haystack.includes(keyword))) return false;
      }
      return true;
    });
  }, [
    categoryFilter,
    cuisineFilter,
    filter,
    hub,
    restaurants,
    retailCategories,
    searchQuery,
  ]);
  const menuCategories = useMemo(() => {
    const activeRetail = restaurant?.retailCategory ?? retailCategories[0];
    const present = [...new Set(menu.map((item) => item.sectionName?.trim()).filter(Boolean))] as string[];
    // Retail storefronts (Sweet House, boutiques, groceries…): the pills must
    // come from the store's own menu sections — never the hardcoded
    // SHOP/PHARMACY/BEAUTY vertical lists, which leaked Skincare/Makeup into
    // unrelated stores.
    if (activeRetail && present.length > 0) {
      const seen = new Set<string>();
      const ordered: string[] = [];
      for (const label of present) {
        const key = normalizeMerchantCategory(label);
        if (key && !seen.has(key)) {
          seen.add(key);
          ordered.push(label);
        }
      }
      return ["All", ...ordered];
    }
    const verticalSections = activeRetail
      ? (SHOP_VERTICALS.find((vertical) => vertical.id === activeRetail)?.subcategories ?? [])
          .map((sub) => sub.label)
      : [];
    const standard = activeRetail === "grocery"
      ? merchantCatalogCategories.grocery
      : activeRetail
        ? [
            ...verticalSections,
            ...(retailCatalogCategories[
              (activeRetail === "shop"
                ? "SHOP"
                : activeRetail === "pharmacy"
                  ? "PHARMACY"
                  : "BEAUTY") as keyof typeof retailCatalogCategories
            ] ?? []),
          ]
        : restaurant?.category === "grocery"
          ? merchantCatalogCategories.grocery
          : merchantCatalogCategories.restaurant;
    // Deduplicate labels: dedupe across (vertical sections ∪ catalog) so every
    // pill is 100% unique, and never let a custom section collide with one.
    const seenKeys = new Set<string>();
    const push = (label: string) => {
      const key = normalizeMerchantCategory(label);
      if (!key || seenKeys.has(key)) return false;
      seenKeys.add(key);
      return true;
    };
    const ordered: string[] = [];
    standard.forEach((label) => {
      if (push(label)) ordered.push(label);
    });
    present.forEach((label) => {
      if (push(label)) ordered.push(label);
    });
    return ["All", ...ordered];
  }, [menu, restaurant?.category, restaurant?.retailCategory, retailCategories]);
  const activeRouteSubcategory = useMemo(() => {
    const raw = routeSubcategory ?? null;
    if (!raw || Array.isArray(raw)) return null;
    const decoded = String(raw).trim();
    if (!decoded) return null;
    const match = menuCategories.find(
      (category) =>
        normalizeMerchantCategory(category) === normalizeMerchantCategory(decoded),
    );
    return match ?? null;
  }, [menuCategories, routeSubcategory]);
  const [menuCategoryOverride, setMenuCategoryOverride] = useState<{
    restaurantId: string | null;
    category: string;
  } | null>(null);
  // A subcategory pill from the Shops list pre-selects its matching menu section.
  // A manual pill tap is remembered per merchant through `menuCategoryOverride`,
  // so it is never overridden mid-session.
  const activeMenuCategory =
    menuCategoryOverride && menuCategoryOverride.restaurantId === (restaurant?.id ?? null)
      ? menuCategoryOverride.category
      : activeRouteSubcategory ?? "All";
  const selectMenuCategory = useCallback(
    (category: string) => setMenuCategoryOverride({ restaurantId: restaurant?.id ?? null, category }),
    [restaurant?.id],
  );
  const visibleMenu = useMemo(() => {
    if (activeMenuCategory === "All") return menu;
    const exact = menu.filter(
      (item) =>
        normalizeMerchantCategory(item.sectionName ?? "Other") ===
        normalizeMerchantCategory(activeMenuCategory),
    );
    // A stale/normalised pill selection must never blank the catalogue.
    return exact.length > 0 ? exact : menu;
  }, [activeMenuCategory, menu]);
  const subtotal = cart.reduce((sum, line) => {
    const addonsTotal = line.addons.reduce((value, addon) => value + addon.priceAmd, 0);
    return sum + (line.item.priceAmd + addonsTotal) * line.quantity;
  }, 0);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const [cartBump] = useState(() => new Animated.Value(1));
  const cartCountRef = useRef(cartCount);
  useEffect(() => {
    if (cartCount === cartCountRef.current) return;
    cartCountRef.current = cartCount;
    if (cartCount === 0) return;
    cartBump.stopAnimation();
    cartBump.setValue(0.97);
    Animated.timing(cartBump, {
      toValue: 1,
      duration: 160,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [cartBump, cartCount]);
  const orderLines = useMemo(
    () =>
      cart.map(({ menuItemId, quantity, selectedAddons }) => ({
        menuItemId,
        quantity,
        selectedAddons,
      })),
    [cart],
  );

  useEffect(() => {
    if (!restaurant || draftRestorePending.current) return;
    const draft = draftBasketFromCart({
      merchantId: restaurant.id,
      merchantName: restaurant.name,
      merchantImageUrl: restaurant.photoUrl ?? null,
      storeCategory: restaurant.category,
      retailCategory: restaurant.retailCategory ?? null,
      items: cart,
      deliveryMinutes: restaurant.deliveryMinutes,
    });
    if (draft) {
      void saveDraftBasket(draft).catch(() => undefined);
    } else {
      void deleteDraftBasket(restaurant.id).catch(() => undefined);
    }
  }, [cart, restaurant]);
  const orderLinesKey = JSON.stringify(orderLines);
  const basketQuoteKey = JSON.stringify([
    restaurant?.id,
    deliveryPlace?.location,
    deliveryPlace?.description,
    language,
    orderLinesKey,
  ]);
  const quoteInputKey = JSON.stringify([basketQuoteKey, coinRedemptionAmd]);
  const maxCoinRedemptionAmd =
    coinAvailability?.basketKey === basketQuoteKey
      ? coinAvailability.maxAmd
      : 0;
  const activeCheckoutQuote =
    checkoutQuote?.requestKey === quoteInputKey ? checkoutQuote.quote : null;
  const cartRequiresPrescription = cart.some(
    (line) => line.item.requiresPrescription,
  );

  useEffect(() => {
    if (stage !== "checkout" || !restaurant || !deliveryPlace || !orderLines.length) return;
    if (cartRequiresPrescription) {
      return;
    }
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => {
        if (controller.signal.aborted) return null;
        setQuoteLoading(true);
        setError(null);
        return getFoodCheckoutQuote({
          restaurantId: restaurant.id,
          deliveryLocation: deliveryPlace.location,
          deliveryAddress: deliveryPlace.description,
          items: orderLines,
          language,
          vonixCoinsToRedeem: coinRedemptionAmd,
          signal: controller.signal,
        });
      })
      .then((quote) => {
        if (quote && !controller.signal.aborted) {
          quoteRetryKeyRef.current = null;
          setCheckoutQuote({ quote, requestKey: quoteInputKey });
          setCoinAvailability({
            basketKey: basketQuoteKey,
            maxAmd: quote.maxCoinRedemptionAmd,
          });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Food checkout quote fetch failed; retrying silently.", cause);
        if (quoteRetryKeyRef.current !== quoteInputKey) {
          quoteRetryKeyRef.current = quoteInputKey;
          setTimeout(() => {
            if (!controller.signal.aborted) {
              setQuoteRevision((revision) => revision + 1);
            }
          }, 1_500);
          return;
        }
        quoteRetryKeyRef.current = null;
        setError(t("food.quoteUnavailable"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setQuoteLoading(false);
      });
    return () => controller.abort();
  }, [
    deliveryPlace?.description,
    deliveryPlace?.location.lat,
    deliveryPlace?.location.lng,
    deliveryPlace,
    language,
    orderLines,
    orderLines.length,
    orderLinesKey,
    coinRedemptionAmd,
    basketQuoteKey,
    connectionState,
    quoteInputKey,
    quoteRevision,
    restaurant,
    restaurant?.id,
    cartRequiresPrescription,
    stage,
    t,
  ]);

  useEffect(() => {
    if (stage !== "checkout" || cartRequiresPrescription) return;
    const timer = setInterval(() => {
      const quote = activeCheckoutQuote;
      if (!quote) return;
      const expiresInMs = Date.parse(quote.expiresAt) - Date.now();
      if (Number.isFinite(expiresInMs) && expiresInMs < 60_000) {
        setQuoteRevision((revision) => revision + 1);
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [activeCheckoutQuote, cartRequiresPrescription, stage]);

  const openRestaurant = useCallback(async (selected: FoodRestaurant) => {
    draftRestorePending.current = true;
    menuRequest.current?.abort();
    const controller = new AbortController();
    menuRequest.current = controller;
    setLoading(true);
    setError(null);
    setMenuUnavailable(false);
    setRestaurant(selected);
    setCart([]);
    setCheckoutQuote(null);
    setConfigurations({});
    try {
      const nextMenu = await getRestaurantMenu(selected.id, language, controller.signal);
      if (controller.signal.aborted) {
        draftRestorePending.current = false;
        return;
      }
      const customerMenu = customerFacingMenu(nextMenu);
      setMenu(customerMenu.items);
      setMenuUnavailable(customerMenu.unavailable);
      setMenuCategoryOverride(null);
      setFoodDataSource(nextMenu.source);
      const draft = await findDraftBasket(selected.id).catch(() => null);
      draftRestorePending.current = false;
      if (!controller.signal.aborted && draft?.items.length) {
        setCart(draft.items as CartLine[]);
        setStage("cart");
      } else {
        setStage("menu");
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      console.error("Could not load restaurant menu.", cause);
      draftRestorePending.current = false;
      setError(t("food.menuUnavailable"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [language, setStage, t]);

  useEffect(() => {
    if (
      !storeParamId ||
      consumedMerchantParam.current === storeParamId ||
      loading ||
      restaurant
    ) {
      return;
    }
    const target = restaurants.find((item) => item.id === storeParamId);
    if (!target) return;
    consumedMerchantParam.current = storeParamId;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return openRestaurant(target);
    });
    return () => {
      active = false;
    };
  }, [loading, openRestaurant, restaurant, restaurants, storeParamId]);

  const toggleOption = (
    item: FoodMenuItem,
    groupId: string,
    optionId: string,
    maxSelections: number,
  ) => {
    setConfigurations((current) => {
      const itemSelection = current[item.id] ?? {};
      const selected = itemSelection[groupId] ?? [];
      const nextSelection = selected.includes(optionId)
        ? selected.filter((id) => id !== optionId)
        : maxSelections === 1
          ? [optionId]
          : selected.length < maxSelections
            ? [...selected, optionId]
            : selected;
      return {
        ...current,
        [item.id]: { ...itemSelection, [groupId]: nextSelection },
      };
    });
  };

  const addItem = (item: FoodMenuItem): boolean => {
    const selection = configurations[item.id] ?? {};
    const selectedAddons: FoodOrderLine["selectedAddons"] = [];
    const addons: FoodAddon[] = [];
    for (const group of item.optionGroups) {
      const optionIds = selection[group.id] ?? [];
      if (
        optionIds.length < group.minSelections ||
        optionIds.length > group.maxSelections
      ) {
        setError(`${group.label}: ${t("food.chooseOptions")}`);
        return false;
      }
      selectedAddons.push({ groupId: group.id, optionIds });
      addons.push(...group.options.filter((option) => optionIds.includes(option.id)));
    }
    setError(null);
    selectionHaptic();
    const key = `${item.id}:${JSON.stringify(selectedAddons)}`;
    setCart((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing) {
        return current.map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [
        ...current,
        {
          key,
          menuItemId: item.id,
          quantity: 1,
          selectedAddons,
          item,
          addons,
        },
      ];
    });
    return true;
  };
  const addItemPress = useLockedPress(() => {
    const pending = pendingFoodAddRef.current;
    if (!pending) return;
    if (addItem(pending.item) && pending.dismissDetail) {
      setDetailItem(null);
    }
  });
  const handleAddItemPress = (
    item: FoodMenuItem,
    dismissDetail = false,
  ) => {
    pendingFoodAddRef.current = { item, dismissDetail };
    void addItemPress.run();
  };

  const changeQuantity = (key: string, amount: number) => {
    setCart((current) =>
      current
        .map((line) =>
          line.key === key
            ? { ...line, quantity: line.quantity + amount }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  };

  const submitOrder = async (specialInstructions: string) => {
    if (
      !restaurant ||
      !deliveryPlace ||
      !deliveryPinKey ||
      confirmedDeliveryPinKey !== deliveryPinKey ||
      !cashPaymentConfirmed ||
      !orderLines.length ||
      placingRef.current
    ) return;
    selectionHaptic();
    placingRef.current = true;
    setPlacing(true);
    setError(null);
    try {
      let quote = activeCheckoutQuote;
      if (!quote || isFoodCheckoutQuoteExpired(quote)) {
        quote = await getFoodCheckoutQuote({
          restaurantId: restaurant.id,
          deliveryLocation: deliveryPlace.location,
          deliveryAddress: deliveryPlace.description,
          items: orderLines,
          language,
          vonixCoinsToRedeem: coinRedemptionAmd,
          signal: undefined,
        });
        setCheckoutQuote({ quote, requestKey: quoteInputKey });
        setCoinAvailability({
          basketKey: basketQuoteKey,
          maxAmd: quote.maxCoinRedemptionAmd,
        });
      }
      const created = await placeFoodOrder({
        restaurantId: restaurant.id,
        quoteId: quote.quoteId,
        deliveryLocation: deliveryPlace.location,
        deliveryAddress: deliveryPlace.description,
        language,
        items: orderLines,
        specialInstructions,
        vonixCoinsToRedeem: quote.coinRedemptionAmd,
        merchantName: restaurant.name,
      });
      setOrder(created);
      setCart([]);
      setCheckoutQuote(null);
      void deleteDraftBasket(restaurant.id).catch(() => undefined);
      void recordHabitOrder({
        vertical: restaurant.retailCategory ? "magasins" : "restaurants",
        merchantId: restaurant.id,
        merchantName: restaurant.name,
        merchantImageUrl: restaurant.photoUrl ?? null,
        storeCategory: restaurant.category,
        retailCategory: restaurant.retailCategory ?? null,
        deliveryMinutes: restaurant.deliveryMinutes,
        items: cart,
      }).catch(() => undefined);
      setStage("tracking");
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        // Sign-in sheet is already open; nothing was submitted.
      } else if (
        cause instanceof ApiError &&
        (cause.code === "DUPLICATE_REQUEST" ||
          cause.code === "IDEMPOTENCY_KEY_REUSED" ||
          cause.code === "QUOTE_EXPIRED" ||
          cause.code === "QUOTE_MISMATCH" ||
          cause.code === "QUOTE_CHANGED" ||
          cause.code === "QUOTE_INVALID" ||
          cause.code === "ITEM_UNAVAILABLE" ||
          cause.code === "STORE_UNAVAILABLE" ||
          cause.code === "BRANCH_UNAVAILABLE")
      ) {
        // The cached quote is consumed or stale — drop it so the next submit
        // fetches a fresh quote and idempotency key.
        setCheckoutQuote(null);
        setError(t("food.orderFailed"));
      } else if (cause instanceof ApiError && cause.status < 500) {
        console.warn("Food order placement rejected.", cause.code);
        setError(t("food.orderFailed"));
      } else {
        console.error("Food order placement failed.", cause);
        setError(t("food.orderFailed"));
      }
    } finally {
      placingRef.current = false;
      setPlacing(false);
    }
  };

  const stageAssistantItems = useCallback(async (result: AssistantCatalogResult) => {
    if (cart.length && restaurant?.id !== result.merchant.id) {
      throw new Error(
        "Your current basket is from another store. Finish or clear it before switching stores.",
      );
    }
    let selectedRestaurant = restaurants.find(
      (candidate) => candidate.id === result.merchant.id,
    );
    if (!selectedRestaurant) {
      const catalog = await getCuratedRestaurants(language, undefined, catalogLocation);
      selectedRestaurant = catalog.restaurants.find(
        (candidate) => candidate.id === result.merchant.id,
      );
      if (selectedRestaurant) {
        const matchedRestaurant = selectedRestaurant;
        setRestaurants((current) =>
          current.some(({ id }) => id === matchedRestaurant.id)
            ? current
            : [...current, matchedRestaurant],
        );
      }
    }
    if (!selectedRestaurant) {
      throw new Error("This store is no longer available in the current catalog.");
    }

    const menuResult = await getRestaurantMenu(selectedRestaurant.id, language);
    const customerMenu = customerFacingMenu(menuResult);
    const stagedLines: CartLine[] = result.items.map((requested) => {
      const item = customerMenu.items.find(({ id }) => id === requested.menuItemId);
      if (!item || item.priceAmd !== requested.unitPriceAmd) {
        throw new Error("A requested item changed in the live catalog. Search again.");
      }
      if (item.optionGroups.some((group) => group.minSelections > 0)) {
        throw new Error("Choose required item options from the store menu before checkout.");
      }
      return {
        key: `${item.id}:[]`,
        menuItemId: item.id,
        quantity: requested.quantity,
        selectedAddons: [],
        item,
        addons: [],
      };
    });
    const mergedCart = [...cart];
    for (const nextLine of stagedLines) {
      const existing = mergedCart.find(({ key }) => key === nextLine.key);
      if (existing) {
        if (existing.quantity + nextLine.quantity > 99) {
          throw new Error("A basket item cannot exceed 99 units.");
        }
        existing.quantity += nextLine.quantity;
      } else {
        mergedCart.push(nextLine);
      }
    }
    setRestaurant(selectedRestaurant);
    setMenu(customerMenu.items);
    setMenuUnavailable(customerMenu.unavailable);
    setCart(mergedCart);
    setConfigurations({});
    setCheckoutQuote(null);
    setFoodDataSource(menuResult.source);
    setMenuCategoryOverride(null);
    setConfirmedDeliveryPinKey(null);
    setCashPaymentConfirmed(false);
    setStage("cart");
  }, [cart, catalogLocation, language, restaurant?.id, restaurants, setStage]);

  useEffect(() => {
    if (
      typeof routeAssistantResult !== "string" ||
      !routeAssistantResult ||
      consumedAssistantResult.current === routeAssistantResult
    ) {
      return;
    }
    consumedAssistantResult.current = routeAssistantResult;
    const task = InteractionManager.runAfterInteractions(() => {
      try {
        if (routeAssistantResult.length > 24_000) {
          throw new Error("The assistant basket payload is too large.");
        }
        const value: unknown = JSON.parse(routeAssistantResult);
        const languageCode =
          typeof value === "object" &&
          value !== null &&
          "languageCode" in value
            ? value.languageCode
            : undefined;
        if (
          languageCode !== "en" &&
          languageCode !== "ru" &&
          languageCode !== "hy" &&
          languageCode !== "fr"
        ) {
          throw new Error("The assistant basket has an invalid language.");
        }
        const result = parseAssistantCatalogResult(value, languageCode);
        void stageAssistantItems(result)
          .then(() => setStage("checkout"))
          .catch((cause: unknown) => {
            console.error("Could not stage the assistant basket from Home.", cause);
            setError(t("food.orderFailed"));
          })
          .finally(() => router.setParams({ assistantResult: "" }));
      } catch (cause) {
        console.error("Could not validate the assistant basket from Home.", cause);
        setError(t("food.orderFailed"));
        router.setParams({ assistantResult: "" });
      }
    });
    return () => task.cancel();
  }, [routeAssistantResult, router, stageAssistantItems, t]);

  const deals = useMemo(() => {
    const fast = restaurants
      .filter((restaurant) => restaurant.deliveryMinutes > 0 && restaurant.deliveryMinutes <= 25)
      .sort((left, right) => left.deliveryMinutes - right.deliveryMinutes)
      .slice(0, 2);
    return fast.map((restaurant) => ({
      id: `fast-${restaurant.id}`,
      name: restaurant.name,
      detail: `Fast delivery · ${restaurant.deliveryMinutes} min or less`,
    }));
  }, [restaurants]);

  const title =
    stage === "tracking"
      ? t("food.orderTracking")
      : stage === "checkout"
        ? t("food.checkout")
        : stage === "cart"
          ? t("food.cartTitle")
        : stage === "menu"
          ? restaurant?.name ?? t("food.title")
          : hub === "restaurants"
            ? t("mealsHub.restaurants")
            : hub === "grocery"
              ? t("mealsHub.groceries")
              : hub === "shop"
                ? t("mealsHub.boutiques")
                : hub === "retail"
                  ? t("mealsHub.pharmacyBeauty")
                  : hub === "market"
                    ? t("retail.title")
                  : retailCategory
                    ? t(`retail.${retailCategory}`)
                    : t("food.title");

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      {stage !== "checkout" && (
        <ScreenHeader
          title={title}
          buttonMode="back"
          onClose={handleStageBack}
          right={
            <IconButton
              accessibilityLabel={t("tabs.orders")}
              icon="receipt-outline"
              tone="ghost"
              iconSize={22}
              iconColor={tokens.colors.text}
              onPress={() => {
                selectionHaptic();
                router.push("/(tabs)/activity");
              }}
            />
          }
        />
      )}
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 58 : 0}
        style={styles.keyboardContainer}
      >
      {stage === "restaurants" ? (
        <>
          <View style={styles.discoveryAddress}>
            <Ionicons
              name={liveOriginResolved || deliveryPlace?.description?.trim() ? "location" : "location-outline"}
              size={16}
              color={tokens.colors.blue}
            />
            <Text numberOfLines={1} style={styles.discoveryAddressText}>
              {deliveryPlace?.description?.trim() || liveOriginLabel}
            </Text>
          </View>
          <SearchBar
            accessibilityLabel="Cuisine, dish, or restaurant"
            value={searchQuery}
            onChangeText={updateSearchQuery}
            placeholder={retailCategories.length ? retailSearchPlaceholder(retailCategory, hub) : "Cuisine, dish, or restaurant"}
            onClear={() => updateSearchQuery("")}
            style={styles.listingSearchBar}
          />
          <AnnouncementBannerStrip announcements={headerBanners} />
          {deals.length > 0 ? (
            <ScrollView
              horizontal
              contentContainerStyle={styles.dealsRow}
              showsHorizontalScrollIndicator={false}
            >
              <Text style={styles.dealsTitle}>Deals for you</Text>
              {deals.map((deal) => (
                <View
                  key={deal.id}
                  style={[styles.dealChip, { backgroundColor: tokens.colors.surfaceMuted }]}
                >
                  <Ionicons name="pricetag-outline" size={14} color={tokens.colors.blue} />
                  <View style={styles.dealCopy}>
                    <Text numberOfLines={1} style={[styles.dealName, { color: tokens.colors.text }]}>
                      {deal.name}
                    </Text>
                    <Text numberOfLines={1} style={[styles.dealMeta, { color: tokens.colors.textMuted }]}>
                      {deal.detail}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          ) : null}

          <FlatList
            horizontal
            data={browseCategories.filter(
              (category) =>
                retailCategories.length === 0 &&
                category.category === (categoryFilter === "grocery" ? "grocery" : "restaurant"),
            )}
            keyExtractor={(category) => category.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.browseRow}
            ListHeaderComponent={
              <TapScale
                accessibilityLabel="All"
                haptic={false}
                onPress={() => {
                  setCuisineFilter(null);
                  setCategoryFilter("all");
                }}
                style={styles.browseItem}
              >
                <View style={styles.categoryIconBox}>
                  <Image
                    accessible={false}
                    source={
                      categoryFilter === "grocery"
                        ? require("@/assets/3d/categories/hub_groceries.png")
                        : require("@/assets/3d/categories/hub_restaurants.png")
                    }
                    resizeMode="contain"
                    style={styles.categoryArtwork}
                  />
                </View>
                <Text numberOfLines={1} style={[styles.browseLabel, !cuisineFilter && styles.browseLabelActive]}>All</Text>
                {!cuisineFilter ? <View style={styles.browseUnderline} /> : null}
              </TapScale>
            }
            renderItem={({ item: category }) => {
              const active = cuisineFilter === category.id;
              return (
                <TapScale
                  accessibilityLabel={category.id}
                  accessibilityState={{ selected: active }}
                  haptic={false}
                  onPress={() => {
                    setCuisineFilter((current) => current === category.id ? null : category.id);
                    setCategoryFilter(category.category);
                  }}
                  style={styles.browseItem}
                >
                  <View style={styles.categoryIconBox}>
                    <Image accessible={false} source={browseCategoryArt[category.id]} resizeMode="contain" style={styles.categoryArtwork} />
                  </View>
                  <Text numberOfLines={1} style={[styles.browseLabel, active && styles.browseLabelActive]}>{t(`food.category.${category.id}`)}</Text>
                  {active ? <View style={styles.browseUnderline} /> : null}
                </TapScale>
              );
            }}
          />
        </>
      ) : null}

      {error || (stage === "checkout" && cartRequiresPrescription) ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={tokens.colors.danger} />
          <Text style={styles.errorText}>
            {stage === "checkout" && cartRequiresPrescription
              ? t("food.prescriptionRequired")
              : error}
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => setError(null)}>
            <Ionicons name="close" size={18} color={tokens.colors.text} />
          </TouchableOpacity>
        </View>
      ) : null}

      {foodDataSource === "offline_cache" ? (
        <Text accessibilityRole="alert" style={styles.offlineNotice}>
          {t("food.offlineCatalog")}
        </Text>
      ) : null}

      {loading ||
      (connectionState !== "online" &&
        ((stage === "restaurants" && restaurants.length === 0) ||
          (stage === "menu" && menu.length === 0))) ? (
        <View style={styles.centerState}>
          <ServiceLoadingState
            offline={connectionState === "offline"}
            onRetry={() => void retry()}
          />
        </View>
      ) : stage === "restaurants" ? (
        <>
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.restaurantGrid}
          keyboardShouldPersistTaps="handled"
        >
          {normalizedSearch.length >= 2 ? (
            <View style={{ gap: 10, width: "100%" }}>
              {unifiedSearching && !unifiedSearch ? (
                <ActivityIndicator color={tokens.colors.blue} />
              ) : null}
              {(unifiedSearch?.merchants ?? []).map((merchant) => (
                <TouchableOpacity
                  key={`m-${merchant.id}`}
                  accessibilityRole="button"
                  onPress={() => openSearchMerchant(merchant)}
                  style={[styles.restaurantCard, { flexDirection: "row", alignItems: "center", gap: 12 }]}
                >
                  <Ionicons name="storefront-outline" size={22} color={tokens.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: tokens.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {merchant.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: tokens.colors.muted, fontSize: 12 }}>
                      {[
                        merchant.category.toLowerCase(),
                        merchant.open ? null : "closed",
                        merchant.distanceKm !== null ? `${merchant.distanceKm.toFixed(1)} km` : null,
                        merchant.etaMinutes !== null ? `~${merchant.etaMinutes} min` : null,
                      ].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: merchant.open ? tokens.colors.successSoft : tokens.colors.soft }}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: merchant.open ? tokens.colors.success : tokens.colors.muted }}>
                      {merchant.open ? "Open" : "Closed"}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
              {(unifiedSearch?.sections ?? []).map((section) => (
                <TouchableOpacity
                  key={`s-${section.id}`}
                  accessibilityRole="button"
                  onPress={() => openSearchMerchant({ id: section.merchantId })}
                  style={[styles.restaurantCard, { flexDirection: "row", alignItems: "center", gap: 12 }]}
                >
                  <Ionicons name="grid-outline" size={20} color={tokens.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: tokens.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {section.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: tokens.colors.muted, fontSize: 12 }}>
                      {section.merchantName} · {section.category.toLowerCase()}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={tokens.colors.muted} />
                </TouchableOpacity>
              ))}
              {(unifiedSearch?.items ?? []).map((item) => (
                <View
                  key={`i-${item.id}`}
                  style={[styles.restaurantCard, { flexDirection: "row", alignItems: "center", gap: 12 }]}
                >
                  <Ionicons name="fast-food-outline" size={20} color={tokens.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: tokens.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {item.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: tokens.colors.muted, fontSize: 12 }}>
                      {item.merchantName}{item.sectionName ? ` · ${item.sectionName}` : ""}
                    </Text>
                    <Text style={{ color: tokens.colors.text, fontWeight: "700", fontSize: 14, marginTop: 2 }}>
                      {formatAmd(item.priceAmd)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void addSearchResult(item)}
                    style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: addedSearchItem === item.id ? tokens.colors.success : tokens.colors.blue }}
                  >
                    <Ionicons name={addedSearchItem === item.id ? "checkmark" : "add"} size={18} color={tokens.colors.onPrimary} />
                  </TouchableOpacity>
                </View>
              ))}
              {unifiedSearch && !unifiedSearch.merchants.length && !unifiedSearch.items.length && !unifiedSearch.sections.length ? (
                <Text style={styles.muted}>{t("food.noResults")}</Text>
              ) : null}
            </View>
          ) : null}
          {normalizedSearch.length < 2 && visibleRestaurants.map((item) => (
              <RestaurantListingCard
                key={item.id}
                restaurant={item}
                retail={Boolean(retailCategories.length)}
                styles={styles}
                t={t}
                onPress={() => openRestaurant(item)}
              />
          ))}
          {normalizedSearch.length < 2 && !visibleRestaurants.length && !error ? (
            <Text style={styles.muted}>
              {retailCategories.length ? t("retail.noPartners") : t("food.catalogEmpty")}
            </Text>
          ) : null}
        </ScrollView>
        </>
      ) : stage === "menu" ? (
        <>
          <View style={styles.storeHero}>
            {restaurant?.photoUrl ? (
              <FoodPhoto uri={restaurant.photoUrl} style={styles.storeHeroImage} />
            ) : (
              <View style={styles.storeHeroFallback}>
                <Ionicons name="storefront-outline" size={34} color={tokens.colors.blue} />
              </View>
            )}
            <View style={styles.storeHeroBody}>
              <Text numberOfLines={2} style={styles.storeHeroTitle}>
                {restaurant?.name ?? title}
              </Text>
              <Text numberOfLines={1} style={styles.storeHeroMeta}>
                {[
                  formatRatingDisplay(restaurant?.rating, restaurant?.ratingCount),
                  restaurant?.deliveryMinutes
                    ? `${restaurant.deliveryMinutes} min`
                    : null,
                  restaurant?.town ?? null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          </View>
          {menuCategories.length > 1 ? (
            <View style={styles.storePillsWrap}>
              <ScrollView
                horizontal
                contentContainerStyle={styles.storePillsContent}
                showsHorizontalScrollIndicator={false}
              >
                {menuCategories.map((category) => {
                  const active = activeMenuCategory === category;
                  return (
                    <TapScale
                      key={category}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        selectionHaptic();
                        selectMenuCategory(category);
                      }}
                      style={[styles.storePill, active && styles.storePillActive]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[styles.storePillText, active && styles.storePillTextActive]}
                      >
                        {category}
                      </Text>
                    </TapScale>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
          <ScrollView
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
            contentContainerStyle={[styles.menuList, catalogGrid && styles.menuGridList]}
            keyboardShouldPersistTaps="handled"
          >
            {menuUnavailable ? (
              <ErrorState
                title={t("food.menuUnavailable")}
                description={t("food.loadStoreFailed")}
                retryLabel={t("connectivity.retry")}
                onRetry={() => {
                  if (restaurant) void openRestaurant(restaurant);
                }}
              />
            ) : visibleMenu.length === 0 ? (
              <EmptyState
                icon="search-outline"
                title={
                  searchQuery.trim()
                    ? t("food.noMatchingItems")
                    : t("food.menuEmpty")
                }
                description={
                  searchQuery.trim()
                    ? t("food.noMatchingHint")
                    : t("food.menuEmpty")
                }
                action={
                  searchQuery.trim() ? (
                    <SecondaryButton
                      label={t("common.clearSearch")}
                      onPress={() => setSearchQuery("")}
                    />
                  ) : undefined
                }
              />
            ) : visibleMenu.map((item) => {
              const matchingLines = cart.filter((line) => line.item.id === item.id);
              const totalQty = matchingLines.reduce((sum, line) => sum + line.quantity, 0);
              const lineKey = matchingLines[0]?.key;
              const stepper = totalQty > 0 && lineKey ? (
                <View style={[styles.stepper, catalogGrid && styles.stepperCompact]}>
                  <TapScale
                    accessibilityRole="button"
                    accessibilityLabel="Remove one"
                    onPress={() => changeQuantity(lineKey, -1)}
                    style={styles.stepperButton}
                    hitSlop={8}
                  >
                    <Ionicons name="remove" size={16} color={tokens.colors.blue} />
                  </TapScale>
                  <Text style={styles.stepperValue}>{totalQty}</Text>
                  <TapScale
                    accessibilityRole="button"
                    accessibilityLabel={t("food.addToCart")}
                    onPress={() => changeQuantity(lineKey, 1)}
                    style={styles.stepperButton}
                    hitSlop={8}
                  >
                    <Ionicons name="add" size={16} color={tokens.colors.blue} />
                  </TapScale>
                </View>
              ) : (
                <TapScale
                  accessibilityRole="button"
                  accessibilityLabel={t("food.addToCart")}
                  onPress={() => handleAddItemPress(item)}
                  style={[styles.addCompact, !catalogGrid && styles.addCompactWide]}
                >
                  <Ionicons name="add" size={18} color={tokens.colors.onPrimary} />
                </TapScale>
              );

              if (catalogGrid) {
                return (
                  <View key={item.id} style={[styles.menuCard, styles.menuGridCard]}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      activeOpacity={0.92}
                      onPress={() => setDetailItem(item)}
                      style={styles.gridTopRow}
                    >
                      <FoodPhoto
                        uri={item.photoUrl}
                        asset={item.photoAsset}
                        style={styles.gridImage}
                        fallbackIcon={itemIcon(item)}
                        iconSize={26}
                      />
                      <View style={styles.gridBody}>
                        <Text numberOfLines={2} style={styles.menuName}>{item.name}</Text>
                        {item.unitLabel ? (
                          <Text numberOfLines={1} style={styles.unitLabel}>{item.unitLabel}</Text>
                        ) : null}
                        <View style={styles.gridPriceRow}>
                          <Text numberOfLines={1} style={styles.gridPrice}>{formatAmd(item.priceAmd)}</Text>
                          {stepper}
                        </View>
                      </View>
                    </TouchableOpacity>
                    {item.optionGroups.map((group) => (
                      <View key={group.id} style={styles.optionGroup}>
                        <Text style={styles.optionTitle}>{group.label}</Text>
                        <View style={styles.optionList}>
                          {group.options.map((option) => {
                            const selected = (configurations[item.id]?.[group.id] ?? []).includes(option.id);
                            return (
                              <TouchableOpacity
                                key={option.id}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected }}
                                onPress={() => toggleOption(item, group.id, option.id, group.maxSelections)}
                                style={[styles.option, selected && styles.optionSelected]}
                              >
                                <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                                  {option.label}{option.priceAmd ? ` +${formatAmd(option.priceAmd)}` : ""}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ))}
                  </View>
                );
              }

              return (
                <View key={item.id} style={styles.menuCard}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={0.92}
                    onPress={() => setDetailItem(item)}
                    style={styles.menuTopRow}
                  >
                      <FoodPhoto
                        uri={item.photoUrl}
                        asset={item.photoAsset}
                        style={styles.menuImage}
                        fallbackIcon={itemIcon(item)}
                        iconSize={25}
                      />
                    <View style={styles.menuInfo}>
                      <View style={styles.menuHeading}>
                        <View style={styles.flex}>
                          <Text numberOfLines={2} style={styles.menuName}>{item.name}</Text>
                          {item.unitLabel ? (
                            <Text numberOfLines={1} style={styles.unitLabel}>{item.unitLabel}</Text>
                          ) : null}
                          {(() => {
                            const desc = customerFacingDescription(item.description);
                            return desc ? (
                              <Text numberOfLines={2} style={styles.menuDescription}>{desc}</Text>
                            ) : null;
                          })()}
                        </View>
                        <Text style={styles.price}>{formatAmd(item.priceAmd)}</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                  {item.optionGroups.map((group) => (
                    <View key={group.id} style={styles.optionGroup}>
                      <Text style={styles.optionTitle}>{group.label}</Text>
                      <View style={styles.optionList}>
                        {group.options.map((option) => {
                          const selected = (configurations[item.id]?.[group.id] ?? []).includes(option.id);
                          return (
                            <TouchableOpacity
                              key={option.id}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected }}
                              onPress={() => toggleOption(item, group.id, option.id, group.maxSelections)}
                              style={[styles.option, selected && styles.optionSelected]}
                            >
                              <Text style={[styles.optionText, selected && styles.optionTextSelected]}>
                                {option.label}{option.priceAmd ? ` +${formatAmd(option.priceAmd)}` : ""}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                  <View style={styles.menuActions}>{stepper}</View>
                </View>
              );
            })}
            {visibleMenu.length === 0 && menu.length > 0 ? (
              <View style={styles.menuEmptyFilter}>
                <Text style={styles.muted}>Nothing in this section yet.</Text>
                <TapScale
                  accessibilityRole="button"
                  onPress={() => selectMenuCategory("All")}
                  style={styles.addCompact}
                >
                  <Text style={styles.resetFilterText}>Show all</Text>
                </TapScale>
              </View>
            ) : null}
            {!menu.length ? <Text style={styles.muted}>{t("food.menuEmpty")}</Text> : null}
          </ScrollView>
          {cartCount > 0 ? (
            <Animated.View style={{ transform: [{ scale: cartBump }] }}>
              <TapScale
                accessibilityRole="button"
                onPress={() => setStage("cart")}
                style={styles.cartBar}
              >
                <Text style={styles.cartBarText}>{t("food.viewCart")} · {cartCount}</Text>
                <Text style={styles.cartBarText}>{formatAmd(subtotal)}</Text>
              </TapScale>
            </Animated.View>
          ) : null}
        </>
      ) : stage === "cart" ? (
        <FoodCartScreen
          lines={cart}
          menu={menu}
          onChangeQuantity={changeQuantity}
          onAddRecommendation={addItem}
          onContinue={() => setStage("checkout")}
        />
      ) : stage === "checkout" ? (
        <FoodCheckoutScreen
          restaurantName={restaurant?.name ?? ""}
          lines={cart}
          deliveryPlace={deliveryPlace ?? null}
          darkMode={darkMode}
          quote={activeCheckoutQuote}
          maxCoinRedemptionAmd={maxCoinRedemptionAmd}
          onToggleVonixCoins={() => {
            setCoinRedemptionAmd((current) =>
              current > 0 ? 0 : maxCoinRedemptionAmd,
            );
          }}
          vonixCoinsEnabled={coinRedemptionAmd > 0}
          quoteLoading={quoteLoading && !cartRequiresPrescription}
          onChooseAddress={() =>
            router.push({
              pathname: "/location-picker",
              params: { target: "destination" },
            })
          }
          deliveryPinConfirmed={
            !!deliveryPinKey && confirmedDeliveryPinKey === deliveryPinKey
          }
          paymentConfirmed={cashPaymentConfirmed}
          onConfirmDeliveryPin={() => {
            if (!deliveryPinKey) return;
            setConfirmedDeliveryPinKey((current) =>
              current === deliveryPinKey ? null : deliveryPinKey,
            );
          }}
          onConfirmCashPayment={() =>
            setCashPaymentConfirmed((confirmed) => !confirmed)
          }
          onRefreshQuote={() => setQuoteRevision((revision) => revision + 1)}
          onPlaceOrder={(specialInstructions) => void submitOrder(specialInstructions)}
          placing={placing}
        />
      ) : order ? (
        order.status === "delivered" ? (
          <OrderRatingScreen
            orderId={order.id}
            storeName={order.restaurantName}
            onSubmitted={() => {
              setError(null);
              setOrder(null);
              setStage("restaurants");
            }}
          />
        ) : <ScrollView
          contentContainerStyle={styles.tracking}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.trackingStatusCard}>
            <View style={styles.trackingIcon}>
              <Ionicons name="bicycle" size={32} color={tokens.colors.blue} />
            </View>
            <Text style={styles.trackingTitle}>
              {order.trackingStage !== undefined && order.trackingStage >= 2 &&
              order.status === "confirmed"
                ? t(
                    foodOrderTimelineTranslationKey(2, order.storeCategory) ??
                      "food.timeline.toStore",
                  )
                : t(foodOrderStatusTranslationKey(order.status, order.storeCategory))}
            </Text>
            <Text style={styles.muted}>{order.restaurantName}</Text>
          </View>
          <View style={styles.trackingDetailsCard}>
            <View style={styles.trackingDetailRow}>
              <View style={styles.trackingDetailIcon}>
                <Ionicons name="location-outline" size={18} color={tokens.colors.blue} />
              </View>
              <View style={styles.trackingDetailCopy}>
                <Text style={styles.trackingDetailLabel}>{t("food.deliveryAddress")}</Text>
                <Text style={styles.addressText}>{order.deliveryAddress}</Text>
              </View>
            </View>
            <View style={styles.trackingDivider} />
            <View style={styles.trackingDetailRow}>
              <View style={styles.trackingDetailIcon}>
                <Ionicons name="receipt-outline" size={18} color={tokens.colors.blue} />
              </View>
              <View style={styles.trackingDetailCopy}>
                <Text style={styles.trackingDetailLabel}>{t("food.orderId")}</Text>
                <Text style={styles.addressText}>
                  #{order.orderNumber ?? order.id.replace(/[^0-9]/g, "").slice(-8)}
                </Text>
              </View>
              <Text style={styles.total}>{formatAmd(order.totalAmd)}</Text>
            </View>
          </View>
          {order.courierPhone ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                void Linking.openURL(`tel:${order.courierPhone}`).catch((cause: unknown) => {
                  console.error("Could not call the delivery courier.", cause);
                  setError(t("food.courierContactFailed"));
                });
              }}
              style={styles.callCourier}
            >
              <Ionicons name="call-outline" size={18} color={tokens.colors.onPrimary} />
              <Text style={styles.callCourierText}>{t("food.callCourier")}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity accessibilityRole="button" onPress={() => { setOrder(null); setStage("restaurants"); }} style={styles.placeOrder}>
            <Text style={styles.placeOrderText}>{t("food.backToFood")}</Text>
          </TouchableOpacity>
        </ScrollView>
      ) : null}
      <Modal
        visible={detailItem !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setDetailItem(null)}
      >
        {detailItem ? (
          <View style={styles.detailBackdrop}>
            <TouchableOpacity
              accessibilityLabel={t("nav.close")}
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={() => setDetailItem(null)}
            />
            <View style={styles.detailSheet}>
              <View style={styles.detailHandle} />
              <ScrollView showsVerticalScrollIndicator={false}>
                {detailItem.photoUrl || detailItem.photoAsset ? (
                  <FoodPhoto
                    uri={detailItem.photoUrl}
                    asset={detailItem.photoAsset}
                    style={styles.detailImage}
                  />
                ) : null}
                <View style={styles.detailBody}>
                  <View style={styles.detailHeading}>
                    <View style={styles.flex}>
                      <Text style={styles.detailName}>{detailItem.name}</Text>
                      {customerFacingDescription(detailItem.description) ? (
                        <Text style={styles.detailDescription}>
                          {customerFacingDescription(detailItem.description)}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={styles.price}>
                      {formatAmd(detailItem.priceAmd)}
                    </Text>
                  </View>
                  {detailItem.optionGroups.map((group) => (
                    <View key={group.id} style={styles.optionGroup}>
                      <Text style={styles.optionTitle}>{group.label}</Text>
                      <View style={styles.optionList}>
                        {group.options.map((option) => {
                          const selected = (
                            configurations[detailItem.id]?.[group.id] ?? []
                          ).includes(option.id);
                          return (
                            <TouchableOpacity
                              key={option.id}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected }}
                              onPress={() =>
                                toggleOption(
                                  detailItem,
                                  group.id,
                                  option.id,
                                  group.maxSelections,
                                )
                              }
                              style={[
                                styles.option,
                                selected && styles.optionSelected,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.optionText,
                                  selected && styles.optionTextSelected,
                                ]}
                              >
                                {option.label}
                                {option.priceAmd
                                  ? ` +${formatAmd(option.priceAmd)}`
                                  : ""}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  ))}
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => handleAddItemPress(detailItem, true)}
                    style={styles.addButton}
                  >
                    <Text style={styles.addText}>{t("food.addToCart")}</Text>
                    <Ionicons name="add" size={18} color={tokens.colors.onPrimary} />
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        ) : null}
      </Modal>
      </KeyboardAvoidingView>
      <AIAssistantSheet
        key={assistantSessionKey}
        visible={assistantVisible}
        initialLanguage={language}
        location={deliveryLocation}
        onClose={() => setAssistantVisible(false)}
        onStageItems={stageAssistantItems}
        onProceedToCheckout={() => {
          setAssistantVisible(false);
          setStage("checkout");
        }}
      />
      {/* Orders moved to header */}
    </SafeAreaView>
  );
}

function RestaurantListingCard({
  restaurant,
  retail,
  styles,
  t,
  onPress,
}: {
  restaurant: FoodRestaurant;
  retail: boolean;
  styles: ReturnType<typeof createStyles>;
  t: (key: string) => string;
  onPress: () => void;
}) {
  const tokens = useTokens();
  const [imageLoading, setImageLoading] = useState(Boolean(restaurant.photoUrl));
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const distance = restaurant.distanceMeters === undefined
    ? null
    : restaurant.distanceMeters < 1000
      ? `${Math.round(restaurant.distanceMeters)} m`
      : `${(restaurant.distanceMeters / 1000).toFixed(1)} km`;
  const details = [
    retail ? restaurant.retailCategory : restaurant.category === "grocery" ? t("food.groceries") : t("food.restaurants"),
    distance,
  ].filter(Boolean).join(" · ");

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${restaurant.name}${details ? `, ${details}` : ""}`}
      activeOpacity={0.92}
      onPress={onPress}
      style={styles.restaurantCard}
    >
      <View style={styles.restaurantHero}>
        {imageLoading && restaurant.photoUrl ? <View style={styles.restaurantSkeleton} /> : null}
        {restaurant.photoUrl && !imageUnavailable ? (
          <Image
            accessible={false}
            source={{ uri: restaurant.photoUrl }}
            resizeMode="cover"
            onLoadEnd={() => setImageLoading(false)}
            onError={() => { setImageLoading(false); setImageUnavailable(true); }}
            style={styles.restaurantImage}
          />
        ) : restaurant.photoAsset && !imageUnavailable ? (
          <Image accessible={false} source={restaurant.photoAsset} resizeMode="cover" onError={() => setImageUnavailable(true)} style={styles.restaurantImage} />
        ) : (
          <View style={styles.restaurantPlaceholder}><Text style={styles.restaurantInitial}>{restaurant.name.trim().charAt(0).toLocaleUpperCase()}</Text></View>
        )}
        {restaurant.deliveryMinutes > 0 ? (
          <View style={styles.deliveryTimePill}>
            <Text style={styles.deliveryTimeText}>
              〜{restaurant.deliveryMinutes} min
            </Text>
          </View>
        ) : null}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={favorite ? "Remove favorite" : "Add favorite"} onPress={() => setFavorite((value) => !value)} style={styles.favoriteButton}>
          <Ionicons name={favorite ? "heart" : "heart-outline"} size={18} color={favorite ? tokens.colors.danger : tokens.colors.text} />
        </TouchableOpacity>
      </View>
      <View style={styles.restaurantInfo}>
        <Text numberOfLines={1} style={styles.restaurantName}>{restaurant.name}</Text>
        {(() => {
          const ratingLabel = formatRatingDisplay(
            restaurant.rating,
            restaurant.ratingCount,
          );
          return (
            <View style={styles.restaurantMetaRow}>
              {ratingLabel ? (
                <>
                  <Ionicons name="star" size={12} color={tokens.colors.textMuted} />
                  <Text style={styles.restaurantDetails}>{ratingLabel}</Text>
                </>
              ) : null}
              {details ? (
                <Text numberOfLines={1} style={styles.restaurantDetails}>
                  {ratingLabel ? `· ${details}` : details}
                </Text>
              ) : null}
            </View>
          );
        })()}
        {restaurant.retailCategory || restaurant.town?.trim() ? (
          <Text numberOfLines={1} style={styles.restaurantDistrict}>
            {[restaurant.retailCategory, restaurant.town?.trim()].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

function FoodPhoto({
  uri,
  asset,
  style,
  fallbackIcon = "restaurant-outline",
  iconSize = 30,
}: {
  uri?: string;
  asset?: number;
  style: ViewStyle;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  iconSize?: number;
}) {
  const tokens = useTokens();
  const iconColor = tokens.darkMode ? tokens.colors.primaryLight : tokens.colors.primary;
  const [unavailable, setUnavailable] = useState(false);
  const hasImage = Boolean(asset) || Boolean(uri?.trim());
  return (
    <View
      style={[
        style,
        { alignItems: "center", justifyContent: "center", overflow: "hidden" },
      ]}
    >
      {unavailable || !hasImage ? (
        <Ionicons name={fallbackIcon} size={iconSize} color={iconColor} />
      ) : (
        <Image
          accessible={false}
          onError={() => setUnavailable(true)}
          resizeMode={asset ? "contain" : "cover"}
          source={asset ?? { uri: uri?.trim() }}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  foodPhotoFrame: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  keyboardContainer: { flex: 1 },
  filterRow: {
    flexDirection: "row",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.sm,
  },
  regionFilterRow: {
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
  },
  filter: {
    flex: 1,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surface,
  },
  regionFilter: { minHeight: tokens.sizes.touchTarget },
  filterActive: { backgroundColor: tokens.colors.blueSoft },
  filterText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  filterTextActive: { color: tokens.colors.text },
  browseSection: { gap: tokens.spacing.xs, marginTop: tokens.spacing.sm },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    marginHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    minHeight: 48,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  listingSearchBar: { marginHorizontal: tokens.spacing.md, marginTop: tokens.spacing.xs },
  dealsRow: {
    gap: tokens.spacing.xs,
    alignItems: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.sm,
    paddingRight: tokens.spacing.md,
  },
  dealsTitle: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
    marginRight: tokens.spacing.xxs,
  },
  dealChip: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
  },
  dealCopy: { maxWidth: 160, gap: 1 },
  dealName: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  dealMeta: { fontSize: 11, fontWeight: "400" },
  searchInput: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    paddingVertical: tokens.spacing.sm,
  },
  discoveryAddress: {
    minHeight: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    marginHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.xs,
  },
  discoveryAddressText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  assistantButton: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blueSoft,
  },
  assistantButtonText: {
    flex: 1,
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  browseTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
    letterSpacing: -0.15,
  },
  browseRow: {
    gap: tokens.spacing.xs,
    paddingVertical: tokens.spacing.xxs,
    paddingRight: tokens.spacing.xs,
  },
  browseItem: {
    width: 68,
    minHeight: 92,
    alignItems: "center",
    gap: tokens.spacing.xxs,
    paddingVertical: tokens.spacing.xxs,
  },
  categoryIconBox: { width: 60, height: 60, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.transparent },
  categoryArtwork: { width: 52, height: 52 },
  browseUnderline: { width: 30, height: 2, borderRadius: 1, backgroundColor: tokens.colors.blue },
  browseLabelActive: { color: tokens.colors.blue },
  browseLabel: {
    maxWidth: 68,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
    textAlign: "center",
  },
  foodBanner: {
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: tokens.spacing.md,
    paddingLeft: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  bannerEyebrow: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  bannerTitle: {
    marginTop: tokens.spacing.xxs,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  foodArtworks: { flexDirection: "row", alignItems: "center", paddingRight: 5 },
  foodArtwork: { width: 64, height: 74 },
  foodArtworkOverlap: { marginLeft: -18 },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    marginHorizontal: tokens.spacing.md,
    marginVertical: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.dangerSoft,
  },
  errorText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  offlineNotice: {
    marginHorizontal: tokens.spacing.md,
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.md,
  },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  restaurantGrid: {
    paddingHorizontal: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.md,
  },
  restaurantCard: { overflow: "hidden", borderRadius: tokens.radii.card, borderCurve: "continuous", backgroundColor: tokens.colors.surface },
  restaurantHero: { height: 180, position: "relative", borderRadius: tokens.radii.photo, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  restaurantImage: { width: "100%", height: "100%" },
  restaurantSkeleton: { ...StyleSheet.absoluteFill, backgroundColor: tokens.colors.surfaceMuted },
  restaurantPlaceholder: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  restaurantInitial: { color: tokens.colors.textMuted, fontSize: 40, fontWeight: "600" },
  deliveryTimePill: { position: "absolute", top: tokens.spacing.sm, left: tokens.spacing.sm, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.surface },
  deliveryTimeText: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  favoriteButton: { position: "absolute", top: tokens.spacing.sm, right: tokens.spacing.sm, width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surface },
  restaurantMetaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  restaurantDetails: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "400", flexShrink: 1 },
  restaurantDistrict: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  restaurantHeroBadges: {
    position: "absolute",
    top: tokens.spacing.sm,
    left: tokens.spacing.sm,
    right: tokens.spacing.sm,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: "rgba(255,255,255,0.96)",
  },
  heroBadgeEta: { backgroundColor: tokens.colors.blue },
  heroBadgeText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  heroBadgeEtaText: { color: tokens.colors.onPrimary },
  promoBadge: {
    position: "absolute",
    top: tokens.spacing.sm,
    right: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blue,
  },
  promoBadgeText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  restaurantInfo: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    gap: tokens.spacing.xs,
  },
  restaurantTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  restaurantName: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  storeTypeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  storeTypeText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  restaurantMeta: {
    flexDirection: "row",
    gap: tokens.spacing.sm,
    marginTop: tokens.spacing.xs,
  },
  menuList: {
    paddingHorizontal: tokens.spacing.md,
    paddingBottom: 100,
    gap: tokens.spacing.sm,
  },
  menuCategoryRow: {
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.md,
  },
  menuCategoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    ...tokens.shadows.floating,
    shadowOpacity: 0.06,
  },
  menuCategoryChipActive: { backgroundColor: tokens.colors.blue },
  menuCategoryArtwork: { width: 22, height: 22 },
  menuCategoryArtworkPlaceholder: { width: 22, height: 22, alignItems: "center", justifyContent: "center" },
  menuCategoryText: {
    textAlign: "center",
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  menuCategoryTextActive: { color: tokens.colors.onPrimary },
  menuGridList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.sm,
    alignItems: "stretch",
  },
  menuGridCard: {
    width: "48%",
    flexGrow: 1,
    flexBasis: 0,
    maxWidth: "49%",
    gap: tokens.spacing.sm,
    padding: 0,
    overflow: "hidden",
  },
  gridTopRow: { flexDirection: "column", alignItems: "stretch", gap: tokens.spacing.sm },
  gridImage: {
    width: "100%",
    aspectRatio: 1.15,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.soft,
    marginTop: tokens.spacing.sm,
  },
  gridImageFallback: {
    width: "100%",
    aspectRatio: 1.15,
    borderRadius: tokens.radii.card,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.blueSoft,
    marginTop: tokens.spacing.sm,
  },
  gridBody: { gap: 2 },
  gridPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.xs,
    marginTop: 2,
  },
  gridPrice: {
    flexShrink: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  unitLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  menuEmptyFilter: {
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingVertical: tokens.spacing.lg,
  },
  resetFilterText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  menuCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  storeHero: {
    marginHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  storeHeroImage: {
    width: "100%",
    height: 132,
    backgroundColor: tokens.colors.soft,
  },
  storeHeroFallback: {
    width: "100%",
    height: 132,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.blueSoft,
  },
  storeHeroBody: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    gap: 2,
  },
  storeHeroTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    fontWeight: "700",
  },
  storeHeroMeta: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  storePillsWrap: {
    marginTop: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    backgroundColor: tokens.colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
  },
  storePillsContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
  },
  storePill: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs + 2,
    borderRadius: tokens.radii.pill ?? 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  storePillActive: {
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  storePillText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  storePillTextActive: {
    color: tokens.colors.blue,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.xs,
    paddingVertical: 2,
    borderRadius: tokens.radii.pill ?? 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.surface,
  },
  stepperCompact: {
    flexShrink: 0,
    gap: 2,
    paddingHorizontal: 2,
  },
  stepperButton: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  stepperValue: {
    minWidth: 16,
    textAlign: "center",
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  addCompact: {
    minWidth: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    backgroundColor: tokens.colors.blue,
  },
  addCompactWide: {
    minWidth: 64,
    height: 40,
    borderRadius: tokens.radii.button,
  },
  menuActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: tokens.spacing.sm,
  },
  menuTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: tokens.spacing.md,
  },
  menuImage: {
    width: 88,
    height: 88,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.soft,
  },
  menuImageFallback: {
    width: 88,
    height: 88,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  menuInfo: { flex: 1, gap: tokens.spacing.sm },
  menuHeading: {
    flexDirection: "row",
    gap: tokens.spacing.sm,
    alignItems: "center",
  },
  flex: { flex: 1, gap: tokens.spacing.xs },
  menuName: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
    flex: 1,
  },
  menuDescription: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  detailBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  detailSheet: {
    maxHeight: "82%",
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderCurve: "continuous",
    backgroundColor: tokens.colors.surface,
    overflow: "hidden",
    ...tokens.shadows.floating,
  },
  detailHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 3,
    backgroundColor: tokens.colors.border,
    marginTop: 10,
    marginBottom: 4,
  },
  detailImage: { width: "100%", height: 190, backgroundColor: tokens.colors.soft },
  detailBody: {
    padding: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.md,
  },
  detailHeading: {
    flexDirection: "row",
    gap: tokens.spacing.md,
    alignItems: "flex-start",
  },
  detailName: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  detailDescription: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
    marginTop: tokens.spacing.xs,
  },
  price: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  optionGroup: {
    gap: tokens.spacing.xs,
    paddingTop: tokens.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  optionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  optionList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.xs,
  },
  option: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.background,
  },
  optionSelected: { backgroundColor: tokens.colors.blueSoft },
  optionText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  optionTextSelected: { color: tokens.colors.text, fontWeight: "600" },
  addButton: {
    position: "relative",
    overflow: "hidden",
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blue,
  },
  addText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  cartBar: {
    position: "absolute",
    overflow: "hidden",
    bottom: tokens.spacing.md,
    left: tokens.spacing.md,
    right: tokens.spacing.md,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blue,
  },
  cartBarText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  checkout: {
    padding: tokens.spacing.md,
    paddingBottom: tokens.spacing.xxl,
    gap: tokens.spacing.md,
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  cartLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  quantity: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  addressCard: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  addressText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: tokens.spacing.xs,
  },
  total: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  placeOrder: {
    position: "relative",
    overflow: "hidden",
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blue,
  },
  placeOrderText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.45 },
  tracking: { flexGrow: 1, justifyContent: "center", padding: 20, paddingBottom: 36, gap: 12 },
  trackingStatusCard: { alignItems: "center", gap: 8, padding: 22, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surface, ...tokens.shadows.floating },
  trackingIcon: { width: 64, height: 64, alignItems: "center", justifyContent: "center", borderRadius: 20, backgroundColor: tokens.colors.blueSoft },
  trackingTitle: { color: tokens.colors.text, fontSize: tokens.typography.screenTitle.fontSize, lineHeight: tokens.typography.screenTitle.lineHeight, fontWeight: "700", textAlign: "center" },
  trackingDetailsCard: { gap: 12, padding: 16, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  trackingDetailRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  trackingDetailIcon: { width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: tokens.colors.blueSoft },
  trackingDetailCopy: { flex: 1, gap: 3 },
  trackingDetailLabel: { color: tokens.colors.muted, fontSize: 10, fontWeight: "600" },
  trackingDivider: { height: StyleSheet.hairlineWidth, backgroundColor: tokens.colors.border },
  callCourier: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, paddingHorizontal: 20, borderRadius: 16, backgroundColor: tokens.colors.blue },
  callCourierText: { color: tokens.colors.onPrimary, fontSize: 14, fontWeight: "700" },
  quoteCard: { gap: 10, padding: 13, borderRadius: 15, backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border },
  quoteLoading: { minHeight: 55, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
