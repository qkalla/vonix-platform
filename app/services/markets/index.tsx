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
import { sortStoresByArea } from "@/constants/yerevanCatalog";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  CATEGORY_VISUAL_CONTAINER_STYLE,
  CATEGORY_VISUAL_IMAGE_STYLE,
} from "@/services/categoryVisuals";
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
import { useRouter } from "expo-router";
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

type MarketCategory = {
  id: string;
  labelKey: string;
  icon: ImageSourcePropType;
  keywords: string[];
};

const MARKET_CATEGORIES: readonly MarketCategory[] = [
  {
    id: "flowers",
    labelKey: "retail.cat.flowers",
    icon: require("@/assets/categories/market/flowers.png"),
    keywords: ["flower", "bouquet", "rose", "plant", "floral"],
  },
  {
    id: "pharmacy",
    labelKey: "market.cat.pharmacy",
    icon: require("@/assets/categories/market/pharmacy.png"),
    keywords: ["pharmacy", "pharma", "otc", "rx", "vitamins", "medicine", "health"],
  },
  {
    id: "dairy",
    labelKey: "market.cat.dairy",
    icon: require("@/assets/categories/market/dairy.png"),
    keywords: ["dairy", "supermarket", "market", "city", "sas", "grocery", "milk", "cheese"],
  },
  {
    id: "vegetables",
    labelKey: "market.cat.vegetables",
    icon: require("@/assets/categories/market/vegetables.png"),
    keywords: ["vegetable", "fruit", "produce", "fresh", "supermarket", "market", "grocery", "organic"],
  },
  {
    id: "meat",
    labelKey: "market.cat.meat",
    icon: require("@/assets/categories/market/meat.png"),
    keywords: ["meat", "poultry", "butcher", "supermarket", "market", "grocery"],
  },
  {
    id: "seafood",
    labelKey: "market.cat.seafood",
    icon: require("@/assets/categories/market/seafood.png"),
    keywords: ["seafood", "fish", "supermarket", "market", "grocery"],
  },
  {
    id: "bakery",
    labelKey: "market.cat.bakery",
    icon: require("@/assets/categories/market/bakery.png"),
    keywords: ["bakery", "bread", "pastry", "supermarket", "market", "grocery"],
  },
  {
    id: "beverages",
    labelKey: "market.cat.beverages",
    icon: require("@/assets/categories/market/beverages.png"),
    keywords: ["beverage", "drink", "water", "juice", "supermarket", "market", "grocery"],
  },
  {
    id: "sweets",
    labelKey: "market.cat.sweets",
    icon: require("@/assets/categories/market/sweets.png"),
    keywords: ["sweet", "snack", "chocolate", "candy", "supermarket", "market", "grocery"],
  },
  {
    id: "household",
    labelKey: "market.cat.household",
    icon: require("@/assets/categories/market/household.png"),
    keywords: ["household", "home", "clean", "supermarket", "market", "grocery"],
  },
  {
    id: "baby",
    labelKey: "market.cat.baby",
    icon: require("@/assets/categories/market/baby.png"),
    keywords: ["baby", "kids", "diaper", "supermarket", "market", "grocery", "pharmacy"],
  },
];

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

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }
  return rows;
}

function marketMatchesCategory(store: FoodRestaurant, cat: MarketCategory): boolean {
  if (cat.id === "pharmacy" || cat.id === "flowers") {
    return (
      store.retailCategory === cat.id ||
      cat.keywords.some((kw) =>
        [store.name, ...(store.cuisineTags ?? []), store.retailCategory ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(kw),
      )
    );
  }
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
                a.placement === "MARKET_HEADER" ||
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
        const catalog = await getCuratedRestaurants(
          language,
          undefined,
          deliveryPlace?.location,
        );
        const filtered = catalog.restaurants.filter(
          (r) =>
            r.category === "grocery" &&
            (!r.retailCategory ||
              r.retailCategory === "grocery" ||
              r.retailCategory === "pharmacy" ||
              r.retailCategory === "flowers"),
        );
        setMarkets(
          sortStoresByArea(
            filtered,
            deliveryPlace?.location,
            deliveryPlace?.description || liveOriginLabel,
          ),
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

  useEffect(() => {
    void Promise.resolve().then(() => loadMarkets());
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
      list = list.filter((m) => m.isOpen !== false);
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
      list.sort((a, b) => (a.deliveryMinutes || 30) - (b.deliveryMinutes || 30));
    }
    return list;
  }, [markets, selectedCategory, activeChips, searchQuery]);

  const popularMarkets = useMemo(
    () =>
      visibleMarkets
        .filter((m) => m.isOpen !== false)
        .slice(0, 8),
    [visibleMarkets],
  );

  const fastMarkets = useMemo(
    () =>
      visibleMarkets.filter(
        (m) => m.isOpen !== false && m.deliveryMinutes > 0 && m.deliveryMinutes <= 20,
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
    liveOriginLabel ||
    "Yerevan";
  const addressLabel = dedupeAddressLabel(rawAddress) || "Yerevan";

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
        {showCuratedRails ? (
          <MarketplacePromos
            vertical="magasins"
            onQuickFilter={(filter) => toggleChip(filter)}
          />
        ) : null}

        {/* Smooth horizontal 3D category strip with single-line labels */}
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
              setSelectedCategory(null);
            }}
            style={styles.categoryItem}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.allCircle,
                {
                  backgroundColor: !selectedCategory
                    ? tokens.colors.primarySoft
                    : tokens.colors.surfaceMuted,
                },
              ]}
            >
              <Ionicons
                name="grid-outline"
                size={26}
                color={!selectedCategory ? tokens.colors.primary : tokens.colors.textMuted}
              />
            </View>
            <Text
              variant="captionSmall"
              weight={!selectedCategory ? "semibold" : "medium"}
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{
                color: !selectedCategory ? tokens.colors.primary : tokens.colors.text,
                marginTop: 6,
              }}
            >
              {t("food.cat.all")}
            </Text>
            <View
              style={[
                styles.categoryUnderline,
                {
                  backgroundColor: !selectedCategory
                    ? tokens.colors.primary
                    : "transparent",
                },
              ]}
            />
          </TouchableOpacity>

          {MARKET_CATEGORIES.map((cat) => {
            const selected = selectedCategory === cat.id;
            const label = t(cat.labelKey);
            return (
              <TouchableOpacity
                key={cat.id}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => {
                  selectionHaptic();
                  setSelectedCategory(selected ? null : cat.id);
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
                  ellipsizeMode="tail"
                  style={{
                    color: selected ? tokens.colors.primary : tokens.colors.text,
                    marginTop: 6,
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
                        <Text
                          variant="captionSmall"
                          numberOfLines={1}
                          style={{ color: tokens.colors.textMuted, fontSize: 11 }}
                        >
                          {`${market.deliveryMinutes || 25} min`}
                        </Text>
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
                {chunkPairs(visibleMarkets).map((pair, idx) => (
                  <View key={`market-row-${idx}`} style={styles.gridRow}>
                    {pair.map((market) => (
                      <StoreCard
                        key={market.id}
                        variant="grid"
                        store={market}
                        isFavorite={favorites.has(market.id)}
                        onToggleFavorite={toggleFavorite}
                        onPress={openMarket}
                      />
                    ))}
                    {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                  </View>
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
    gap: 12,
  },
  categoryItem: {
    width: 82,
    alignItems: "center",
  },
  allCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryVisualWrap: {
    width: 56,
    height: 56,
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
  storesSection: {
    marginTop: 8,
  },
  gridStack: {
    gap: 12,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
});
