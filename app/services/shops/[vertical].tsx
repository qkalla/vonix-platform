import { AppText as Text, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { getCuratedRestaurants, type FoodRestaurant } from "@/services/foodOrders";
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { SHOP_VERTICALS, getShopVertical, type ShopVerticalId } from "@/constants/shopCatalog";

export default function ShopsVerticalScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { vertical } = useLocalSearchParams<{ vertical?: string }>();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<FoodRestaurant[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  const verticalParam = vertical ? getShopVertical(vertical) : null;
  const verticalDef = verticalParam;

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const catalog = await getCuratedRestaurants(language);
        // STRICT: Filter by retailCategory ONLY
        const filtered = catalog.restaurants.filter((r) => r.retailCategory === verticalParam);
        setShops(filtered);
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load shops");
        setLoading(false);
      }
    })();
  }, [language, verticalParam]);

  const visibleShops = useMemo(() => {
    if (searchQuery.trim().length < 2) return shops;
    const q = searchQuery.toLowerCase();
    return shops.filter((s) => s.name.toLowerCase().includes(q));
  }, [shops, searchQuery]);

  const openShop = (shop: FoodRestaurant) => {
    selectionHaptic();
    router.push(`/store/${shop.id}`);
  };

  const title = verticalDef?.label ?? t("retail.title");

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={title} buttonMode="back" />
      <View style={styles.content}>
        <View style={styles.locationRow}>
          <Ionicons name={liveOriginResolved || deliveryPlace?.description?.trim() ? "location" : "location-outline"} size={16} color={tokens.colors.blue} />
          <Text numberOfLines={1} style={styles.locationText}>{deliveryPlace?.description?.trim() || liveOriginLabel}</Text>
        </View>
        <SearchBar
          accessibilityLabel={`Search ${verticalDef?.label ?? "shops"}`}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={`Search ${verticalDef?.label ?? "shops"}`}
          onClear={() => setSearchQuery("")}
          style={styles.searchBar}
        />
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
            visibleShops.map((shop) => (
              <TouchableOpacity key={shop.id} accessibilityRole="button" onPress={() => openShop(shop)} style={styles.shopCard} activeOpacity={0.8}>
                <View style={styles.shopImageWrap}>
                  {shop.photoUrl ? (
                    <Image source={{ uri: shop.photoUrl }} resizeMode="cover" style={styles.shopImage} />
                  ) : (
                    <View style={styles.shopImageFallback}>
                      <Ionicons name="bag-handle-outline" size={28} color={tokens.colors.textMuted} />
                    </View>
                  )}
                </View>
                <View style={styles.shopCopy}>
                  <Text numberOfLines={1} style={styles.shopName}>{shop.name}</Text>
                  <Text numberOfLines={1} style={styles.shopMeta}>
                    {[shop.town, `${shop.rating.toFixed(1)} ★`, `${shop.deliveryMinutes} min`].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={tokens.colors.textMuted} />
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
  shopGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  shopCard: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  shopImageWrap: { width: 72, height: 72, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  shopImage: { width: "100%", height: "100%", resizeMode: "cover" },
  shopImageFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  shopCopy: { flex: 1, gap: 2 },
  shopName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  shopMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
