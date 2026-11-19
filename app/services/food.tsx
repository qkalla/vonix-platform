import { Ionicons } from "@expo/vector-icons";
import { ActiveFoodOrdersDrawer } from "@/components/ActiveFoodOrdersDrawer";
import { useLocalSearchParams, useRouter } from "expo-router";
// eslint-disable-next-line import/no-internal-modules
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  InteractionManager,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from "react-native";
import * as Location from "expo-location";
import { useDispatch, useSelector } from "react-redux";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { AIAssistantSheet } from "@/components/AIAssistantSheet";
import { CartScreen as FoodCartScreen } from "@/components/CartScreen";
import { CheckoutScreen as FoodCheckoutScreen } from "@/components/CheckoutScreen";
import {
  FoodCategoryArtwork,
  type FoodArtworkCategory,
} from "@/components/FoodCategoryArtwork";
import { OrderRatingScreen } from "@/components/OrderRatingScreen";
import { Theme } from "@/constants/Theme";
import {
  merchantCatalogCategories,
  normalizeMerchantCategory,
} from "@/constants/merchantCatalog";
import { retailCatalogCategories } from "@/constants/retailCatalog";
import { useLanguage } from "@/services/language";
import {
  addSearchItemToBasket,
  fetchUnifiedSearch,
  type SearchItem,
  type SearchMerchant,
  type UnifiedSearchResult,
} from "@/services/search";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import {
  deleteDraftBasket,
  draftBasketFromCart,
  findDraftBasket,
  saveDraftBasket,
} from "@/services/draftBaskets";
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

type Stage = "restaurants" | "menu" | "cart" | "checkout" | "tracking";
type CartLine = FoodOrderLine & {
  key: string;
  item: FoodMenuItem;
  addons: FoodAddon[];
};
type Filter = "all" | "Yerevan" | "Regional Armenia";
type CategoryFilter = "all" | "restaurant" | "grocery";
type RetailCategory = "shop" | "pharmacy" | "beauty";

const isRetailCategory = (value: unknown): value is RetailCategory =>
  value === "shop" || value === "pharmacy" || value === "beauty";
type BrowseCategory =
  | "pizza" | "khachapuri" | "burgers" | "shawarma" | "kebab"
  | "chicken" | "wok" | "steaks" | "pasta" | "poke"
  | "cafes" | "bars" | "pharmacy" | "grocery";

const browseCategoryArt: Record<BrowseCategory, number> = {
  pizza: require("@/assets/categories/food/pizza.png"),
  khachapuri: require("@/assets/categories/food/pizza.png"),
  burgers: require("@/assets/categories/food/burgers.png"),
  shawarma: require("@/assets/categories/food/shawarma.png"),
  kebab: require("@/assets/categories/food/kebab.png"),
  chicken: require("@/assets/categories/food/chicken.png"),
  wok: require("@/assets/categories/food/wok.png"),
  steaks: require("@/assets/categories/food/steaks.png"),
  pasta: require("@/assets/categories/food/pasta.png"),
  poke: require("@/assets/categories/food/poke.png"),
  cafes: require("@/assets/categories/food/cafes.png"),
  bars: require("@/assets/categories/food/bars.png"),
  pharmacy: require("@/assets/categories/food/pharmacy.png"),
  grocery: require("@/assets/categories/food/grocery.png"),
};

const foodArt = {
  pizza: require("@/assets/categories/food/pizza.png"),
  khachapuri: require("@/assets/categories/food/khachapuri.png"),
  burgers: require("@/assets/categories/food/burgers.png"),
  shawarma: require("@/assets/categories/food/shawarma.png"),
  kebab: require("@/assets/categories/food/kebab.png"),
  chicken: require("@/assets/categories/food/chicken.png"),
  wok: require("@/assets/categories/food/wok.png"),
  steaks: require("@/assets/categories/food/steaks.png"),
  pasta: require("@/assets/categories/food/pasta.png"),
  poke: require("@/assets/categories/food/poke.png"),
  cafes: require("@/assets/categories/food/cafes.png"),
  bars: require("@/assets/categories/food/bars.png"),
  pharmacy: require("@/assets/categories/food/pharmacy.png"),
  grocery: require("@/assets/categories/food/grocery.png"),
  boutiques: require("@/assets/categories/food/hub_boutiques.png"),
  beauty: require("@/assets/categories/food/hub_pharmacy_beauty.png"),
  electronics: require("@/assets/categories/food/sub_electronics.png"),
  baby: require("@/assets/categories/food/sub_baby.png"),
  haircare: require("@/assets/categories/food/sub_haircare.png"),
};

