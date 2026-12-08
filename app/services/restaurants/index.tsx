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
import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import { CommerceOfflineBanner, StoreListSkeleton } from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { useTokens } from "@/components/ui/useTokens";
import { sortStoresByDistance } from "@/constants/storeProximity";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import {
  fetchActiveAnnouncements,
  type LiveAnnouncement,
} from "@/services/announcements";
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
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  FOOD_FLUENT_CATEGORIES,
  fluentLabelKey,
  type FluentCategory,
} from "@/constants/fluentCategories";
import { useSelector } from "react-redux";

type FoodFilterChip = "open" | "fastest" | "free_delivery" | "offers";

type CuisineCategory = {
  id: string;
  labelKey: string;
  keywords: string[];
  icon: FluentCategory["icon"];
};

const CUISINE_CATEGORIES: readonly CuisineCategory[] =
  FOOD_FLUENT_CATEGORIES.map((cat) => ({
    id: cat.id,
    labelKey: fluentLabelKey("food", cat.id),
    keywords: cat.keywords,
    icon: cat.icon,
  }));

function dedupeAddressLabel(raw: string): string {
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
      unique.push(part);
    }
  }
  return unique.join(", ");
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
  const insets = useSafeAreaInsets();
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
  const [promoBanners, setPromoBanners] = useState<LiveAnnouncement[]>([]);
  const [cuisineFilter, setCuisineFilter] = useState<string | null>(
    cuisine ?? null,
  );
  const [cuisineSheetVisible, setCuisineSheetVisible] = useState(false);
  const [draftCuisineFilter, setDraftCuisineFilter] = useState<string | null>(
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
        const [catalog, announcements, foodHeader] = await Promise.all([
          getCuratedRestaurants(language, undefined, deliveryPlace?.location, {
            fresh: isRefresh,
          }),
          fetchActiveAnnouncements(language),
          fetchActiveAnnouncements(language, "FOOD_HEADER", "RESTAURANT"),
        ]);
        setPromoBanners(
          [...foodHeader, ...announcements]
            .filter(
              (announcement, index, list) =>
                list.findIndex((candidate) => candidate.id === announcement.id) ===
                  index &&
                (announcement.placement === "FOOD_HEADER" ||
                  announcement.placement === "VERTICAL_PROMO_STRIP") &&
                Boolean(announcement.imageUrl?.trim()) &&
                (announcement.service === null ||
                  announcement.service === "ALL" ||
                  announcement.service === "RESTAURANT"),
            ),
        );
        const filtered = applySponsoredConfig(
          catalog.restaurants.filter((r) => r.category === "restaurant"),
        );
        setRestaurants(
          sortStoresByDistance(filtered, deliveryPlace?.location),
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

  useFocusEffect(
    useCallback(() => {
      void loadCatalog(true);
    }, [loadCatalog]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadCatalog(true);
    });
    return () => subscription.remove();
  }, [loadCatalog]);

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
      list = list.filter((r) => r.isOpen === true);
    }
    if (activeChips.has("free_delivery")) {
      list = list.filter((r) => r.deliveryFeeAmd === 0);
    }
    if (activeChips.has("offers")) {
      list = list.filter((r) => Boolean(r.promoBadge) || r.deliveryFeeAmd === 0);
    }
    if (activeChips.has("fastest")) {
      list.sort(
        (a, b) =>
          (a.deliveryMinutes ?? Number.MAX_SAFE_INTEGER) -
          (b.deliveryMinutes ?? Number.MAX_SAFE_INTEGER),
      );
    }
    return list;
  }, [restaurants, searchQuery, cuisineFilter, activeChips]);

  const availableCuisineCategories = useMemo(
    () =>
      CUISINE_CATEGORIES.filter((category) =>
        restaurants.some((restaurant) =>
          storeMatchesCategory(restaurant, category),
        ),
      ),
    [restaurants],
  );

  const fastStores = useMemo(
    () =>
      visibleRestaurants
        .filter(
          (r) =>
            r.isOpen === true &&
            typeof r.deliveryMinutes === "number" &&
            r.deliveryMinutes > 0 &&
            r.deliveryMinutes <= 20,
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

  const rawAddress =
    deliveryPlace?.description?.trim() ||
    (liveOriginResolved ? liveOriginLabel : "Your area");
  const addressLabel = dedupeAddressLabel(rawAddress) || "Your area";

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

      {/* Floating safe-area header with interactive delivery address selector */}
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

        {/* Bold editorial screen title */}
        <Text
          variant="screenTitle"
          weight="bold"
          style={[styles.heroHeading, { color: tokens.colors.text }]}
        >
          {t("mealsHub.restaurants")}
        </Text>

        {/* Search bar */}
        <SearchBar
          accessibilityLabel={t("food.searchRestaurants")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchRestaurants")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 10 }}
        />

        {/* Top vibrant promo story cards */}
        <AnnouncementBannerStrip announcements={promoBanners} />
        <MarketplacePromos vertical="restaurants" />

        {/* Full horizontal 3D category rail with single-line labels */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: !cuisineFilter }}
            onPress={() => {
              selectionHaptic();
              setCuisineFilter(null);
            }}
            style={[
              styles.categoryTile,
              darkMode && styles.categoryTileDark,
              !cuisineFilter && styles.categoryTileSelected,
              darkMode && !cuisineFilter && styles.categoryTileSelectedDark,
              {
                backgroundColor: !cuisineFilter
                  ? tokens.colors.primarySoft
                  : tokens.colors.surfaceMuted,
                borderColor: !cuisineFilter
                  ? tokens.colors.blue
                  : tokens.colors.border,
                borderWidth: 1,
              },
            ]}
          >
            <Image
              accessible={false}
              source={require("@/assets/3d/categories/hub_restaurants.png")}
              resizeMode="contain"
              style={styles.categoryImage}
            />
            <Text
              numberOfLines={2}
              style={[
                styles.categoryLabel,
                { color: tokens.colors.textMuted },
                !cuisineFilter && styles.categoryLabelSelected,
                !cuisineFilter && { color: tokens.colors.blue },
              ]}
            >
              {t("food.cat.all")}
            </Text>
          </TouchableOpacity>
          {availableCuisineCategories.map((cat) => {
            const selected = cuisineFilter === cat.id;
            const label = t(cat.labelKey);
            return (
              <TouchableOpacity
                key={cat.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  selectionHaptic();
                  setCuisineFilter(selected ? null : cat.id);
                }}
                style={[
                  styles.categoryTile,
                  darkMode && styles.categoryTileDark,
                  selected && styles.categoryTileSelected,
                  darkMode && selected && styles.categoryTileSelectedDark,
                  {
                    backgroundColor: selected
                      ? tokens.colors.primarySoft
                      : tokens.colors.surfaceMuted,
                    borderColor: selected
                      ? tokens.colors.blue
                      : tokens.colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Image
                  accessible={false}
                  source={cat.icon}
                  resizeMode="contain"
                  style={styles.categoryImage}
                />
                <Text
                  numberOfLines={2}
                  style={[
                    styles.categoryLabel,
                    { color: tokens.colors.textMuted },
                    selected && styles.categoryLabelSelected,
                    selected && { color: tokens.colors.blue },
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="More cuisines and dishes"
            onPress={() => {
              selectionHaptic();
              setDraftCuisineFilter(cuisineFilter);
              setCuisineSheetVisible(true);
            }}
            style={[
              styles.categoryTile,
              styles.moreCategoryTile,
              {
                backgroundColor: tokens.colors.surfaceMuted,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <Ionicons name="add" size={28} color={tokens.colors.blue} />
            <Text
              numberOfLines={1}
              style={[styles.categoryLabel, { color: tokens.colors.text }]}
            >
              More
            </Text>
          </TouchableOpacity>
        </ScrollView>

        <Modal
          animationType="slide"
          transparent
          visible={cuisineSheetVisible}
          onRequestClose={() => setCuisineSheetVisible(false)}
        >
          <View style={styles.cuisineModalRoot}>
            <TouchableOpacity
              accessibilityLabel={t("booking.cancel")}
              accessibilityRole="button"
              activeOpacity={1}
              onPress={() => setCuisineSheetVisible(false)}
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: tokens.colors.scrim },
              ]}
            />
            <View
              style={[
                styles.cuisineSheet,
                {
                  backgroundColor: tokens.colors.surface,
                  borderColor: tokens.colors.border,
                  paddingBottom: Math.max(insets.bottom, 16) + 12,
                },
              ]}
            >
              <View
                style={[
                  styles.cuisineSheetHandle,
                  { backgroundColor: tokens.colors.border },
                ]}
              />
              <View style={styles.cuisineSheetHeading}>
                <View style={styles.cuisineSheetHeadingCopy}>
                  <Text
                    weight="bold"
                    style={[
                      styles.cuisineSheetTitle,
                      { color: tokens.colors.text },
                    ]}
                  >
                    Cuisines &amp; Dishes
                  </Text>
                  <Text
                    variant="caption"
                    style={{ color: tokens.colors.textMuted }}
                  >
                    Choose a category to refine nearby restaurants
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityLabel={t("booking.cancel")}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => setCuisineSheetVisible(false)}
                  style={styles.cuisineCloseButton}
                >
                  <Ionicons
                    name="close"
                    size={21}
                    color={tokens.colors.text}
                  />
                </TouchableOpacity>
              </View>
              <ScrollView
                contentContainerStyle={styles.cuisineGrid}
                showsVerticalScrollIndicator={false}
              >
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ selected: draftCuisineFilter === null }}
                  onPress={() => setDraftCuisineFilter(null)}
                  style={[
                    styles.cuisineGridTile,
                    {
                      backgroundColor:
                        draftCuisineFilter === null
                          ? tokens.colors.primarySoft
                          : tokens.colors.surfaceMuted,
                      borderColor:
                        draftCuisineFilter === null
                          ? tokens.colors.blue
                          : tokens.colors.border,
                    },
                  ]}
                >
                  <Image
                    accessible={false}
                    source={require("@/assets/3d/categories/hub_restaurants.png")}
                    resizeMode="contain"
                    style={styles.cuisineGridImage}
                  />
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.cuisineGridLabel,
                      { color: tokens.colors.text },
                    ]}
                  >
                    {t("food.cat.all")}
                  </Text>
                </TouchableOpacity>
                {FOOD_FLUENT_CATEGORIES.map((category) => {
                  const selected = draftCuisineFilter === category.id;
                  return (
                    <TouchableOpacity
                      key={category.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setDraftCuisineFilter(category.id)}
                      style={[
                        styles.cuisineGridTile,
                        {
                          backgroundColor: selected
                            ? tokens.colors.primarySoft
                            : tokens.colors.surfaceMuted,
                          borderColor: selected
                            ? tokens.colors.blue
                            : tokens.colors.border,
                        },
                      ]}
                    >
                      <Image
                        accessible={false}
                        source={category.icon}
                        resizeMode="contain"
                        style={styles.cuisineGridImage}
                      />
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.cuisineGridLabel,
                          { color: tokens.colors.text },
                        ]}
                      >
                        {t(fluentLabelKey("food", category.id))}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setCuisineFilter(draftCuisineFilter);
                  setCuisineSheetVisible(false);
                }}
                style={[
                  styles.cuisineApplyButton,
                  { backgroundColor: tokens.colors.blue },
                ]}
              >
                <Text
                  weight="semibold"
                  style={{ color: tokens.colors.onPrimary }}
                >
                  Apply
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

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
            label={t("food.filterOffers")}
            selected={activeChips.has("offers")}
            onPress={() => toggleChip("offers")}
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
              title={
                cuisineFilter
                  ? t("food.noCategoryStores")
                  : t("food.noRestaurantsTitle")
              }
              description={t("food.noRestaurantsHint")}
              action={
                <SecondaryButton
                  label={
                    cuisineFilter
                      ? t("food.showAllStores")
                      : t("food.resetFilters")
                  }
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
            {showCuratedRails && fastStores.length > 0 ? (
              <View style={styles.sectionBlock}>
                <SectionHeader title={t("home.fastDelivery")} />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalRail}
                >
                  {fastStores.map((store) => (
                    <StoreCard
                      key={`fast-${store.id}`}
                      variant="rail"
                      store={store}
                      isFavorite={favorites.has(store.id)}
                      onToggleFavorite={toggleFavorite}
                      onPress={openStore}
                    />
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
                  {visibleRestaurants.map((store) => (
                    <StoreCard
                      key={store.id}
                      variant="full"
                      store={store}
                      isFavorite={favorites.has(store.id)}
                      onToggleFavorite={toggleFavorite}
                      onPress={openStore}
                    />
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
  heroHeading: {
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.6,
    marginTop: 12,
  },
  horizontalRail: {
    gap: 12,
    paddingRight: 8,
  },
  categoryRail: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 8,
  },
  categoryTile: {
    width: 92,
    height: 96,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  categoryTileSelected: {
    borderWidth: 1,
  },
  categoryImage: { width: 54, height: 54 },
  categoryLabel: {
    width: "100%",
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 13,
  },
  categoryLabelSelected: {
    fontWeight: "700",
  },
  categoryTileDark: {},
  categoryTileSelectedDark: {},
  moreCategoryTile: {
    borderWidth: 1,
  },
  cuisineModalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  cuisineSheet: {
    maxHeight: "84%",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingHorizontal: 18,
  },
  cuisineSheetHandle: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 16,
  },
  cuisineSheetHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 14,
  },
  cuisineSheetHeadingCopy: {
    flex: 1,
    gap: 3,
  },
  cuisineSheetTitle: {
    fontSize: 20,
    lineHeight: 26,
  },
  cuisineCloseButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  cuisineGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
    paddingBottom: 12,
  },
  cuisineGridTile: {
    flexBasis: "23%",
    minHeight: 100,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 14,
  },
  cuisineGridImage: {
    width: 52,
    height: 52,
  },
  cuisineGridLabel: {
    width: "100%",
    minHeight: 28,
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  cuisineApplyButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    marginTop: 10,
  },
  filterChipsRow: {
    paddingVertical: 10,
    gap: 8,
  },
  sectionBlock: {
    marginTop: 16,
  },
  gridStack: {
    gap: 18,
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
