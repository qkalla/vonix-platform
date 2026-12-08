import {
  AppText as Text,
  Chip,
  EmptyState,
  ErrorState,
  SearchBar,
  SecondaryButton,
  SectionHeader,
} from "@/components/ui";
import { MarketplacePromos } from "@/components/commerce/MarketplacePromos";
import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import {
  fetchActiveAnnouncements,
  type LiveAnnouncement,
} from "@/services/announcements";
import {
  CommerceOfflineBanner,
  StoreListSkeleton,
} from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { StoreLogo } from "@/components/commerce/StoreMedia";
import { useTokens } from "@/components/ui/useTokens";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import {
  getVonixPointsSummary,
  type VonixPointsSummary,
} from "@/services/vonixApi";
import { sortStoresByDistance } from "@/constants/storeProximity";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { ensureRemoteConfig, syncAppConfigFromBackend } from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { selectDestination } from "@/store/vonixSlices";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppState,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  MARKET_FLUENT_CATEGORIES,
  fluentLabelKey,
  type FluentCategory,
} from "@/constants/fluentCategories";
import { useSelector } from "react-redux";
import {
  isGroceryMarketCategory,
  isGroceryMarketStore,
} from "@/services/marketVerticals";

type MarketCategory = {
  id: string;
  labelKey: string;
  keywords: string[];
  icon: FluentCategory["icon"];
};

const MARKET_CATEGORIES: readonly MarketCategory[] =
  MARKET_FLUENT_CATEGORIES.filter((category) =>
    isGroceryMarketCategory(category.id),
  ).map((cat) => ({
    id: cat.id,
    labelKey: fluentLabelKey("market", cat.id),
    keywords: cat.keywords,
    icon: cat.icon,
  }));

type MarketFilterChip = "open" | "fastest" | "free_delivery" | "offers";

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

function marketMatchesCategory(store: FoodRestaurant, cat: MarketCategory): boolean {
  const haystack = [
    store.name,
    ...(store.cuisineTags ?? []),
    store.retailCategory ?? "",
    store.town,
  ]
    .join(" ")
    .toLowerCase();
  return cat.keywords.some((kw) => haystack.includes(kw));
}