const menuCategoryArtRules: readonly [string[], number][] = [
  [["pizza"], foodArt.pizza],
  [["khachapuri"], foodArt.khachapuri],
  [["burger"], foodArt.burgers],
  [["shawarma", "shaurma", "wrap", "sandwich", "gyro"], foodArt.shawarma],
  [["kebab", "kabab", "skewer", "shashlik"], foodArt.kebab],
  [["chicken", "poultry"], foodArt.chicken],
  [["wok", "noodle", "ramen", "asian", "stir"], foodArt.wok],
  [["steak", "grill", "meat", "bbq"], foodArt.steaks],
  [["pasta", "spaghetti", "italian", "noodle"], foodArt.pasta],
  [["poke", "hawaiian", "bowl"], foodArt.poke],
  [["cafe", "coffee", "tea", "dessert", "sweet", "bakery"], foodArt.cafes],
  [["bar", "cocktail", "drink", "beverage", "juice", "alcohol"], foodArt.bars],
  [["pharmacy", "medicine", "prescription", "otc", "vitamin", "medical", "first aid", "health"], foodArt.pharmacy],
  [["skincare", "makeup", "cosmetic", "beauty", "fragrance", "bath", "perfume", "lipstick"], foodArt.beauty],
  [["haircare", "shampoo", "hair"], foodArt.haircare],
  [["baby"], foodArt.baby],
  [["electronic", "gadget", "tech"], foodArt.electronics],
  [["fashion", "cloth", "apparel", "accessor", "jewel"], foodArt.boutiques],
  [["stationery", "book", "pet", "home", "kitchen", "household", "dairy", "vegetable", "fruit", "produce", "meat &", "dairy"], foodArt.grocery],
];

function menuCategoryImageFor(name: string): number | null {
  const normalized = normalizeMerchantCategory(name);
  for (const [keys, asset] of menuCategoryArtRules) {
    if (keys.some((key) => normalized.includes(key))) return asset;
  }
  return null;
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
  { id: "pharmacy", category: "grocery" },
  { id: "grocery", category: "grocery" },
];

