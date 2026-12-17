import {
  AppText as Text,
  EmptyState,
  ErrorState,
  HubBottomNav,
  SearchBar,
  SecondaryButton,
  SectionHeader,
} from "@/components/ui";
import {
  CommerceOfflineBanner,
  StoreListSkeleton,
} from "@/components/commerce/Skeletons";
import { MarketplaceCategoryStrip } from "@/components/commerce/MarketplaceCategoryStrip";
import { StoreCard } from "@/components/commerce/StoreCard";
import { ServicePromoCarousel } from "@/components/commerce/ServicePromoCarousel";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { SHOP_VERTICALS } from "@/constants/shopCatalog";
import { sortStoresByDistance } from "@/constants/storeProximity";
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
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppState,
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
          { fresh: isRefresh },
        );
        const filtered = applySponsoredConfig(
          catalog.restaurants.filter(
            (r) =>
              Boolean(r.retailCategory) &&
              !["grocery", "pharmacy", "beauty"].includes(
                r.retailCategory ?? "",
              ),
          ),
        );
        setShops(
          sortStoresByDistance(filtered, deliveryPlace?.location),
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
    [deliveryPlace, language, liveOriginLabel, t],
  );

  useFocusEffect(
    useCallback(() => {
      void loadShops(true);
    }, [loadShops]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadShops(true);
    });
    return () => subscription.remove();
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
  const categoryItems = useMemo(
    () =>
      allVerticals.map((vertical) => ({
        id: vertical.id,
        label: vertical.label,
        artwork: vertical.icon,
      })),
    [allVerticals],
  );

  const addressLabel =
    deliveryPlace?.description?.trim() ||
    liveOriginLabel ||
    "Your area";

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
            tintColor={tokens.colors.textMuted}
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
            color={tokens.colors.textMuted}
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
        <ServicePromoCarousel service="SHOP" />

        {!searchQuery.trim() ? (
          <MarketplaceCategoryStrip
            items={categoryItems}
            selectedId={null}
            onSelect={(id) => {
              selectionHaptic();
              if (id === "pharmacy") {
                router.push("/services/pharmacy");
              } else {
                router.push(`/services/shops/${id}`);
              }
            }}
          />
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
      <HubBottomNav active="shops" />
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
});
