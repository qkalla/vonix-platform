import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { getCuratedRestaurants, type FoodRestaurant } from "@/services/foodOrders";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import {
  applySponsoredConfig,
  ensureRemoteConfig,
  syncAppConfigFromBackend,
} from "@/services/promotions";
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { SHOP_VERTICALS, getShopVertical, type ShopVerticalId } from "@/constants/shopCatalog";

type ShopVerticalParam = ShopVerticalId | "grocery" | "all";

const isShopVertical = (value: string | null | undefined): value is ShopVerticalId =>
  Boolean(value) && Boolean(SHOP_VERTICALS.find((v) => v.id === value));

export default function ShopsScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<FoodRestaurant[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        await ensureRemoteConfig();
        void syncAppConfigFromBackend();
        const catalog = await getCuratedRestaurants(language);
        const filtered = applySponsoredConfig(
          catalog.restaurants.filter((r) => Boolean(r.retailCategory)),
        );
        setShops(filtered);
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load shops");
        setLoading(false);
      }
    })();
  }, [language]);

  const visibleShops = useMemo(() => {
    if (searchQuery.trim().length < 2) return shops;
    const q = searchQuery.toLowerCase();
    return shops.filter((s) => s.name.toLowerCase().includes(q));
  }, [shops, searchQuery]);

  const openShop = useCallback((shop: FoodRestaurant) => {
    selectionHaptic();
    router.push({
      pathname: "/services/food",
      params: { store: shop.id },
    });
  }, [router]);

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("retail.title")} buttonMode="back" />
      <View style={styles.content}>
        <View style={styles.locationRow}>
          <Ionicons name={liveOriginResolved || deliveryPlace?.description?.trim() ? "location" : "location-outline"} size={16} color={tokens.colors.blue} />
          <Text numberOfLines={1} style={styles.locationText}>{deliveryPlace?.description?.trim() || liveOriginLabel}</Text>
        </View>
        <SearchBar
          accessibilityLabel="Search shops"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search shops"
          onClear={() => setSearchQuery("")}
          style={styles.searchBar}
        />
        {SHOP_VERTICALS.length > 0 ? (
          <View style={styles.verticalRow}>
            {SHOP_VERTICALS.map((vertical) => (
              <TouchableOpacity key={vertical.id} accessibilityLabel={vertical.label} onPress={() => router.push(`/services/shops/${vertical.id}`)} style={styles.verticalItem} activeOpacity={0.8}>
                <View style={styles.verticalIconWrap}>
                  <Ionicons name={vertical.iconName ?? "storefront-outline"} size={20} color={tokens.colors.blue} />
                </View>
                <Text numberOfLines={1} style={styles.verticalLabel}>{vertical.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {!searchQuery.trim() ? <OrderAgainShelf vertical="magasins" /> : null}
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.shopGrid}
          keyboardShouldPersistTaps="handled"
        >
          {loading ? (
            <View style={styles.centerState}>
              <ActivityIndicator color={tokens.colors.blue} />
            </View>
          ) : error ? (
            <View style={styles.centerState}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : visibleShops.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.muted}>{t("retail.noPartners")}</Text>
            </View>
          ) : (
            visibleShops.map((shop: FoodRestaurant) => (
              <TouchableOpacity key={shop.id} accessibilityRole="button" onPress={() => openShop(shop)} style={styles.shopCard} activeOpacity={0.8}>
                <View style={styles.shopImageWrap}>
                  {shop.photoUrl ? (
                    <Image source={{ uri: shop.photoUrl }} resizeMode="cover" style={styles.shopImage} />
                  ) : (
                    <View style={styles.shopImageFallback}>
                      <Ionicons name="bag-handle-outline" size={28} color={tokens.colors.textMuted} />
                    </View>
                  )}
                  <View style={styles.ratingPill}>
                    <Ionicons name="star" size={12} color="#FFD700" />
                    <Text style={styles.ratingText}>{shop.rating.toFixed(1)} ★</Text>
                  </View>
                  <View style={styles.deliveryPill}>
                    <Text style={styles.deliveryText}>{shop.deliveryMinutes} min</Text>
                  </View>
                  {shop.promoBadge && (
                    <View style={styles.promoBadge}>
                      <Text style={styles.promoBadgeText}>{shop.promoBadge}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.shopCopy}>
                  <View style={styles.shopNameRow}>
                    <Text numberOfLines={1} style={styles.shopName}>{shop.name}</Text>
                    {shop.isSponsored ? (
                      <View style={styles.sponsoredTag}>
                        <Text style={styles.sponsoredTagText}>Sponsored</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.shopMetaRow}>
                    <Text numberOfLines={1} style={styles.shopMeta}>{shop.town}</Text>
                    <Text numberOfLines={1} style={styles.shopMeta}>{`${shop.rating.toFixed(1)} ★`}</Text>
                    <Text numberOfLines={1} style={styles.shopMeta}>{`${shop.deliveryMinutes} min`}</Text>
                  </View>
                </View>
                <View style={styles.favoriteWrap}>
                  <Ionicons name="heart-outline" size={20} color={tokens.colors.textMuted} />
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { flex: 1, paddingHorizontal: tokens.spacing.md },
  locationRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, marginBottom: tokens.spacing.sm },
  locationText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  searchBar: { marginBottom: tokens.spacing.sm },
  verticalRow: { flexDirection: "row", paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm },
  verticalItem: { flex: 1, alignItems: "center", gap: tokens.spacing.xxs, paddingVertical: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surfaceMuted, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  verticalIconWrap: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.blueSoft, marginBottom: tokens.spacing.xxs },
  verticalLabel: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500", textAlign: "center" },
  shopGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  shopCard: { backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border, borderRadius: tokens.radii.card, overflow: "hidden", shadowColor: tokens.colors.textMuted, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 2 },
  shopImageWrap: { width: "100%", height: 150, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  shopImage: { width: "100%", height: 150, resizeMode: "cover" },
  shopImageFallback: { width: "100%", height: 150, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  ratingPill: { position: "absolute", top: 10, left: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,0,0,0.7)" },
  ratingText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  deliveryPill: { position: "absolute", top: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,102,255,0.9)" },
  deliveryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  promoBadge: { position: "absolute", bottom: 10, right: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "#10B981" },
  promoBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  shopCopy: { padding: tokens.spacing.sm, gap: tokens.spacing.xs },
  shopNameRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  shopName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", flexShrink: 1 },
  sponsoredTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surfaceMuted, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  sponsoredTagText: { color: tokens.colors.textMuted, fontSize: 10, fontWeight: "700", letterSpacing: 0.3 },
  shopMetaRow: { flexDirection: "row", gap: tokens.spacing.xs, marginTop: tokens.spacing.xxs },
  shopMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  favoriteWrap: { padding: tokens.spacing.xxs },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
