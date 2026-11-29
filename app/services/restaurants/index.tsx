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

export default function RestaurantsScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { cuisine } = useLocalSearchParams<{ cuisine?: string }>();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restaurants, setRestaurants] = useState<FoodRestaurant[]>([]);
  const [cuisineFilter, setCuisineFilter] = useState<string | null>(cuisine ?? null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        await ensureRemoteConfig();
        void syncAppConfigFromBackend();
        const catalog = await getCuratedRestaurants(language);
        const filtered = applySponsoredConfig(
          catalog.restaurants.filter((r) => r.category === "restaurant"),
        );
        setRestaurants(filtered);
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load restaurants");
        setLoading(false);
      }
    })();
  }, [language]);

  const visibleRestaurants = useMemo(() => {
    let list = restaurants;
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.toLowerCase();
      list = list.filter((r) => r.name.toLowerCase().includes(q));
    }
    if (cuisineFilter) {
      list = list.filter((r) => {
        const name = r.name.toLowerCase();
        return cuisineFilter.split(",").some((c) => name.includes(c.toLowerCase()));
      });
    }
    return list;
  }, [restaurants, searchQuery, cuisineFilter]);

  const openRestaurant = useCallback((restaurant: FoodRestaurant) => {
    selectionHaptic();
    router.push({
      pathname: "/services/food",
      params: { merchantId: restaurant.id },
    });
  }, [router]);

  const cuisineOptions = useMemo(() => [
    { id: "pizza", label: t("food.category.pizza"), icon: require("@/assets/categories/food/pizza.png") },
    { id: "burgers", label: t("food.category.burgers"), icon: require("@/assets/categories/food/burgers.png") },
    { id: "shawarma", label: t("food.category.shawarma"), icon: require("@/assets/categories/food/shawarma.png") },
    { id: "kebab", label: t("food.category.kebab"), icon: require("@/assets/categories/food/kebab.png") },
    { id: "chicken", label: t("food.category.chicken"), icon: require("@/assets/categories/food/chicken.png") },
    { id: "sushi", label: t("food.category.sushi"), icon: require("@/assets/categories/food/poke.png") },
  ], [t]);

  const promoBanners = useMemo(() => [
    { id: "rolls", title: "Rolls for ֏ 999", badge: "30%", color: "#F59E0B" },
    { id: "blackfriday", title: "Black Friday 40% off", badge: "40%", color: "#EF4444" },
    { id: "faves", title: "Your favourites 50% off", badge: "50%", color: "#8B5CF6" },
  ], []);

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("food.title")} buttonMode="back" />
      <View style={styles.content}>
        <View style={styles.locationRow}>
          <Ionicons name={liveOriginResolved || deliveryPlace?.description?.trim() ? "location" : "location-outline"} size={16} color={tokens.colors.blue} />
          <Text numberOfLines={1} style={styles.locationText}>{deliveryPlace?.description?.trim() || liveOriginLabel}</Text>
        </View>
        <SearchBar
          accessibilityLabel="Cuisine, dish, or restaurant"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Cuisine, dish, or restaurant"
          onClear={() => setSearchQuery("")}
          style={styles.searchBar}
        />
        {/* Promo banners carousel */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promoRow}>
          {promoBanners.map((banner) => (
            <View key={banner.id} style={[styles.promoCard, { backgroundColor: banner.color }]}>
              <Text style={styles.promoTitle}>{banner.title}</Text>
              <View style={styles.promoBadgePill}>
                <Text style={styles.promoBadgePillText}>{banner.badge}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
        {/* 3D food category icons */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          <TouchableOpacity accessibilityLabel="All" onPress={() => setCuisineFilter(null)} style={styles.categoryItem} activeOpacity={0.8}>
            <View style={[styles.categoryIconWrap, !cuisineFilter && styles.categoryIconWrapActive]}>
              <Ionicons name="grid-outline" size={22} color={!cuisineFilter ? tokens.colors.blue : tokens.colors.textMuted} />
            </View>
            <Text style={[styles.categoryLabel, !cuisineFilter && styles.categoryLabelActive]}>All</Text>
          </TouchableOpacity>
          {cuisineOptions.map((option) => {
            const active = cuisineFilter === option.id;
            return (
              <TouchableOpacity key={option.id} accessibilityLabel={option.label} onPress={() => setCuisineFilter(active ? null : option.id)} style={styles.categoryItem} activeOpacity={0.8}>
                <View style={[styles.categoryIconWrap, active && styles.categoryIconWrapActive]}>
                  <Image source={option.icon} resizeMode="contain" style={styles.categoryIcon} />
                </View>
                <Text style={[styles.categoryLabel, active && styles.categoryLabelActive]}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        {/* Filter pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          <TouchableOpacity accessibilityLabel="Note" style={styles.filterPill} activeOpacity={0.8}>
            <Text style={styles.filterLabel}>Note</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="Offres" style={styles.filterPill} activeOpacity={0.8}>
            <Text style={styles.filterLabel}>Offres</Text>
          </TouchableOpacity>
        </ScrollView>
        {!searchQuery.trim() ? <OrderAgainShelf vertical="restaurants" /> : null}
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.restaurantGrid}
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
          ) : visibleRestaurants.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.muted}>{t("food.catalogEmpty")}</Text>
            </View>
          ) : (
            visibleRestaurants.map((restaurant: FoodRestaurant) => (
              <TouchableOpacity key={restaurant.id} accessibilityRole="button" onPress={() => openRestaurant(restaurant)} style={styles.restaurantCard} activeOpacity={0.8}>
                <View style={styles.restaurantImageWrap}>
                  {restaurant.photoUrl ? (
                    <Image source={{ uri: restaurant.photoUrl }} resizeMode="cover" style={styles.restaurantImage} />
                  ) : (
                    <View style={styles.restaurantImageFallback}>
                      <Ionicons name="storefront-outline" size={28} color={tokens.colors.textMuted} />
                    </View>
                  )}
                  <View style={styles.ratingPill}>
                    <Ionicons name="star" size={12} color="#FFD700" />
                    <Text style={styles.ratingText}>{restaurant.rating.toFixed(1)} ★</Text>
                  </View>
                  <View style={styles.deliveryPill}>
                    <Text style={styles.deliveryText}>{restaurant.deliveryMinutes} min</Text>
                  </View>
                  {restaurant.promoBadge && (
                    <View style={styles.promoBadge}>
                      <Text style={styles.promoBadgeText}>{restaurant.promoBadge}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.restaurantCopy}>
                  <View style={styles.restaurantNameRow}>
                    <Text numberOfLines={1} style={styles.restaurantName}>{restaurant.name}</Text>
                    {restaurant.isSponsored ? (
                      <View style={styles.sponsoredTag}>
                        <Text style={styles.sponsoredTagText}>Sponsored</Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.restaurantMetaRow}>
                    <Text numberOfLines={1} style={styles.restaurantMeta}>{restaurant.town}</Text>
                    <Text numberOfLines={1} style={styles.restaurantMeta}>{`${restaurant.rating.toFixed(1)} ★`}</Text>
                    <Text numberOfLines={1} style={styles.restaurantMeta}>{`${restaurant.deliveryMinutes} min`}</Text>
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
  promoRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm, gap: tokens.spacing.sm },
  promoCard: { width: 200, height: 80, borderRadius: tokens.radii.card, padding: tokens.spacing.sm, justifyContent: "space-between" },
  promoTitle: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  promoBadgePill: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "rgba(255,255,255,0.25)" },
  promoBadgePillText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  categoryRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm, gap: tokens.spacing.md },
  categoryItem: { alignItems: "center", gap: tokens.spacing.xxs },
  categoryIconWrap: { width: 52, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  categoryIconWrapActive: { backgroundColor: tokens.colors.blueSoft, borderColor: tokens.colors.blue },
  categoryIcon: { width: 32, height: 32 },
  categoryLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  categoryLabelActive: { color: tokens.colors.text, fontWeight: "600" },
  filterRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm, gap: tokens.spacing.xs },
  filterPill: { paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  filterLabel: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  restaurantGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  restaurantCard: { backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border, borderRadius: tokens.radii.card, overflow: "hidden", shadowColor: tokens.colors.textMuted, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 2 },
  restaurantImageWrap: { width: "100%", height: 150, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  restaurantImage: { width: "100%", height: 150, resizeMode: "cover" },
  restaurantImageFallback: { width: "100%", height: 150, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  ratingPill: { position: "absolute", top: 10, left: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,0,0,0.7)" },
  ratingText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  deliveryPill: { position: "absolute", top: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,102,255,0.9)" },
  deliveryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  promoBadge: { position: "absolute", bottom: 10, right: 10, paddingHorizontal: 8, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "#10B981" },
  promoBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  restaurantCopy: { padding: tokens.spacing.sm, gap: tokens.spacing.xs },
  restaurantNameRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  restaurantName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", flexShrink: 1 },
  sponsoredTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surfaceMuted, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  sponsoredTagText: { color: tokens.colors.textMuted, fontSize: 10, fontWeight: "700", letterSpacing: 0.3 },
  restaurantMetaRow: { flexDirection: "row", gap: tokens.spacing.xs, marginTop: tokens.spacing.xxs },
  restaurantMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  favoriteWrap: { padding: tokens.spacing.xxs },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
