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
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";

export default function MarketsScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markets, setMarkets] = useState<FoodRestaurant[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const catalog = await getCuratedRestaurants(language);
        const filtered = catalog.restaurants.filter((r) => r.category === "grocery");
        setMarkets(filtered);
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load markets");
        setLoading(false);
      }
    })();
  }, [language]);

  const visibleMarkets = useMemo(() => {
    if (searchQuery.trim().length < 2) return markets;
    const q = searchQuery.toLowerCase();
    return markets.filter((m) => m.name.toLowerCase().includes(q));
  }, [markets, searchQuery]);

  const openMarket = useCallback((market: FoodRestaurant) => {
    selectionHaptic();
    router.push(`/store/${market.id}`);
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
          accessibilityLabel="Search groceries"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search groceries"
          onClear={() => setSearchQuery("")}
          style={styles.searchBar}
        />
        {/* Voucher & Plus cards */}
        <View style={styles.voucherRow}>
          <View style={[styles.voucherCard, { backgroundColor: "#F59E0B" }]}>
            <Text style={styles.voucherAmount}>2 000 ֏ off</Text>
            <Text style={styles.voucherCode}>SHOP20</Text>
          </View>
          <View style={[styles.voucherCard, { backgroundColor: "#8B5CF6" }]}>
            <Text style={styles.voucherTitle}>Free delivery</Text>
            <Text style={styles.voucherSubtitle}>with Plus</Text>
          </View>
        </View>
        {/* 3D retail category icons */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          <TouchableOpacity accessibilityLabel="All" onPress={() => {}} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={styles.categoryIconWrap}>
              <Ionicons name="grid-outline" size={22} color={tokens.colors.textMuted} />
            </View>
            <Text style={styles.categoryLabel}>All</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Supermarkets" onPress={() => {}} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={styles.categoryIconWrap}>
              <Image source={require("@/assets/categories/food/hub_groceries.png")} resizeMode="contain" style={styles.categoryIcon} />
            </View>
            <Text style={styles.categoryLabel}>Supermarkets</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Pharmacies" onPress={() => {}} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={styles.categoryIconWrap}>
              <Image source={require("@/assets/categories/food/pharmacy.png")} resizeMode="contain" style={styles.categoryIcon} />
            </View>
            <Text style={styles.categoryLabel}>Pharmacies</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Flowers" onPress={() => {}} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={styles.categoryIconWrap}>
              <Image source={require("@/assets/categories/food/sub_roses.png")} resizeMode="contain" style={styles.categoryIcon} />
            </View>
            <Text style={styles.categoryLabel}>Flowers</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Bakery" onPress={() => {}} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={styles.categoryIconWrap}>
              <Image source={require("@/assets/categories/food/sub_bakery.png")} resizeMode="contain" style={styles.categoryIcon} />
            </View>
            <Text style={styles.categoryLabel}>Bakery</Text>
          </TouchableOpacity>
        </ScrollView>
        {/* Top items shelf */}
        <View style={styles.topItemsSection}>
          <Text style={styles.topItemsTitle}>Top items for 100 ֏</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.topItemsRow}>
            {markets.slice(0, 4).map((market) => (
              <TouchableOpacity key={market.id} onPress={() => openMarket(market)} style={styles.topItemCard} activeOpacity={0.8}>
                <View style={styles.topItemImageWrap}>
                  {market.photoAsset ? (
                    <Image source={market.photoAsset} resizeMode="contain" style={styles.topItemImage} />
                  ) : (
                    <Ionicons name="basket-outline" size={32} color={tokens.colors.textMuted} />
                  )}
                </View>
                <Text numberOfLines={1} style={styles.topItemName}>{market.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        <Text style={styles.popularTitle}>Magasins populaires</Text>
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.marketGrid}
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
          ) : visibleMarkets.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.muted}>{t("retail.noPartners")}</Text>
            </View>
          ) : (
            visibleMarkets.map((market: FoodRestaurant) => (
              <TouchableOpacity key={market.id} accessibilityRole="button" onPress={() => openMarket(market)} style={styles.marketCard} activeOpacity={0.8}>
                <View style={styles.marketImageWrap}>
                  {market.photoUrl ? (
                    <Image source={{ uri: market.photoUrl }} resizeMode="cover" style={styles.marketImage} />
                  ) : (
                    <View style={styles.marketImageFallback}>
                      <Ionicons name="basket-outline" size={28} color={tokens.colors.textMuted} />
                    </View>
                  )}
                  <View style={styles.ratingPill}>
                    <Ionicons name="star" size={12} color="#FFD700" />
                    <Text style={styles.ratingText}>{market.rating.toFixed(1)} ★</Text>
                  </View>
                  <View style={styles.deliveryPill}>
                    <Text style={styles.deliveryText}>{market.deliveryMinutes} min</Text>
                  </View>
                  {market.promoBadge && (
                    <View style={styles.promoBadge}>
                      <Text style={styles.promoBadgeText}>{market.promoBadge}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.marketCopy}>
                  <Text numberOfLines={1} style={styles.marketName}>{market.name}</Text>
                  <View style={styles.marketMetaRow}>
                    <Text numberOfLines={1} style={styles.marketMeta}>{market.town}</Text>
                    <Text numberOfLines={1} style={styles.marketMeta}>{`${market.rating.toFixed(1)} ★`}</Text>
                    <Text numberOfLines={1} style={styles.marketMeta}>{`${market.deliveryMinutes} min`}</Text>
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
  voucherRow: { flexDirection: "row", gap: tokens.spacing.sm, marginBottom: tokens.spacing.sm },
  voucherCard: { flex: 1, height: 80, borderRadius: tokens.radii.card, padding: tokens.spacing.sm, justifyContent: "center" },
  voucherAmount: { color: "#FFFFFF", fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700" },
  voucherCode: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "600", marginTop: tokens.spacing.xxs },
  voucherTitle: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  voucherSubtitle: { color: "#FFFFFF", fontSize: tokens.typography.captionSmall.fontSize, marginTop: tokens.spacing.xxs },
  categoryRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm, gap: tokens.spacing.md },
  categoryItem: { alignItems: "center", gap: tokens.spacing.xxs },
  categoryIconWrap: { width: 52, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  categoryIcon: { width: 32, height: 32 },
  categoryLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  topItemsSection: { marginTop: tokens.spacing.sm },
  topItemsTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700", marginBottom: tokens.spacing.sm },
  topItemsRow: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  topItemCard: { width: 100, alignItems: "center", gap: tokens.spacing.xxs },
  topItemImageWrap: { width: 80, height: 80, borderRadius: tokens.radii.card, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  topItemImage: { width: 48, height: 48 },
  topItemName: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500", textAlign: "center" },
  popularTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700", marginTop: tokens.spacing.md, marginBottom: tokens.spacing.sm },
  marketGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  marketCard: { backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border, borderRadius: tokens.radii.card, overflow: "hidden", shadowColor: tokens.colors.textMuted, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 2 },
  marketImageWrap: { width: "100%", height: 150, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  marketImage: { width: "100%", height: 150, resizeMode: "cover" },
  marketImageFallback: { width: "100%", height: 150, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  ratingPill: { position: "absolute", top: 10, left: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,0,0,0.7)" },
  ratingText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  deliveryPill: { position: "absolute", top: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,102,255,0.9)" },
  deliveryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  promoBadge: { position: "absolute", bottom: 10, right: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "#10B981" },
  promoBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  marketCopy: { padding: tokens.spacing.sm, gap: tokens.spacing.xs },
  marketName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  marketMetaRow: { flexDirection: "row", gap: tokens.spacing.xs, marginTop: tokens.spacing.xxs },
  marketMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  favoriteWrap: { padding: tokens.spacing.xxs },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
