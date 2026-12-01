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
import {
  CommerceOfflineBanner,
  StoreListSkeleton,
} from "@/components/commerce/Skeletons";
import { StoreCard } from "@/components/commerce/StoreCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { getCategoryIcon } from "@/constants/categoryIcons";
import { sortStoresByArea } from "@/constants/yerevanCatalog";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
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
  { id: "dairy", label: "Dairy", section: "Dairy" },
  { id: "vegetables", label: "Vegetables", section: "Vegetables" },
  { id: "meat", label: "Meat", section: "Meat" },
  { id: "seafood", label: "Seafood", section: "Seafood" },
  { id: "bakery", label: "Bakery", section: "Bakery" },
  { id: "beverages", label: "Beverages", section: "Beverages" },
  { id: "snacks", label: "Snacks", section: "Snacks" },
  { id: "sweets", label: "Sweets", section: "Sweets" },
  { id: "household", label: "Household", section: "Household" },
  { id: "baby", label: "Baby", section: "Baby" },
] as const;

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
          cause instanceof Error ? cause.message : "Could not load markets.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [language],
  );

  useEffect(() => {
    void loadMarkets();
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

        {/* 2-column CategoryTiles (radius 16, 56px 3D art on top, label below) */}
        {!searchQuery.trim() ? (
          <View style={styles.categoryGrid}>
            {MARKET_CATEGORIES.map((cat) => {
              const icon = getCategoryIcon(cat.id);
              return (
                <TapScale
                  key={cat.id}
                  accessibilityRole="button"
                  accessibilityLabel={cat.label}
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
                  style={[
                    styles.categoryTile,
                    {
                      backgroundColor: tokens.colors.surfaceMuted,
                      borderColor: tokens.colors.border,
                    },
                  ]}
                >
                  {icon ? (
                    <Image
                      source={icon}
                      resizeMode="contain"
                      style={styles.categoryArt}
                    />
                  ) : null}
                  <Text
                    variant="label"
                    weight="semibold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text, marginTop: 8 }}
                  >
                    {cat.label}
                  </Text>
                </TapScale>
              );
            })}
          </View>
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
              label="Open now"
              selected={filterMode === "open"}
              onPress={() =>
                setFilterMode(filterMode === "open" ? "all" : "open")
              }
            />
          </ScrollView>
          <SectionHeader title={t("food.storesNearYou")} />
          {loading ? (
            <StoreListSkeleton count={2} />
          ) : error ? (
            <ErrorState
              title="Could not load markets"
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadMarkets()}
            />
          ) : visibleMarkets.length === 0 ? (
            <EmptyState
              icon="basket-outline"
              title="No markets found"
              description="Try a different search term."
              action={
                <SecondaryButton
                  label="Clear search"
                  onPress={() => setSearchQuery("")}
                />
              }
            />
          ) : (
            visibleMarkets.map((market) => (
              <StoreCard
                key={market.id}
                store={market}
                isFavorite={favorites.has(market.id)}
                onToggleFavorite={toggleFavorite}
                onPress={(store) => openMarket(store)}
              />
            ))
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
  categoryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 16,
  },
  categoryTile: {
    width: "48.4%",
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  categoryArt: {
    width: 56,
    height: 56,
  },
  storesSection: {
    marginTop: 20,
  },
});
