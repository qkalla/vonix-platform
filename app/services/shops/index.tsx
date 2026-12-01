import {
  AppText as Text,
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
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { SHOP_VERTICALS } from "@/constants/shopCatalog";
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

export default function ShopsScreen() {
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
  const [shops, setShops] = useState<FoodRestaurant[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");

  const loadShops = useCallback(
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
          catalog.restaurants.filter(
            (r) =>
              Boolean(r.retailCategory) &&
              r.retailCategory !== "grocery",
          ),
        );
        setShops(
          sortStoresByArea(
            filtered,
            deliveryPlace?.location,
            deliveryPlace?.description || liveOriginLabel,
          ),
        );
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not load shops.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [language],
  );

  useEffect(() => {
    void loadShops();
  }, [loadShops]);

  const visibleShops = useMemo(() => {
    if (searchQuery.trim().length < 2) return shops;
    const q = searchQuery.trim().toLowerCase();
    return shops.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.cuisineTags ?? []).some((tag) => tag.toLowerCase().includes(q)),
    );
  }, [shops, searchQuery]);

  const allVerticals = useMemo(() => SHOP_VERTICALS, []);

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
      <ScreenHeader title={t("food.shopsTitle")} buttonMode="back" />

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadShops(true);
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
          accessibilityLabel={t("food.searchShops")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchShops")}
          onClear={() => setSearchQuery("")}
          style={{ marginTop: 12 }}
        />

        {/* All 15 Shop Verticals (Bolt-style 2-column category grid) */}
        {!searchQuery.trim() ? (
          <View style={styles.verticalGrid}>
            {allVerticals.map((vertical) => (
              <TapScale
                key={vertical.id}
                accessibilityRole="button"
                accessibilityLabel={vertical.label}
                onPress={() => {
                  selectionHaptic();
                  if (vertical.id === "pharmacy") {
                    router.push("/services/pharmacy");
                  } else {
                    router.push(`/services/shops/${vertical.id}`);
                  }
                }}
                style={[
                  styles.verticalTile,
                  {
                    backgroundColor: tokens.colors.surfaceMuted,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <View style={styles.verticalTopRow}>
                  {vertical.icon ? (
                    <Image
                      source={vertical.icon}
                      resizeMode="contain"
                      style={styles.verticalArt}
                    />
                  ) : (
                    <View
                      style={[
                        styles.verticalIconCircle,
                        { backgroundColor: tokens.colors.primarySoft },
                      ]}
                    >
                      <Ionicons
                        name={vertical.iconName ?? "bag-outline"}
                        size={22}
                        color={tokens.colors.primary}
                      />
                    </View>
                  )}
                  <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={tokens.colors.textSubtle}
                  />
                </View>
                <Text
                  variant="label"
                  weight="semibold"
                  numberOfLines={1}
                  style={{ color: tokens.colors.text, marginTop: 10 }}
                >
                  {vertical.label}
                </Text>
                <Text
                  variant="captionSmall"
                  numberOfLines={1}
                  style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                >
                  {vertical.subcategories
                    .slice(0, 2)
                    .map((s) => s.label)
                    .join(" · ")}
                </Text>
              </TapScale>
            ))}
          </View>
        ) : null}

        {!searchQuery.trim() ? <OrderAgainShelf vertical="magasins" /> : null}

        <View style={{ marginTop: 16 }}>
          <SectionHeader title={t("food.storesNearYou")} />
          {loading ? (
            <StoreListSkeleton count={3} />
          ) : error ? (
            <ErrorState
              title="Could not load shops"
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadShops()}
            />
          ) : visibleShops.length === 0 ? (
            <EmptyState
              icon="storefront-outline"
              title="No shops found"
              description="Try a different search term."
              action={
                <SecondaryButton
                  label="Clear search"
                  onPress={() => setSearchQuery("")}
                />
              }
            />
          ) : (
            visibleShops.map((shop) => (
              <StoreCard
                key={shop.id}
                store={shop}
                isFavorite={favorites.has(shop.id)}
                onToggleFavorite={(id) =>
                  setFavorites((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onPress={(store) => router.push(`/store/${store.id}`)}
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
  verticalGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 16,
  },
  verticalTile: {
    width: "48.4%",
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  verticalTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  verticalIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  verticalArt: {
    width: 40,
    height: 40,
  },
});
