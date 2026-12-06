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
import {
  CommerceOfflineBanner,
  StoreListSkeleton,
} from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { ScreenHeader } from "@/components/ScreenHeader";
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
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";

const MARKET_CATEGORIES = [
  { id: "dairy", section: "Dairy", fallbackIcon: "egg-outline" as const },
  { id: "vegetables", section: "Vegetables", fallbackIcon: "leaf-outline" as const },
  { id: "meat", section: "Meat", fallbackIcon: "flame-outline" as const },
  { id: "seafood", section: "Seafood", fallbackIcon: "fish-outline" as const },
  { id: "bakery", section: "Bakery", fallbackIcon: "nutrition-outline" as const },
  { id: "beverages", section: "Beverages", fallbackIcon: "wine-outline" as const },
  { id: "snacks", section: "Snacks", fallbackIcon: "sparkles-outline" as const },
  { id: "sweets", section: "Sweets", fallbackIcon: "ice-cream-outline" as const },
  { id: "household", section: "Household", fallbackIcon: "home-outline" as const },
  { id: "baby", section: "Baby", fallbackIcon: "happy-outline" as const },
] as const;

function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }
  return rows;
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
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "free_delivery" | "open">("all");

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
            (!r.retailCategory || r.retailCategory === "grocery"),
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

  const visibleMarkets = useMemo(() => {
    let list = markets;
    if (filterMode === "free_delivery") {
      list = list.filter((m) => m.deliveryFeeAmd === 0);
    } else if (filterMode === "open") {
      list = list.filter((m) => m.isOpen !== false);
    }
    if (searchQuery.trim().length < 2) return list;
    const q = searchQuery.trim().toLowerCase();
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.cuisineTags ?? []).some((tag) => tag.toLowerCase().includes(q)),
    );
  }, [markets, searchQuery, filterMode]);

  const fastMarkets = useMemo(
    () =>
      visibleMarkets.filter(
        (m) => m.isOpen !== false && m.deliveryMinutes > 0 && m.deliveryMinutes <= 20,
      ),
    [visibleMarkets],
  );

  const openMarket = useCallback(
    (market: FoodRestaurant, section?: string) => {
      router.push(
        section
          ? (`/store/${market.id}?section=${encodeURIComponent(section)}` as never)
          : (`/store/${market.id}` as never),
      );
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
      <ScreenHeader title={t("food.marketsTitle")} buttonMode="back" />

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

        <SearchBar
          accessibilityLabel={t("food.searchMarkets")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchMarkets")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 12 }}
        />

        {/* Deals for you strip + promo claim */}
        {!searchQuery.trim() ? (
          <MarketplacePromos vertical="magasins" />
        ) : null}

        {/* Smooth horizontal category strip with single-line labels */}
        {!searchQuery.trim() ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRail}
          >
            {MARKET_CATEGORIES.map((cat) => {
              const visual = getCategoryVisual(cat.id);
              return (
                <TapScale
                  key={cat.id}
                  accessibilityRole="button"
                  accessibilityLabel={t(`market.cat.${cat.id}`)}
                  onPress={() => {
                    selectionHaptic();
                    const realSupermarket =
                      markets.find((m) =>
                        /yerevan city|sas|shirak|vanadzor|syunik|supermarket|market/i.test(
                          m.name,
                        ),
                      ) ?? markets[0];
                    if (realSupermarket) {
                      openMarket(realSupermarket, cat.section);
                    }
                  }}
                  style={styles.categoryItem}
                >
                  {visual?.source ? (
                    <View
                      style={[
                        styles.categoryVisualWrap,
                        CATEGORY_VISUAL_CONTAINER_STYLE,
                      ]}
                    >
                      <Image
                        source={visual.source}
                        resizeMode="contain"
                        style={CATEGORY_VISUAL_IMAGE_STYLE}
                      />
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.categoryFallbackCircle,
                        { backgroundColor: tokens.colors.surfaceMuted },
                      ]}
                    >
                      <Ionicons
                        name={visual?.iconName ?? cat.fallbackIcon}
                        size={26}
                        color={visual?.accentColor ?? tokens.colors.primary}
                      />
                    </View>
                  )}
                  <Text
                    variant="captionSmall"
                    weight="medium"
                    numberOfLines={1}
                    style={{
                      color: tokens.colors.text,
                      marginTop: 6,
                      textAlign: "center",
                    }}
                  >
                    {t(`market.cat.${cat.id}`)}
                  </Text>
                </TapScale>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.storesSection}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
          >
            <Chip
              label={t("retail.all")}
              selected={filterMode === "all"}
              onPress={() => setFilterMode("all")}
            />
            <Chip
              label={t("food.freeDelivery")}
              selected={filterMode === "free_delivery"}
              onPress={() =>
                setFilterMode(filterMode === "free_delivery" ? "all" : "free_delivery")
              }
            />
            <Chip
              label={t("food.openNow")}
              selected={filterMode === "open"}
              onPress={() =>
                setFilterMode(filterMode === "open" ? "all" : "open")
              }
            />
          </ScrollView>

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
              title={t("food.noMarkets")}
              description={t("food.noMarketsHint")}
              action={
                <SecondaryButton
                  label={t("common.clearSearch")}
                  onPress={() => setSearchQuery("")}
                />
              }
            />
          ) : (
            <>
              {fastMarkets.length > 0 && !searchQuery.trim() ? (
                <View style={{ marginBottom: 16 }}>
                  <SectionHeader title={t("home.fastDelivery")} />
                  <View style={styles.gridStack}>
                    {chunkPairs(fastMarkets).map((pair, idx) => (
                      <View key={`fast-row-${idx}`} style={styles.gridRow}>
                        {pair.map((market) => (
                          <StoreCard
                            key={`fast-${market.id}`}
                            variant="grid"
                            store={market}
                            isFavorite={favorites.has(market.id)}
                            onToggleFavorite={toggleFavorite}
                            onPress={(store) => openMarket(store)}
                          />
                        ))}
                        {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                      </View>
                    ))}
                  </View>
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
                        onPress={(store) => openMarket(store)}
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
    paddingBottom: 6,
    gap: 12,
  },
  categoryItem: {
    width: 78,
    alignItems: "center",
  },
  categoryVisualWrap: {
    width: 56,
    height: 56,
  },
  categoryFallbackCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  storesSection: {
    marginTop: 16,
  },
  gridStack: {
    gap: 12,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
});
