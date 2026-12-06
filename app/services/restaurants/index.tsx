import {
  AppText as Text,
  Chip,
  EmptyState,
  ErrorState,
  SearchBar,
  SecondaryButton,
  SectionHeader,
} from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { MarketplacePromos } from "@/components/commerce/MarketplacePromos";
import { CommerceOfflineBanner, StoreListSkeleton } from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { useTokens } from "@/components/ui/useTokens";
import { sortStoresByArea } from "@/constants/yerevanCatalog";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  CATEGORY_VISUAL_CONTAINER_STYLE,
  CATEGORY_VISUAL_IMAGE_STYLE,
  getCategoryVisual,
} from "@/services/categoryVisuals";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import {
  applySponsoredConfig,
  ensureRemoteConfig,
  syncAppConfigFromBackend,
} from "@/services/promotions";
import { fetchUnifiedSearch, type SearchItem } from "@/services/search";
import { useAppTheme } from "@/services/theme";
import { selectDestination } from "@/store/vonixSlices";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type ImageSourcePropType,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";

type FoodFilterChip = "open" | "fastest" | "free_delivery" | "rating_4";

type CuisineCategory = {
  id: string;
  labelKey: string;
  icon: ImageSourcePropType;
  keywords: string[];
};

const CUISINE_CATEGORIES: readonly CuisineCategory[] = [
  {
    id: "pizza",
    labelKey: "food.cat.pizza",
    icon: getCategoryVisual("pizza")!.source!,
    keywords: ["pizza", "պիցցա"],
  },
  {
    id: "burgers",
    labelKey: "food.cat.burgers",
    icon: getCategoryVisual("burgers")!.source!,
    keywords: ["burger", "բուրգեր", "angus"],
  },
  {
    id: "shawarma",
    labelKey: "food.cat.shawarma",
    icon: getCategoryVisual("shawarma")!.source!,
    keywords: ["shawarma", "shaurma", "շաուրմա"],
  },
  {
    id: "kebab",
    labelKey: "food.cat.kebab",
    icon: getCategoryVisual("kebab")!.source!,
    keywords: ["kebab", "khorovats", "kabab", "lavash", "tavern"],
  },
  {
    id: "khachapuri",
    labelKey: "food.cat.khachapuri",
    icon: getCategoryVisual("khachapuri")!.source!,
    keywords: ["khachapuri", "aregak", "ponchik"],
  },
  {
    id: "chicken",
    labelKey: "food.cat.chicken",
    icon: getCategoryVisual("chicken")!.source!,
    keywords: ["chicken"],
  },
  {
    id: "pasta",
    labelKey: "food.cat.pasta",
    icon: getCategoryVisual("pasta")!.source!,
    keywords: ["pasta", "italian"],
  },
  {
    id: "steaks",
    labelKey: "food.cat.steaks",
    icon: getCategoryVisual("steaks")!.source!,
    keywords: ["steak", "sherep", "dolmama", "grill"],
  },
  {
    id: "wok",
    labelKey: "food.cat.wok",
    icon: getCategoryVisual("wok")!.source!,
    keywords: ["wok", "ramen", "sushi", "asian"],
  },
  {
    id: "cafes",
    labelKey: "food.cat.cafes",
    icon: getCategoryVisual("coffee_tea")!.source!,
    keywords: ["cafe", "coffee", "sweet", "bakery", "chocolate", "patisserie"],
  },
];

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }
  return rows;
}

function storeMatchesCategory(store: FoodRestaurant, cat: CuisineCategory): boolean {
  const haystack = [
    store.name,
    ...(store.cuisineTags ?? []),
    store.town,
  ]
    .join(" ")
    .toLowerCase();
  return cat.keywords.some((kw) => haystack.includes(kw));
}