export default function MarketsScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const {
    origin: liveOrigin,
    label: liveOriginLabel,
    isResolved: liveOriginResolved,
  } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markets, setMarkets] = useState<FoodRestaurant[]>([]);
  const [promoBanners, setPromoBanners] = useState<LiveAnnouncement[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [activeChips, setActiveChips] = useState<Set<MarketFilterChip>>(new Set());
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const auth = useAuthState();
  const [pointsSummary, setPointsSummary] = useState<VonixPointsSummary | null>(null);
  const [headerBanners, setHeaderBanners] = useState<LiveAnnouncement[]>([]);

  useEffect(() => {
    let active = true;
    void fetchActiveAnnouncements(language, "MARKET_HEADER")
      .then((list) => {
        if (active) {
          setHeaderBanners(
            list.filter(
              (a) =>
                (a.placement === "MARKET_HEADER" ||
                  (a.placement == null && a.type === "BANNER")) &&
                (a.service === null ||
                  a.service === "ALL" ||
                  ["GROCERY", "PHARMACY", "SHOP", "BEAUTY"].includes(a.service)),
            ),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [language]);

  useEffect(() => {
    if (
      auth.status !== "signedIn" ||
      auth.isGuest ||
      auth.deactivated ||
      isExplicitlySignedOut()
    ) {
      return;
    }
    let active = true;
    void getVonixPointsSummary()
      .then((res) => {
        if (active) setPointsSummary(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [auth.deactivated, auth.isGuest, auth.status]);

  const loadMarkets = useCallback(
    async (isRefresh = false) => {
      try {
        if (!isRefresh) setLoading(true);
        setError(null);
        await ensureRemoteConfig();
        void syncAppConfigFromBackend();
        const [catalog, announcements] = await Promise.all([
          getCuratedRestaurants(language, undefined, deliveryPlace?.location, {
            fresh: isRefresh,
          }),
          fetchActiveAnnouncements(language),
        ]);
        setPromoBanners(
          announcements.filter(
            (announcement) =>
              announcement.placement === "VERTICAL_PROMO_STRIP" &&
              Boolean(announcement.imageUrl?.trim()) &&
              (announcement.service === null ||
                announcement.service === "ALL" ||
                ["GROCERY", "PHARMACY", "SHOP", "BEAUTY"].includes(
                  announcement.service,
                )),
          ),
        );
        const filtered = catalog.restaurants.filter(isGroceryMarketStore);
        setMarkets(
          sortStoresByDistance(filtered, deliveryPlace?.location),
        );
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : t("food.loadMarketsFailed"),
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
      void loadMarkets(true);
    }, [loadMarkets]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadMarkets(true);
    });
    return () => subscription.remove();
  }, [loadMarkets]);

  const toggleChip = useCallback((chip: MarketFilterChip) => {
    selectionHaptic();
    setActiveChips((prev) => {
      const next = new Set(prev);
      if (next.has(chip)) next.delete(chip);
      else next.add(chip);
      return next;
    });
  }, []);

  const visibleMarkets = useMemo(() => {
    let list = [...markets];

    if (selectedCategory) {
      const cat = MARKET_CATEGORIES.find((c) => c.id === selectedCategory);
      if (cat) {
        list = list.filter((m) => marketMatchesCategory(m, cat));
      }
    } else {
      // Default Markets view excludes standalone pharmacies unless Pharmacy category is selected
      list = list.filter((m) => !m.retailCategory || m.retailCategory === "grocery");
    }

    if (activeChips.has("open")) {
      list = list.filter((m) => m.isOpen === true);
    }
    if (activeChips.has("free_delivery")) {
      list = list.filter((m) => m.deliveryFeeAmd === 0);
    }
    if (activeChips.has("offers")) {
      list = list.filter((m) => Boolean(m.promoBadge) || m.deliveryFeeAmd === 0);
    }
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          (m.cuisineTags ?? []).some((tag) => tag.toLowerCase().includes(q)),
      );
    }
    if (activeChips.has("fastest")) {
      list.sort(
        (a, b) =>
          (a.deliveryMinutes ?? Number.MAX_SAFE_INTEGER) -
          (b.deliveryMinutes ?? Number.MAX_SAFE_INTEGER),
      );
    }
    return list;
  }, [markets, selectedCategory, activeChips, searchQuery]);

  const availableMarketCategories = useMemo(
    () =>
      MARKET_CATEGORIES.filter((category) =>
        markets.some((market) => marketMatchesCategory(market, category)),
      ),
    [markets],
  );

  const popularMarkets = useMemo(
    () =>
      visibleMarkets
        .filter((m) => m.isOpen === true)
        .slice(0, 8),
    [visibleMarkets],
  );

  const fastMarkets = useMemo(
    () =>
      visibleMarkets.filter(
        (m) =>
          m.isOpen === true &&
          typeof m.deliveryMinutes === "number" &&
          m.deliveryMinutes > 0 &&
          m.deliveryMinutes <= 20,
      ),
    [visibleMarkets],
  );

  const openMarket = useCallback(
    (market: FoodRestaurant) => {
      router.push(`/store/${market.id}` as never);
    },
    [router],
  );

  const toggleFavorite = useCallback((storeId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(storeId)) next.delete(storeId);
      else next.add(storeId);
      return next;
    });
  }, []);

  const rawAddress =
    deliveryPlace?.description?.trim() ||
    (liveOriginResolved ? liveOriginLabel : "Your area");
  const addressLabel = dedupeAddressLabel(rawAddress) || "Your area";

  const showCuratedRails =
    !selectedCategory &&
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
              void loadMarkets(true);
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
          {t("food.marketsTitle")}
        </Text>

        <SearchBar
          accessibilityLabel={t("food.searchMarkets")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchMarkets")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 10 }}
        />

        <AnnouncementBannerStrip announcements={headerBanners} />

        {/* Top vibrant promo story cards */}
        <AnnouncementBannerStrip announcements={promoBanners} />
        <MarketplacePromos vertical="magasins" />

        {/* Categories are limited to verticals represented by the live catalog. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: !selectedCategory }}
            onPress={() => {
              selectionHaptic();
              setSelectedCategory(null);
            }}
            style={[
              styles.categoryTile,
              darkMode && styles.categoryTileDark,
              !selectedCategory && styles.categoryTileSelected,
              darkMode && !selectedCategory && styles.categoryTileSelectedDark,
            ]}
          >
            <Image
              accessible={false}
              source={require("@/assets/3d/categories/hub_groceries.png")}
              resizeMode="contain"
              style={styles.categoryImage}
            />
            <Text
              numberOfLines={2}
              style={[
                styles.categoryLabel,
                { color: tokens.colors.textMuted },
                !selectedCategory && styles.categoryLabelSelected,
              ]}
            >
              {t("food.cat.all")}
            </Text>
          </TouchableOpacity>
          {availableMarketCategories.map((cat) => {
            const selected = selectedCategory === cat.id;
            const label = t(cat.labelKey);
            return (
              <TouchableOpacity
                key={cat.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  selectionHaptic();
                  setSelectedCategory(selected ? null : cat.id);
                }}
                style={[
                  styles.categoryTile,
                  darkMode && styles.categoryTileDark,
                  selected && styles.categoryTileSelected,
                  darkMode && selected && styles.categoryTileSelectedDark,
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
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Clean filter chips */}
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

        <View style={styles.storesSection}>
          {loading ? (
            <StoreListSkeleton count={2} />
          ) : error ? (
            <ErrorState
              title={t("food.loadMarketsFailed")}
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadMarkets()}
            />
          ) : visibleMarkets.length === 0 ? (
            <EmptyState
              icon="basket-outline"
              title={
                selectedCategory
                  ? t("food.noCategoryStores")
                  : t("food.noMarkets")
              }
              description={t("food.noMarketsHint")}
              action={
                <SecondaryButton
                  label={
                    selectedCategory
                      ? t("food.showAllStores")
                      : t("common.clearSearch")
                  }
                  onPress={() => {
                    setSelectedCategory(null);
                    setActiveChips(new Set());
                    setSearchQuery("");
                  }}
                />
              }
            />
          ) : (
            <>
              {/* Popular stores horizontal square logo cards */}
              {showCuratedRails && popularMarkets.length > 0 ? (
                <View style={{ marginBottom: 16 }}>
                  <SectionHeader title={t("food.popularNearYou")} />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalRail}
                  >
                    {popularMarkets.map((market) => (
                      <TouchableOpacity
                        key={`pop-brand-${market.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={market.name}
                        activeOpacity={0.85}
                        onPress={() => {
                          selectionHaptic();
                          openMarket(market);
                        }}
                        style={[
                          styles.popularBrandCard,
                          {
                            backgroundColor: tokens.colors.surface,
                            borderColor: tokens.colors.border,
                          },
                        ]}
                      >
                        {market.promoBadge ? (
                          <View
                            style={[
                              styles.brandPromoBadge,
                              { backgroundColor: tokens.colors.success },
                            ]}
                          >
                            <Text
                              variant="captionSmall"
                              weight="bold"
                              style={{ color: "#FFFFFF", fontSize: 10 }}
                            >
                              {market.promoBadge}
                            </Text>
                          </View>
                        ) : null}
                        <StoreLogo
                          name={market.name}
                          photoUrl={market.photoUrl}
                          photoAsset={market.photoAsset}
                          size={52}
                        />
                        <Text
                          variant="captionSmall"
                          weight="bold"
                          numberOfLines={1}
                          style={{ color: tokens.colors.text, marginTop: 8, textAlign: "center" }}
                        >
                          {market.name}
                        </Text>
                        {typeof market.deliveryMinutes === "number" &&
                        market.deliveryMinutes > 0 ? (
                          <Text
                            variant="captionSmall"
                            numberOfLines={1}
                            style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                          >
                            {`${market.deliveryMinutes} min`}
                          </Text>
                        ) : null}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              {/* Store Order Milestone Progress Card wired to /v1/loyalty/summary */}
              {showCuratedRails && pointsSummary?.nextMilestone ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Vonix order milestone"
                  activeOpacity={0.9}
                  onPress={() => {
                    selectionHaptic();
                    router.push("/account/points" as never);
                  }}
                  style={[
                    styles.milestoneCard,
                    {
                      backgroundColor: tokens.colors.surface,
                      borderColor: tokens.colors.primary,
                    },
                  ]}
                >
                  <View style={styles.milestoneHeader}>
                    <View style={{ flex: 1 }}>
                      <Text
                        variant="label"
                        weight="bold"
                        style={{ color: tokens.colors.text }}
                      >
                        {`${pointsSummary.nextMilestone.completedOrders}/${pointsSummary.nextMilestone.milestoneSize} orders completed`}
                      </Text>
                      <Text
                        variant="captionSmall"
                        style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                      >
                        {`${pointsSummary.nextMilestone.ordersRequired} more orders to unlock your next Vonix Points reward`}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.milestoneBadge,
                        { backgroundColor: tokens.colors.primarySoft },
                      ]}
                    >
                      <Ionicons name="sparkles" size={18} color={tokens.colors.primary} />
                    </View>
                  </View>
                  <View style={styles.segmentRow}>
                    {Array.from({
                      length: Math.min(10, pointsSummary.nextMilestone.milestoneSize),
                    }).map((_, segIdx) => {
                      const filled =
                        segIdx <
                        Math.round(
                          (pointsSummary.nextMilestone.completedOrders /
                            pointsSummary.nextMilestone.milestoneSize) *
                            Math.min(10, pointsSummary.nextMilestone.milestoneSize),
                        );
                      return (
                        <View
                          key={segIdx}
                          style={[
                            styles.segmentBar,
                            {
                              backgroundColor: filled
                                ? tokens.colors.primary
                                : tokens.colors.surfaceMuted,
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                </TouchableOpacity>
              ) : null}

              {showCuratedRails && fastMarkets.length > 0 ? (
                <View style={{ marginBottom: 16 }}>
                  <SectionHeader title={t("home.fastDelivery")} />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalRail}
                  >
                    {fastMarkets.map((market) => (
                      <StoreCard
                        key={`fast-${market.id}`}
                        variant="rail"
                        store={market}
                        isFavorite={favorites.has(market.id)}
                        onToggleFavorite={toggleFavorite}
                        onPress={openMarket}
                      />
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              <SectionHeader title={t("food.storesNearYou")} />
              <View style={styles.gridStack}>
                {visibleMarkets.map((market) => (
                  <StoreCard
                    key={market.id}
                    variant="full"
                    store={market}
                    isFavorite={favorites.has(market.id)}
                    onToggleFavorite={toggleFavorite}
                    onPress={openMarket}
                  />
                ))}
              </View>
            </>
          )}
        </View>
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
  popularBrandCard: {
    width: 110,
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    alignItems: "center",
    position: "relative",
  },
  brandPromoBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    zIndex: 2,
  },
  milestoneCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 18,
    gap: 10,
  },
  milestoneHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  milestoneBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentRow: {
    flexDirection: "row",
    gap: 4,
  },
  segmentBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  categoryRail: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 8,
  },
  categoryTile: {
    width: 86,
    height: 96,
    borderRadius: 16,
    backgroundColor: "#F5F6F8",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  categoryTileSelected: {
    borderWidth: 2,
    borderColor: "#16A34A",
    backgroundColor: "#EFFDF3",
  },
  categoryImage: { width: 54, height: 54 },
  categoryLabel: {
    maxWidth: 78,
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
    lineHeight: 14,
  },
  categoryLabelSelected: {
    color: "#16A34A",
  },
  categoryTileDark: {
    backgroundColor: "#1C1E24",
  },
  categoryTileSelectedDark: {
    backgroundColor: "#08160B",
    borderColor: "#4ADE80",
  },
  filterChipsRow: {
    paddingVertical: 10,
    gap: 8,
  },
  storesSection: {
    marginTop: 8,
  },
  gridStack: {
    gap: 18,
  },
});
