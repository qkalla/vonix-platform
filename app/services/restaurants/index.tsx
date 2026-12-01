import {
  AppText as Text,
  Chip,
  EmptyState,
  ErrorState,
  SearchBar,
  SecondaryButton,
  SectionHeader,
} from "@/components/ui";
import { CommerceOfflineBanner, StoreListSkeleton } from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { sortStoresByArea } from "@/constants/yerevanCatalog";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import {
  applySponsoredConfig,
  ensureRemoteConfig,
  syncAppConfigFromBackend,
} from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { selectDestination } from "@/store/vonixSlices";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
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
  label: string;
  icon: ImageSourcePropType;
  keywords: string[];
};

const CUISINE_CATEGORIES: readonly CuisineCategory[] = [
  {
    id: "pizza",
    label: "Pizza",
    icon: require("@/assets/categories/food/pizza.png"),
    keywords: ["pizza", "պիցցա"],
  },
  {
    id: "burgers",
    label: "Burgers",
    icon: require("@/assets/categories/food/burgers.png"),
    keywords: ["burger", "բուրգեր", "angus"],
  },
  {
    id: "shawarma",
    label: "Shawarma",
    icon: require("@/assets/categories/food/shawarma.png"),
    keywords: ["shawarma", "shaurma", "շաուրմա"],
  },
  {
    id: "kebab",
    label: "Kebab",
    icon: require("@/assets/categories/food/kebab.png"),
    keywords: ["kebab", "khorovats", "kabab", "lavash", "tavern"],
  },
  {
    id: "khachapuri",
    label: "Khachapuri",
    icon: require("@/assets/categories/food/khachapuri.png"),
    keywords: ["khachapuri", "aregak", "ponchik"],
  },
  {
    id: "chicken",
    label: "Chicken",
    icon: require("@/assets/categories/food/chicken.png"),
    keywords: ["chicken"],
  },
  {
    id: "pasta",
    label: "Pasta",
    icon: require("@/assets/categories/food/pasta.png"),
    keywords: ["pasta", "italian"],
  },
  {
    id: "steaks",
    label: "Steaks",
    icon: require("@/assets/categories/food/steaks.png"),
    keywords: ["steak", "sherep", "dolmama", "grill"],
  },
  {
    id: "wok",
    label: "Asian & Wok",
    icon: require("@/assets/categories/food/wok.png"),
    keywords: ["wok", "ramen", "sushi", "asian"],
  },
  {
    id: "cafes",
    label: "Cafés & Sweets",
    icon: require("@/assets/categories/food/cafes.png"),
    keywords: ["cafe", "coffee", "sweet", "bakery", "chocolate", "patisserie"],
  },
];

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
            : "Could not load restaurants.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [language],
  );

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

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
        (a, b) =>
          (a.deliveryMinutes || 30) - (b.deliveryMinutes || 30),
      );
    }
    return list;
  }, [restaurants, searchQuery, cuisineFilter, activeChips]);

  const popularStores = useMemo(
    () =>
      visibleRestaurants
        .filter((r) => r.isOpen !== false && r.rating >= 4.6)
        .slice(0, 3),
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
    "Armenia";

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("food.hubTitle")} buttonMode="back" />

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

        {/* Address pill */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={addressLabel}
          onPress={() => {
            selectionHaptic();
            router.push("/location-picker");
          }}
          style={[
            styles.addressPill,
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
          <Text
            variant="label"
            weight="medium"
            numberOfLines={1}
            style={{ color: tokens.colors.text, flex: 1 }}
          >
            {addressLabel}
          </Text>
          <Ionicons
            name="chevron-down"
            size={15}
            color={tokens.colors.textMuted}
          />
        </TouchableOpacity>

        {/* Search bar */}
        <SearchBar
          accessibilityLabel={t("food.searchRestaurants")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchRestaurants")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 12 }}
        />

        {/* Horizontal 64px 3D category rail */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("retail.all")}
            onPress={() => {
              selectionHaptic();
              setCuisineFilter(null);
            }}
            style={styles.categoryItem}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.categoryTile,
                { backgroundColor: tokens.colors.surfaceMuted },
              ]}
            >
              <Ionicons
                name="grid-outline"
                size={24}
                color={!cuisineFilter ? tokens.colors.primary : tokens.colors.textMuted}
              />
            </View>
            <Text
              variant="captionSmall"
              weight={!cuisineFilter ? "semibold" : "medium"}
              numberOfLines={1}
              style={{
                color: !cuisineFilter ? tokens.colors.primary : tokens.colors.text,
                marginTop: 6,
              }}
            >
              {t("retail.all")}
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
            return (
              <TouchableOpacity
                key={cat.id}
                accessibilityRole="button"
                accessibilityLabel={cat.label}
                onPress={() => {
                  selectionHaptic();
                  setCuisineFilter(selected ? null : cat.id);
                }}
                style={styles.categoryItem}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.categoryTile,
                    { backgroundColor: tokens.colors.surfaceMuted },
                  ]}
                >
                  <Image
                    source={cat.icon}
                    resizeMode="contain"
                    style={styles.categoryIcon}
                  />
                </View>
                <Text
                  variant="captionSmall"
                  weight={selected ? "semibold" : "medium"}
                  numberOfLines={1}
                  style={{
                    color: selected ? tokens.colors.primary : tokens.colors.text,
                    marginTop: 6,
                  }}
                >
                  {cat.label}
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
            label="Open now"
            selected={activeChips.has("open")}
            onPress={() => toggleChip("open")}
          />
          <Chip
            label="Fastest"
            selected={activeChips.has("fastest")}
            onPress={() => toggleChip("fastest")}
          />
          <Chip
            label="Free delivery"
            selected={activeChips.has("free_delivery")}
            onPress={() => toggleChip("free_delivery")}
          />
          <Chip
            label="4.0+"
            selected={activeChips.has("rating_4")}
            onPress={() => toggleChip("rating_4")}
          />
        </ScrollView>

        {/* Order again (only renders when order history exists) */}
        {!searchQuery.trim() ? <OrderAgainShelf vertical="restaurants" /> : null}

        {loading ? (
          <View style={{ marginTop: 16 }}>
            <StoreListSkeleton count={3} />
          </View>
        ) : error ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title="Could not load restaurants"
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadCatalog()}
            />
          </View>
        ) : visibleRestaurants.length === 0 ? (
          <View style={{ marginTop: 24 }}>
            <EmptyState
              icon="restaurant-outline"
              title="No restaurants match"
              description="Try clearing a filter or searching for another dish."
              action={
                <SecondaryButton
                  label="Reset filters"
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
            {popularStores.length > 0 && !cuisineFilter && !searchQuery.trim() ? (
              <View style={styles.sectionBlock}>
                <SectionHeader title={t("food.popularNearYou")} />
                {popularStores.map((store) => (
                  <StoreCard
                    key={`pop-${store.id}`}
                    store={store}
                    isFavorite={favorites.has(store.id)}
                    onToggleFavorite={toggleFavorite}
                    onPress={openStore}
                  />
                ))}
              </View>
            ) : null}

            <View style={styles.sectionBlock}>
              <SectionHeader title={t("food.allStores")} />
              {visibleRestaurants.map((store) => (
                <StoreCard
                  key={store.id}
                  store={store}
                  isFavorite={favorites.has(store.id)}
                  onToggleFavorite={toggleFavorite}
                  onPress={openStore}
                />
              ))}
            </View>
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
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  addressPill: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9999,
    maxWidth: "100%",
  },
  categoryRail: {
    paddingTop: 16,
    paddingBottom: 8,
    gap: 12,
  },
  categoryItem: {
    alignItems: "center",
    width: 72,
  },
  categoryTile: {
    width: 64,
    height: 64,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryIcon: {
    width: 44,
    height: 44,
  },
  categoryUnderline: {
    width: 28,
    height: 2,
    borderRadius: 1,
    marginTop: 4,
  },
  filterChipsRow: {
    paddingVertical: 10,
    gap: 8,
  },
  sectionBlock: {
    marginTop: 16,
  },
});