export default function RestaurantsScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const { cuisine } = useLocalSearchParams<{ cuisine?: string }>();
  const {
    origin: liveOrigin,
    label: liveOriginLabel,
    isResolved: liveOriginResolved,
  } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restaurants, setRestaurants] = useState<FoodRestaurant[]>([]);
  const [cuisineFilter, setCuisineFilter] = useState<string | null>(
    cuisine ?? null,
  );
  const [activeChips, setActiveChips] = useState<Set<FoodFilterChip>>(new Set());
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [dishResults, setDishResults] = useState<SearchItem[]>([]);
  const [searchingDishes, setSearchingDishes] = useState(false);

  const loadCatalog = useCallback(
    async (isRefresh = false) => {
      try {
        if (!isRefresh) setLoading(true);
        setError(null);
        await ensureRemoteConfig();
        void syncAppConfigFromBackend();
        const catalog = await getCuratedRestaurants(
          language,
          undefined,
          deliveryPlace?.location,
        );
        const filtered = applySponsoredConfig(
          catalog.restaurants.filter((r) => r.category === "restaurant"),
        );
        setRestaurants(
          sortStoresByArea(
            filtered,
            deliveryPlace?.location,
            deliveryPlace?.description || liveOriginLabel,
          ),
        );
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : t("food.loadRestaurantsFailed"),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [deliveryPlace, language, liveOriginLabel, t],
  );

  useEffect(() => {
    void Promise.resolve().then(() => loadCatalog());
  }, [loadCatalog]);

  // Debounced instant dish search across restaurants
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      const clearTimer = setTimeout(() => {
        setDishResults([]);
        setSearchingDishes(false);
      }, 0);
      return () => clearTimeout(clearTimer);
    }
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingDishes(true);
      void fetchUnifiedSearch(
        trimmed,
        controller.signal,
        deliveryPlace?.location,
        language,
      )
        .then((res) => {
          if (!cancelled) {
            setDishResults(
              res.items
                .filter((item) => item.category === "restaurant" || !item.category)
                .slice(0, 8),
            );
          }
        })
        .catch(() => {
          if (!cancelled) setDishResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingDishes(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [deliveryPlace?.location, language, searchQuery]);

  // Only show categories that have >= 1 matching store
  const availableCategories = useMemo(
    () =>
      CUISINE_CATEGORIES.filter((cat) =>
        restaurants.some((r) => storeMatchesCategory(r, cat)),
      ),
    [restaurants],
  );

  const toggleChip = useCallback((chip: FoodFilterChip) => {
    selectionHaptic();
    setActiveChips((prev) => {
      const next = new Set(prev);
      if (next.has(chip)) next.delete(chip);
      else next.add(chip);
      return next;
    });
  }, []);

  const toggleFavorite = useCallback((storeId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(storeId)) next.delete(storeId);
      else next.add(storeId);
      return next;
    });
  }, []);

  const visibleRestaurants = useMemo(() => {
    let list = [...restaurants];
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.cuisineTags ?? []).some((tag) => tag.toLowerCase().includes(q)),
      );
    }
    if (cuisineFilter) {
      const cat = CUISINE_CATEGORIES.find((c) => c.id === cuisineFilter);
      if (cat) {
        list = list.filter((r) => storeMatchesCategory(r, cat));
      }
    }
    if (activeChips.has("open")) {
      list = list.filter((r) => r.isOpen !== false);
    }
    if (activeChips.has("free_delivery")) {
      list = list.filter((r) => r.deliveryFeeAmd === 0);
    }
    if (activeChips.has("rating_4")) {
      list = list.filter(
        (r) =>
          r.rating >= 4.0 &&
          typeof r.ratingCount === "number" &&
          r.ratingCount >= 5,
      );
    }
    if (activeChips.has("fastest")) {
      list.sort(
        (a, b) => (a.deliveryMinutes || 30) - (b.deliveryMinutes || 30),
      );
    }
    return list;
  }, [restaurants, searchQuery, cuisineFilter, activeChips]);

  const popularStores = useMemo(
    () =>
      visibleRestaurants
        .filter((r) => r.isOpen !== false && r.rating >= 4.5 && (r.ratingCount ?? 0) >= 5)
        .slice(0, 6),
    [visibleRestaurants],
  );

  const fastStores = useMemo(
    () =>
      visibleRestaurants
        .filter((r) => r.isOpen !== false && r.deliveryMinutes > 0 && r.deliveryMinutes <= 20)
        .slice(0, 6),
    [visibleRestaurants],
  );

  const promoStores = useMemo(
    () =>
      visibleRestaurants
        .filter(
          (r) =>
            r.isOpen !== false &&
            (Boolean(r.promoBadge) || r.deliveryFeeAmd === 0),
        )
        .slice(0, 6),
    [visibleRestaurants],
  );

  const openStore = useCallback(
    (store: FoodRestaurant) => {
      router.push(`/store/${store.id}`);
    },
    [router],
  );

  const addressLabel =
    deliveryPlace?.description?.trim() ||
    liveOriginLabel ||
    "Yerevan";

  const showCuratedRails =
    !cuisineFilter &&
    activeChips.size === 0 &&
    searchQuery.trim().length < 2;

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />

      {/* Floating safe-area header with interactive Yerevan delivery address selector */}
      <View
        style={[
          styles.floatingHeader,
          {
            backgroundColor: tokens.colors.background,
            borderBottomColor: tokens.colors.divider,
          },
        ]}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("common.back")}
          onPress={() => {
            selectionHaptic();
            router.back();
          }}
          style={[
            styles.backCircle,
            { backgroundColor: tokens.colors.surfaceMuted },
          ]}
        >
          <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${t("food.deliverTo")} ${addressLabel}`}
          onPress={() => {
            selectionHaptic();
            router.push("/location-picker");
          }}
          style={[
            styles.headerAddressBtn,
            { backgroundColor: tokens.colors.surfaceMuted },
          ]}
        >
          <Ionicons
            name={
              liveOriginResolved || deliveryPlace?.description?.trim()
                ? "location"
                : "location-outline"
            }
            size={16}
            color={tokens.colors.primary}
          />
          <View style={{ flex: 1 }}>
            <Text
              variant="captionSmall"
              style={{ color: tokens.colors.textMuted }}
              numberOfLines={1}
            >
              {t("food.deliverTo")}
            </Text>
            <Text
              variant="label"
              weight="semibold"
              numberOfLines={1}
              style={{ color: tokens.colors.text }}
            >
              {addressLabel}
            </Text>
          </View>
          <Ionicons
            name="chevron-down"
            size={15}
            color={tokens.colors.textMuted}
          />
        </TouchableOpacity>
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadCatalog(true);
            }}
            tintColor={tokens.colors.primary}
          />
        }
        contentContainerStyle={styles.scrollContent}
      >
        <CommerceOfflineBanner />

        {/* Search bar */}
        <SearchBar
          accessibilityLabel={t("food.searchRestaurants")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchRestaurants")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 12 }}
        />

        {/* Top Deals for you strip + promo claim */}
        {showCuratedRails ? (
          <MarketplacePromos vertical="restaurants" />
        ) : null}

        {/* Borderless 3D category rail */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("food.cat.all")}
            onPress={() => {
              selectionHaptic();
              setCuisineFilter(null);
            }}
            style={styles.categoryItem}
            activeOpacity={0.8}
          >
            <View style={styles.categoryVisualWrap}>
              <Ionicons
                name="grid-outline"
                size={30}
                color={!cuisineFilter ? tokens.colors.primary : tokens.colors.textMuted}
              />
            </View>
            <Text
              variant="captionSmall"
              weight={!cuisineFilter ? "semibold" : "medium"}
              numberOfLines={1}
              style={{
                color: !cuisineFilter ? tokens.colors.primary : tokens.colors.text,
                marginTop: 4,
              }}
            >
              {t("food.cat.all")}
            </Text>
            <View
              style={[
                styles.categoryUnderline,
                {
                  backgroundColor: !cuisineFilter
                    ? tokens.colors.primary
                    : "transparent",
                },
              ]}
            />
          </TouchableOpacity>

          {availableCategories.map((cat) => {
            const selected = cuisineFilter === cat.id;
            const label = t(cat.labelKey);
            return (
              <TouchableOpacity
                key={cat.id}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => {
                  selectionHaptic();
                  setCuisineFilter(selected ? null : cat.id);
                }}
                style={styles.categoryItem}
                activeOpacity={0.8}
              >
                <View style={[styles.categoryVisualWrap, CATEGORY_VISUAL_CONTAINER_STYLE]}>
                  <Image
                    source={cat.icon}
                    resizeMode="contain"
                    style={CATEGORY_VISUAL_IMAGE_STYLE}
                  />
                </View>
                <Text
                  variant="captionSmall"
                  weight={selected ? "semibold" : "medium"}
                  numberOfLines={1}
                  style={{
                    color: selected ? tokens.colors.primary : tokens.colors.text,
                    marginTop: 4,
                  }}
                >
                  {label}
                </Text>
                <View
                  style={[
                    styles.categoryUnderline,
                    {
                      backgroundColor: selected
                        ? tokens.colors.primary
                        : "transparent",
                    },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Unclipped horizontal filter chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          <Chip
            label={t("food.filterOpen")}
            selected={activeChips.has("open")}
            onPress={() => toggleChip("open")}
          />
          <Chip
            label={t("food.filterFastest")}
            selected={activeChips.has("fastest")}
            onPress={() => toggleChip("fastest")}
          />
          <Chip
            label={t("food.filterFreeDelivery")}
            selected={activeChips.has("free_delivery")}
            onPress={() => toggleChip("free_delivery")}
          />
          <Chip
            label={t("food.filterRating4")}
            selected={activeChips.has("rating_4")}
            onPress={() => toggleChip("rating_4")}
          />
        </ScrollView>

        {/* Instant dish search results when typing */}
        {searchQuery.trim().length >= 2 ? (
          <View style={styles.sectionBlock}>
            <View style={styles.searchHeaderRow}>
              <SectionHeader title={t("food.instantDishes")} />
              {searchingDishes ? (
                <ActivityIndicator size="small" color={tokens.colors.primary} />
              ) : null}
            </View>
            {dishResults.length > 0 ? (
              <View style={styles.dishList}>
                {dishResults.map((dish) => (
                  <TapScale
                    key={`${dish.merchantId}-${dish.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={dish.name}
                    onPress={() => {
                      selectionHaptic();
                      router.push(`/store/${dish.merchantId}?item=${dish.id}` as never);
                    }}
                    style={[
                      styles.dishRow,
                      {
                        backgroundColor: tokens.colors.surface,
                        borderColor: tokens.colors.border,
                      },
                    ]}
                  >
                    {dish.imageUrl ? (
                      <Image
                        source={{ uri: dish.imageUrl }}
                        resizeMode="cover"
                        style={styles.dishThumb}
                      />
                    ) : (
                      <View
                        style={[
                          styles.dishThumbFallback,
                          { backgroundColor: tokens.colors.surfaceMuted },
                        ]}
                      >
                        <Ionicons
                          name="restaurant-outline"
                          size={20}
                          color={tokens.colors.textMuted}
                        />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text
                        variant="label"
                        weight="semibold"
                        numberOfLines={1}
                        style={{ color: tokens.colors.text }}
                      >
                        {dish.name}
                      </Text>
                      <Text
                        variant="captionSmall"
                        numberOfLines={1}
                        style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                      >
                        {dish.merchantName}
                      </Text>
                    </View>
                    <Text
                      variant="label"
                      weight="bold"
                      tabular
                      style={{ color: tokens.colors.primary }}
                    >
                      {formatAmd(dish.priceAmd)}
                    </Text>
                  </TapScale>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Order again (only renders when order history exists) */}
        {showCuratedRails ? <OrderAgainShelf vertical="restaurants" /> : null}

        {loading ? (
          <View style={{ marginTop: 16 }}>
            <StoreListSkeleton count={3} />
          </View>
        ) : error ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title={t("food.loadRestaurantsFailed")}
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadCatalog()}
            />
          </View>
        ) : visibleRestaurants.length === 0 && dishResults.length === 0 ? (
          <View style={{ marginTop: 24 }}>
            <EmptyState
              icon="restaurant-outline"
              title={t("food.noRestaurantsTitle")}
              description={t("food.noRestaurantsHint")}
              action={
                <SecondaryButton
                  label={t("food.resetFilters")}
                  onPress={() => {
                    setCuisineFilter(null);
                    setActiveChips(new Set());
                    setSearchQuery("");
                  }}
                />
              }
            />
          </View>
        ) : (
          <>
            {showCuratedRails && popularStores.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader title={t("food.popularNearYou")} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalRail}
                >
                  {popularStores.map((store) => (
                    <View key={`pop-${store.id}`} style={styles.railCardWrap}>
                      <StoreCard
                        store={store}
                        isFavorite={favorites.has(store.id)}
                        onToggleFavorite={toggleFavorite}
                        onPress={openStore}
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {showCuratedRails && fastStores.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader title={t("home.fastDelivery")} />
                <View style={styles.gridStack}>
                  {chunkPairs(fastStores).map((pair, idx) => (
                    <View key={`fast-row-${idx}`} style={styles.gridRow}>
                      {pair.map((store) => (
                        <StoreCard
                          key={`fast-${store.id}`}
                          variant="grid"
                          store={store}
                          isFavorite={favorites.has(store.id)}
                          onToggleFavorite={toggleFavorite}
                          onPress={openStore}
                        />
                      ))}
                      {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {showCuratedRails && promoStores.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader title={t("food.promotions")} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalRail}
                >
                  {promoStores.map((store) => (
                    <View key={`promo-${store.id}`} style={styles.railCardWrap}>
                      <StoreCard
                        store={store}
                        isFavorite={favorites.has(store.id)}
                        onToggleFavorite={toggleFavorite}
                        onPress={openStore}
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {visibleRestaurants.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader
                  title={
                    searchQuery.trim().length >= 2
                      ? t("food.instantStores")
                      : t("food.allStores")
                  }
                />
                <View style={styles.gridStack}>
                  {chunkPairs(visibleRestaurants).map((pair, idx) => (
                    <View key={`rest-row-${idx}`} style={styles.gridRow}>
                      {pair.map((store) => (
                        <StoreCard
                          key={store.id}
                          variant="grid"
                          store={store}
                          isFavorite={favorites.has(store.id)}
                          onToggleFavorite={toggleFavorite}
                          onPress={openStore}
                        />
                      ))}
                      {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  floatingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  headerAddressBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9999,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 36,
  },
  categoryRail: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 14,
  },
  categoryItem: {
    alignItems: "center",
    width: 72,
  },
  categoryVisualWrap: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryUnderline: {
    width: 28,
    height: 2.5,
    borderRadius: 2,
    marginTop: 4,
  },
  filterChipsRow: {
    paddingVertical: 10,
    gap: 8,
  },
  sectionBlock: {
    marginTop: 16,
  },
  horizontalRail: {
    gap: 12,
    paddingRight: 8,
  },
  railCardWrap: {
    width: 286,
  },
  gridStack: {
    gap: 12,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
  searchHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dishList: {
    gap: 8,
    marginBottom: 8,
  },
  dishRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  dishThumb: {
    width: 52,
    height: 52,
    borderRadius: 10,
  },
  dishThumbFallback: {
    width: 52,
    height: 52,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