function artworkForCategory(name: string): FoodArtworkCategory | null {
  const normalized = normalizeMerchantCategory(name);
  if (normalized === "all") return null;
  if (normalized.includes("dairy")) return "dairy";
  if (normalized.includes("vegetable") || normalized.includes("fruit")) return "produce";
  if (normalized.includes("meat") || normalized.includes("poultry")) return "meat";
  if (normalized.includes("bakery")) return "bakery";
  if (normalized.includes("beverage") || normalized === "drinks") return "bar";
  if (normalized.includes("household")) return "household";
  if (normalized.includes("pizza")) return "pizza";
  if (normalized.includes("burger")) return "burger";
  if (normalized.includes("sandwich")) return "sandwich";
  if (normalized.includes("salad")) return "salad";
  if (normalized.includes("soup")) return "soup";
  if (normalized.includes("dessert")) return "dessert";
  if (normalized.includes("pharmacy") || normalized.includes("medicine")) return "pharmacy";
  if (normalized.includes("beauty") || normalized.includes("skincare")) return "beauty";
  return "retail";
}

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
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    category: routeCategory,
    retailCategory: routeRetailCategory,
    assistantResult: routeAssistantResult,
    hub: routeHub,
    merchantId: routeMerchantId,
  } = useLocalSearchParams<{
    category?: string;
    retailCategory?: string;
    assistantResult?: string;
    hub?: string;
    merchantId?: string;
  }>();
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
        : hub === "shop"
          ? ["shop"]
          : hub === "retail"
            ? ["pharmacy", "beauty"]
            : hub === "market"
              ? ["shop", "pharmacy", "beauty"]
              : [],
    [hub, retailCategory],
  );
  const deliveryPlace = useSelector(selectDestination);
  const deliveryLocation = deliveryPlace?.location;
  const [gpsPoint, setGpsPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const deliveryPinKey = deliveryPlace
    ? `${deliveryPlace.location.lat}:${deliveryPlace.location.lng}:${deliveryPlace.description}`
    : null;
  const [stage, setStage] = useState<Stage>("restaurants");
  const stageBackTarget: Partial<Record<Stage, Stage>> = {
    menu: "restaurants",
    cart: "menu",
    checkout: "cart",
    tracking: "restaurants",
  };
  const handleStageBack = useCallback(() => {
    const target = stageBackTarget[stage];
    if (target) {
      selectionHaptic();
      setStage(target);
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, [stage, router]);
  usePreventRemove(stage !== "restaurants", () => handleStageBack());
  const filter: Filter = "all";
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(
    hub === "grocery" || retailCategory || routeCategory === "grocery"
      ? "grocery"
      : hub === "restaurants" || routeCategory === "restaurant"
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
  const [foodDataSource, setFoodDataSource] =
    useState<FoodDataSource>("network");
  const [restaurant, setRestaurant] = useState<FoodRestaurant | null>(null);
  const [menu, setMenu] = useState<FoodMenuItem[]>([]);
  const [activeMenuCategory, setActiveMenuCategory] = useState("All");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [detailItem, setDetailItem] = useState<FoodMenuItem | null>(null);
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
  const [assistantSessionKey, setAssistantSessionKey] = useState(0);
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
    if (
      !routeMerchantId ||
      consumedMerchantParam.current === routeMerchantId ||
      loading ||
      restaurant
    ) {
      return;
    }
    const target = restaurants.find((item) => item.id === routeMerchantId);
    if (!target) return;
    consumedMerchantParam.current = routeMerchantId;
    void openRestaurant(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeMerchantId, loading, restaurants, restaurant]);

  useEffect(() => {
    const controller = new AbortController();
    void getCuratedRestaurants(language, controller.signal, catalogLocation)
      .then((catalog) => {
        setRestaurants(catalog.restaurants);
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
    language,
    t,
  ]);

  const normalizedSearch = searchQuery.trim();
  useEffect(() => {
    if (normalizedSearch.length < 2) {
      setUnifiedSearch(null);
      setUnifiedSearching(false);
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
  }, [endLiveActivity, order, publishLiveActivity]);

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
  const visibleRestaurants = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return restaurants.filter((item) => {
      if (filter !== "all" && item.region !== filter) return false;
      if (retailCategories.length) {
        if (!item.retailCategory || !retailCategories.includes(item.retailCategory)) {
          return false;
        }
      } else if (categoryFilter !== "all") {
        if (item.category !== categoryFilter) return false;
        if (categoryFilter === "grocery" && item.retailCategory) return false;
      }
      if (query && !item.name.toLowerCase().includes(query)) return false;
      if (cuisineFilter && hub === "restaurants") {
        const keywords = cuisineKeywords[cuisineFilter] ?? [];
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
    const standard = activeRetail
      ? retailCatalogCategories[
          activeRetail === "shop"
            ? "SHOP"
            : activeRetail === "pharmacy"
              ? "PHARMACY"
              : "BEAUTY"
        ]
      : restaurant?.category === "grocery"
        ? merchantCatalogCategories.grocery
        : merchantCatalogCategories.restaurant;
    const present = new Set(
      menu
        .map((item) => item.sectionName?.trim())
        .filter((name): name is string => Boolean(name)),
    );
    const matched = standard.filter((category) =>
      [...present].some(
        (name) =>
          normalizeMerchantCategory(name) === normalizeMerchantCategory(category),
      ),
    );
    const custom = [...present].filter(
      (name) =>
        !standard.some(
          (category) =>
            normalizeMerchantCategory(name) === normalizeMerchantCategory(category),
        ),
    );
    return ["All", ...matched, ...custom];
  }, [menu, restaurant?.category, restaurant?.retailCategory, retailCategories]);
  const visibleMenu = useMemo(
    () =>
      activeMenuCategory === "All"
        ? menu
        : menu.filter(
            (item) =>
              normalizeMerchantCategory(item.sectionName ?? "Other") ===
              normalizeMerchantCategory(activeMenuCategory),
          ),
    [activeMenuCategory, menu],
  );
  const subtotal = cart.reduce((sum, line) => {
    const addonsTotal = line.addons.reduce((value, addon) => value + addon.priceAmd, 0);
    return sum + (line.item.priceAmd + addonsTotal) * line.quantity;
  }, 0);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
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

  const openRestaurant = async (selected: FoodRestaurant) => {
    draftRestorePending.current = true;
    menuRequest.current?.abort();
    const controller = new AbortController();
    menuRequest.current = controller;
    setLoading(true);
    setError(null);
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
      setMenu(nextMenu.items);
      setActiveMenuCategory("All");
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
  };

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

  const addItem = (item: FoodMenuItem) => {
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
        return;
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
      });
      setOrder(created);
      setCart([]);
      setCheckoutQuote(null);
      void deleteDraftBasket(restaurant.id).catch(() => undefined);
      setStage("tracking");
    } catch (cause) {
      if (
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
        setError(cause.message || t("food.orderFailed"));
      } else if (cause instanceof ApiError && cause.status < 500) {
        console.warn("Food order placement rejected.", cause.code);
        setError(cause.message || t("food.orderFailed"));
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
    const stagedLines: CartLine[] = result.items.map((requested) => {
      const item = menuResult.items.find(({ id }) => id === requested.menuItemId);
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
    setMenu(menuResult.items);
    setCart(mergedCart);
    setConfigurations({});
    setCheckoutQuote(null);
    setFoodDataSource(menuResult.source);
    setActiveMenuCategory("All");
    setConfirmedDeliveryPinKey(null);
    setCashPaymentConfirmed(false);
    setStage("cart");
  }, [cart, catalogLocation, language, restaurant?.id, restaurants]);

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
            setError(
              cause instanceof Error ? cause.message : t("food.orderFailed"),
            );
          })
          .finally(() => router.setParams({ assistantResult: "" }));
      } catch (cause) {
        console.error("Could not validate the assistant basket from Home.", cause);
        setError(
          cause instanceof Error ? cause.message : t("food.orderFailed"),
        );
        router.setParams({ assistantResult: "" });
      }
    });
    return () => task.cancel();
  }, [routeAssistantResult, router, stageAssistantItems, t]);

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
      <ScreenHeader
        title={title}
        buttonMode="back"
        onClose={handleStageBack}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? insets.top + 58 : 0}
        style={styles.keyboardContainer}
      >
      {stage === "restaurants" ? (
        <>
          <View style={styles.foodBanner}>
            <View style={styles.flex}>
              <Text style={styles.bannerTitle}>
                {retailCategories.length
                  ? retailCategory
                    ? t(`retail.${retailCategory}Subtitle`)
                    : hub === "market"
                      ? t("retail.chooseCategory")
                      : t("mealsHub.pharmacyBeautySubtitle")
                  : t("food.craving")}
              </Text>
            </View>
            <View style={styles.foodArtworks}>
              {retailCategories.length ? (
                <Image
                  accessible
                  accessibilityLabel="Shop, pharmacy and beauty essentials"
                  source={require("@/assets/categories/food/grocery.png")}
                  resizeMode="contain"
                  style={styles.foodArtwork}
                />
              ) : (
                <>
                  <Image
                    accessible={false}
                    source={require("@/assets/categories/food/pizza.png")}
                    resizeMode="contain"
                    style={styles.foodArtwork}
                  />
                  <Image
                    accessible={false}
                    source={require("@/assets/categories/food/cafes.png")}
                    resizeMode="contain"
                    style={[styles.foodArtwork, styles.foodArtworkOverlap]}
                  />
                </>
              )}
            </View>
          </View>

          {!hub && retailCategories.length === 0 ? (
            <View style={styles.filterRow}>
              {(["all", "restaurant", "grocery"] as const).map((option) => {
                const active = categoryFilter === option;
                return (
                  <TouchableOpacity
                    key={option}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      selectionHaptic();
                      setCategoryFilter(option);
                    }}
                    style={[styles.filter, active && styles.filterActive]}
                  >
                    <Text style={[styles.filterText, active && styles.filterTextActive]}>
                      {option === "all"
                        ? t("food.allTen")
                        : option === "restaurant"
                          ? t("food.restaurants")
                          : t("food.groceries")}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {hub === "restaurants" ? (
          <View style={styles.browseSection}>
            <Text style={styles.browseTitle}>{t("food.browseCategories")}</Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.browseRow}
              showsHorizontalScrollIndicator={false}
            >
              {browseCategories
                .filter((category) => category.category === "restaurant")
                .map((category) => {
                const active = cuisineFilter === category.id;
                return (
                  <TouchableOpacity
                    key={category.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      selectionHaptic();
                      setCuisineFilter((current) =>
                        current === category.id ? null : category.id,
                      );
                      setCategoryFilter("restaurant");
                    }}
                    style={styles.browseItem}
                  >
                    <Image
                      accessible={false}
                      source={browseCategoryArt[category.id]}
                      resizeMode="contain"
                      style={styles.browseImage}
                    />
                    {active ? <View style={styles.browseActiveDot} /> : null}
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.browseLabel,
                        { color: darkMode ? "#FFFFFF" : "#111827" },
                      ]}
                    >
                      {t(`food.category.${category.id}`)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
          ) : null}
        </>
      ) : null}

      {error || (stage === "checkout" && cartRequiresPrescription) ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color={Theme.colors.danger} />
          <Text style={styles.errorText}>
            {stage === "checkout" && cartRequiresPrescription
              ? t("food.prescriptionRequired")
              : error}
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => setError(null)}>
            <Ionicons name="close" size={18} color={Theme.colors.text} />
          </TouchableOpacity>
        </View>
      ) : null}

      {foodDataSource === "offline_cache" ? (
        <Text accessibilityRole="alert" style={styles.offlineNotice}>
          {t("food.offlineCatalog")}
        </Text>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={Theme.colors.amber} size="large" />
          <Text style={styles.muted}>{t("food.loading")}</Text>
        </View>
      ) : stage === "restaurants" ? (
        <>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={Theme.colors.muted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t("food.searchPlaceholder")}
            placeholderTextColor={Theme.colors.muted}
            style={styles.searchInput}
            autoCorrect={false}
          />
          {searchQuery ? (
            <TouchableOpacity accessibilityRole="button" onPress={() => setSearchQuery("")}>
              <Ionicons name="close-circle" size={16} color={Theme.colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.restaurantGrid}
          keyboardShouldPersistTaps="handled"
        >
          {normalizedSearch.length >= 2 ? (
            <View style={{ gap: 10, width: "100%" }}>
              {unifiedSearching && !unifiedSearch ? (
                <ActivityIndicator color={Theme.colors.blue} />
              ) : null}
              {(unifiedSearch?.merchants ?? []).map((merchant) => (
                <TouchableOpacity
                  key={`m-${merchant.id}`}
                  accessibilityRole="button"
                  onPress={() => openSearchMerchant(merchant)}
                  style={[styles.restaurantCard, { flexDirection: "row", alignItems: "center", gap: 12 }]}
                >
                  <Ionicons name="storefront-outline" size={22} color={Theme.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: Theme.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {merchant.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: Theme.colors.muted, fontSize: 12 }}>
                      {[
                        merchant.category.toLowerCase(),
                        merchant.open ? null : "closed",
                        merchant.distanceKm !== null ? `${merchant.distanceKm.toFixed(1)} km` : null,
                        merchant.etaMinutes !== null ? `~${merchant.etaMinutes} min` : null,
                      ].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: merchant.open ? "#0F2E1D" : Theme.colors.soft }}>
                    <Text style={{ fontSize: 10, fontWeight: "800", color: merchant.open ? "#4ADE80" : Theme.colors.muted, textTransform: "uppercase" }}>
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
                  <Ionicons name="grid-outline" size={20} color={Theme.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: Theme.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {section.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: Theme.colors.muted, fontSize: 12 }}>
                      {section.merchantName} · {section.category.toLowerCase()}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={Theme.colors.muted} />
                </TouchableOpacity>
              ))}
              {(unifiedSearch?.items ?? []).map((item) => (
                <View
                  key={`i-${item.id}`}
                  style={[styles.restaurantCard, { flexDirection: "row", alignItems: "center", gap: 12 }]}
                >
                  <Ionicons name="fast-food-outline" size={20} color={Theme.colors.blue} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: Theme.colors.text, fontWeight: "700", fontSize: 15 }}>
                      {item.name}
                    </Text>
                    <Text numberOfLines={1} style={{ color: Theme.colors.muted, fontSize: 12 }}>
                      {item.merchantName}{item.sectionName ? ` · ${item.sectionName}` : ""}
                    </Text>
                    <Text style={{ color: Theme.colors.text, fontWeight: "800", fontSize: 14, marginTop: 2 }}>
                      {formatAmd(item.priceAmd)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void addSearchResult(item)}
                    style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: addedSearchItem === item.id ? "#0F2E1D" : Theme.colors.blue }}
                  >
                    <Ionicons name={addedSearchItem === item.id ? "checkmark" : "add"} size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}
              {unifiedSearch && !unifiedSearch.merchants.length && !unifiedSearch.items.length && !unifiedSearch.sections.length ? (
                <Text style={styles.muted}>{t("food.noResults")}</Text>
              ) : null}
            </View>
          ) : null}
          {normalizedSearch.length < 2 && visibleRestaurants.map((item) => (
            <TouchableOpacity
              key={item.id}
              accessibilityRole="button"
              activeOpacity={0.92}
              onPress={() => void openRestaurant(item)}
              style={styles.restaurantCard}
            >
              <View style={styles.restaurantHero}>
                <FoodPhoto
                  uri={item.photoUrl}
                  asset={item.photoAsset}
                  style={styles.restaurantImage}
                />
                <View style={styles.restaurantHeroBadges}>
                  {item.rating > 0 ? (
                    <View style={styles.heroBadge}>
                      <Ionicons name="star" size={11} color="#F59E0B" />
                      <Text style={styles.heroBadgeText}>
                        {item.rating.toFixed(1)}
                      </Text>
                    </View>
                  ) : null}
                  {item.deliveryMinutes > 0 ? (
                    <View style={[styles.heroBadge, styles.heroBadgeEta]}>
                      <Ionicons name="bicycle-outline" size={11} color="#FFFFFF" />
                      <Text style={[styles.heroBadgeText, styles.heroBadgeEtaText]}>
                        {item.deliveryMinutes} min
                      </Text>
                    </View>
                  ) : null}
                </View>
                {item.isSponsored ? (
                  <View style={styles.promoBadge}>
                    <Text style={styles.promoBadgeText}>{t("food.sponsored")}</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.restaurantInfo}>
                <View style={styles.restaurantTitleRow}>
                  <Text numberOfLines={1} style={styles.restaurantName}>{item.name}</Text>
                  <Ionicons name="chevron-forward" size={17} color={Theme.colors.muted} />
                </View>
                <View style={styles.storeTypeBadge}>
                  <Ionicons
                    name={item.category === "grocery" ? "basket-outline" : "restaurant-outline"}
                    size={12}
                    color={Theme.colors.blue}
                  />
                  <Text style={styles.storeTypeText}>
                    {item.category === "grocery" ? t("food.groceries") : t("food.restaurants")}
                  </Text>
                  <Text numberOfLines={1} style={styles.muted}>
                    {" · "}{item.town} · {item.region === "Yerevan" ? t("food.yerevan") : t("food.regions")}
                  </Text>
                </View>
                {item.distanceMeters !== undefined || item.minimumOrderAmd > 0 ? (
                  <View style={styles.restaurantMeta}>
                    {item.distanceMeters !== undefined ? (
                      <Text style={styles.muted}>
                        {item.distanceMeters < 1000
                          ? `${Math.round(item.distanceMeters)} m`
                          : `${(item.distanceMeters / 1000).toFixed(1)} km`}
                      </Text>
                    ) : null}
                    {item.minimumOrderAmd > 0 ? (
                      <Text style={styles.muted}>
                        {formatAmd(item.minimumOrderAmd)}+
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            </TouchableOpacity>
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
          {menuCategories.length > 1 ? (
            <ScrollView
              horizontal
              contentContainerStyle={styles.menuCategoryRow}
              showsHorizontalScrollIndicator={false}
            >
              {menuCategories.map((category) => {
                const active = activeMenuCategory === category;
                const categoryArtwork = artworkForCategory(category);
                return (
                  <TouchableOpacity
                    key={category}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      selectionHaptic();
                      setActiveMenuCategory(category);
                    }}
                    style={[styles.menuCategoryChip, active && styles.menuCategoryChipActive]}
                  >
                    {menuCategoryImageFor(category) ? (
                      <Image
                        accessible={false}
                        source={menuCategoryImageFor(category) ?? undefined}
                        resizeMode="contain"
                        style={styles.menuCategoryArtwork}
                      />
                    ) : categoryArtwork ? (
                      <FoodCategoryArtwork
                        category={categoryArtwork}
                        transparent
                        style={styles.menuCategoryArtwork}
                      />
                    ) : (
                      <View style={styles.menuCategoryArtworkPlaceholder}>
                        <Ionicons name="apps-outline" size={23} color={Theme.colors.blue} />
                      </View>
                    )}
                    <Text
                      numberOfLines={2}
                      style={[styles.menuCategoryText, active && styles.menuCategoryTextActive]}
                    >
                      {category}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
          <ScrollView
            automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
            contentContainerStyle={styles.menuList}
            keyboardShouldPersistTaps="handled"
          >
            {visibleMenu.map((item) => (
              <TouchableOpacity
                key={item.id}
                accessibilityRole="button"
                activeOpacity={0.92}
                onPress={() => setDetailItem(item)}
                style={styles.menuCard}
              >
                <FoodPhoto uri={item.photoUrl} style={styles.menuImage} />
                <View style={styles.menuInfo}>
                  <View style={styles.menuHeading}>
                    <View style={styles.flex}>
                      <Text style={styles.menuName}>{item.name}</Text>
                      <Text style={styles.menuDescription}>{item.description}</Text>
                    </View>
                    <Text style={styles.price}>{formatAmd(item.priceAmd)}</Text>
                  </View>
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
                  <TouchableOpacity accessibilityRole="button" onPress={() => addItem(item)} style={styles.addButton}>
                    <Text style={styles.addText}>{t("food.addToCart")}</Text>
                    <Ionicons name="add" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))}
            {!menu.length ? <Text style={styles.muted}>{t("food.menuEmpty")}</Text> : null}
          </ScrollView>
          {cartCount > 0 ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setStage("cart")}
              style={styles.cartBar}
            >
              <Text style={styles.cartBarText}>{t("food.viewCart")} · {cartCount}</Text>
              <Text style={styles.cartBarText}>{formatAmd(subtotal)}</Text>
            </TouchableOpacity>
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
        ) : <View style={styles.tracking}>
          <View style={styles.trackingIcon}>
            <Ionicons name="bicycle" size={36} color={Theme.colors.amber} />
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
          <Text style={styles.addressText}>{order.deliveryAddress}</Text>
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
              <Ionicons name="call-outline" size={18} color="#FFFFFF" />
              <Text style={styles.callCourierText}>{t("food.callCourier")}</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.total}>{formatAmd(order.totalAmd)}</Text>
          <Text style={styles.menuDescription}>
            {t("food.orderId")} #{order.orderNumber ?? order.id.replace(/[^0-9]/g, "").slice(-8)}
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => { setOrder(null); setStage("restaurants"); }} style={styles.placeOrder}>
            <Text style={styles.placeOrderText}>{t("food.backToFood")}</Text>
          </TouchableOpacity>
        </View>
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
                      {detailItem.description ? (
                        <Text style={styles.detailDescription}>
                          {detailItem.description}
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
                    onPress={() => {
                      addItem(detailItem);
                      setDetailItem(null);
                    }}
                    style={styles.addButton}
                  >
                    <Text style={styles.addText}>{t("food.addToCart")}</Text>
                    <Ionicons name="add" size={18} color="#FFFFFF" />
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
      <ActiveFoodOrdersDrawer mode="store" />
    </SafeAreaView>
  );
}

function FoodPhoto({
  uri,
  asset,
  style,
}: {
  uri?: string;
  asset?: number;
  style: ViewStyle;
}) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <View style={[style, styles.foodPhotoFrame]}>
      {unavailable || (!uri?.trim() && !asset) ? (
        <Ionicons name="restaurant-outline" size={34} color={Theme.colors.amber} />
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  foodPhotoFrame: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  keyboardContainer: { flex: 1 },
  filterRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  regionFilterRow: { paddingTop: 7, paddingBottom: 10 },
  filter: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, backgroundColor: Theme.colors.surface },
  regionFilter: { minHeight: 32 },
  filterActive: { backgroundColor: Theme.colors.blueSoft },
  filterText: { color: Theme.colors.muted, fontSize: 10, fontWeight: "700" },
  filterTextActive: { color: Theme.colors.text },
  browseSection: { gap: 8, marginTop: 10 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 8,
    paddingHorizontal: 13,
    minHeight: 42,
    borderRadius: 15,
    backgroundColor: Theme.colors.surface,
    ...Theme.card,
  },
  searchInput: { flex: 1, color: Theme.colors.text, fontSize: 13, paddingVertical: 8 },
  assistantButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: Theme.colors.blueSoft,
  },
  assistantButtonText: { flex: 1, color: Theme.colors.blue, fontSize: 12, fontWeight: "900" },
  browseTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  browseRow: { gap: 9, paddingVertical: 2, paddingRight: 4 },
  browseItem: { width: 78, alignItems: "center", gap: 4, paddingVertical: 2 },
  browseImage: {
    width: 64,
    height: 64,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    elevation: 3,
  },
  browseActiveDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Theme.colors.blue,
    marginTop: -2,
  },
  browseLabel: { fontSize: 12, fontWeight: "600", textAlign: "center" },
  foodBanner: { minHeight: 88, flexDirection: "row", alignItems: "center", marginHorizontal: 14, paddingLeft: 16, borderRadius: 19, backgroundColor: Theme.colors.surface, ...Theme.card },
  bannerEyebrow: { color: Theme.colors.amber, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  bannerTitle: { marginTop: 4, color: Theme.colors.text, fontSize: 15, fontWeight: "900" },
  foodArtworks: { flexDirection: "row", alignItems: "center", paddingRight: 5 },
  foodArtwork: { width: 64, height: 74 },
  foodArtworkOverlap: { marginLeft: -18 },
  errorBox: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginVertical: 8, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.danger, backgroundColor: Theme.colors.dangerSoft },
  errorText: { flex: 1, color: Theme.colors.text, fontSize: 12, lineHeight: 17 },
  offlineNotice: {
    marginHorizontal: 16,
    color: Theme.colors.amber,
    fontSize: 11,
    lineHeight: 16,
  },
  centerState: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  muted: { color: Theme.colors.muted, fontSize: 11 },
  restaurantGrid: { paddingHorizontal: 14, paddingBottom: 30, gap: 10 },
  restaurantCard: { overflow: "hidden", borderRadius: 18, borderCurve: "continuous", backgroundColor: Theme.colors.surface, ...Theme.card },
  restaurantHero: { height: 132, backgroundColor: Theme.colors.soft },
  restaurantImage: { width: "100%", height: "100%" },
  restaurantHeroBadges: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: "rgba(10,10,10,0.72)",
  },
  heroBadgeEta: { backgroundColor: Theme.colors.blue },
  heroBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  heroBadgeEtaText: { color: "#FFFFFF" },
  promoBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: Theme.colors.blue,
  },
  promoBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" },
  restaurantInfo: { paddingHorizontal: 13, paddingVertical: 11, gap: 4 },
  restaurantTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  restaurantName: { flex: 1, color: Theme.colors.text, fontSize: 15, fontWeight: "800" },
  storeTypeBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  storeTypeText: { color: Theme.colors.blue, fontSize: 10, fontWeight: "700" },
  restaurantMeta: { flexDirection: "row", gap: 9, marginTop: 3 },
  menuList: { paddingHorizontal: 14, paddingBottom: 100, gap: 12 },
  menuCategoryRow: { gap: 10, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12 },
  menuCategoryChip: { width: 82, minHeight: 96, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 7, paddingVertical: 7, borderRadius: 20, backgroundColor: Theme.surfaces.glass, ...Theme.card },
  menuCategoryChipActive: { backgroundColor: Theme.colors.blue },
  menuCategoryArtwork: { width: 58, height: 56 },
  menuCategoryArtworkPlaceholder: { width: 58, height: 56, alignItems: "center", justifyContent: "center" },
  menuCategoryText: { minHeight: 26, textAlign: "center", color: Theme.colors.text, fontSize: 9, fontWeight: "800" },
  menuCategoryTextActive: { color: "#FFFFFF" },
  menuCard: { overflow: "hidden", borderRadius: 20, borderCurve: "continuous", backgroundColor: Theme.surfaces.elevated, ...Theme.card },
  menuImage: { width: "100%", height: 176, backgroundColor: Theme.colors.soft },
  menuInfo: { padding: 13, gap: 12 },
  menuHeading: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  flex: { flex: 1, gap: 4 },
  menuName: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  menuDescription: { color: Theme.colors.muted, fontSize: 11, lineHeight: 16 },
  detailBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  detailSheet: {
    maxHeight: "82%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
    backgroundColor: Theme.colors.surface,
    overflow: "hidden",
    ...Theme.card,
  },
  detailHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 3,
    backgroundColor: "#D1D5DB",
    marginTop: 10,
    marginBottom: 4,
  },
  detailImage: { width: "100%", height: 190, backgroundColor: Theme.colors.soft },
  detailBody: { padding: 16, paddingBottom: 28, gap: 12 },
  detailHeading: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  detailName: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  detailDescription: { color: Theme.colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 },
  price: { color: Theme.colors.amber, fontSize: 13, fontWeight: "900" },
  optionGroup: { gap: 7 },
  optionTitle: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  optionList: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  option: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12, backgroundColor: Theme.colors.background },
  optionSelected: { backgroundColor: Theme.colors.blueSoft },
  optionText: { color: Theme.colors.muted, fontSize: 10 },
  optionTextSelected: { color: Theme.colors.text, fontWeight: "700" },
  addButton: { position: "relative", overflow: "hidden", minHeight: 42, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 24, borderWidth: 1, borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blue },
  addText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  cartBar: { position: "absolute", overflow: "hidden", bottom: 12, left: 14, right: 14, minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, borderRadius: 24, borderWidth: 1, borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blue },
  cartBarText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  checkout: { padding: 16, paddingBottom: 30, gap: 12 },
  sectionTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  cartLine: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 15, backgroundColor: Theme.colors.surface, ...Theme.card },
  quantity: { flexDirection: "row", alignItems: "center", gap: 9 },
  addressCard: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 15, backgroundColor: Theme.colors.surface, ...Theme.card },
  addressText: { flex: 1, color: Theme.colors.text, fontSize: 12, lineHeight: 17 },
  totalRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  total: { color: Theme.colors.amber, fontSize: 20, fontWeight: "900" },
  placeOrder: { position: "relative", overflow: "hidden", minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: 24, borderWidth: 1, borderColor: Theme.colors.blue, backgroundColor: Theme.colors.blue },
  placeOrderText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
  tracking: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  trackingIcon: { width: 76, height: 76, alignItems: "center", justifyContent: "center", borderRadius: 38, backgroundColor: Theme.colors.blueSoft, borderWidth: 1, borderColor: Theme.colors.blue },
  trackingTitle: { color: Theme.colors.text, fontSize: 21, fontWeight: "900", textAlign: "center" },
  callCourier: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, paddingHorizontal: 20, borderRadius: 16, backgroundColor: Theme.colors.blue },
  callCourierText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  quoteCard: { gap: 10, padding: 13, borderRadius: 15, backgroundColor: Theme.colors.surface, borderWidth: 1, borderColor: Theme.colors.border },
  quoteLoading: { minHeight: 55, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
});
