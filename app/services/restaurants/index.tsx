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
        const catalog = await getCuratedRestaurants(language);
        // STRICT: Only restaurants (category === "restaurant"), never grocery/pharmacy/beauty
        const filtered = catalog.restaurants.filter((r) => r.category === "restaurant");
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

  const openRestaurant = (restaurant: FoodRestaurant) => {
    selectionHaptic();
    router.push(`/store/${restaurant.id}`);
  };

  const cuisineOptions = [
    { id: "pizza", label: t("food.category.pizza") },
    { id: "burgers", label: t("food.category.burgers") },
    { id: "khachapuri", label: t("food.category.khachapuri") },
    { id: "shawarma", label: t("food.category.shawarma") },
    { id: "kebab", label: t("food.category.kebab") },
    { id: "chicken", label: t("food.category.chicken") },
    { id: "pasta", label: t("food.category.pasta") },
    { id: "sushi", label: t("food.category.sushi") },
  ];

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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.browseRow}>
          <TouchableOpacity accessibilityLabel="All" onPress={() => setCuisineFilter(null)} style={styles.browseItem} activeOpacity={0.8}>
            <View style={styles.categoryPill}>
              <Text style={[styles.browseLabel, !cuisineFilter && styles.browseLabelActive]}>All</Text>
              {!cuisineFilter && <View style={styles.browseUnderline} />}
            </View>
          </TouchableOpacity>
          {cuisineOptions.map((option) => {
            const active = cuisineFilter === option.id;
            return (
              <TouchableOpacity key={option.id} accessibilityLabel={option.label} onPress={() => setCuisineFilter(active ? null : option.id)} style={styles.browseItem} activeOpacity={0.8}>
                <View style={styles.categoryPill}>
                  <Text style={[styles.browseLabel, active && styles.browseLabelActive]}>{option.label}</Text>
                  {active && <View style={styles.browseUnderline} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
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
                  <View style={styles.statusBadge}>
                    <Text style={styles.statusText}>{restaurant.deliveryMinutes} min</Text>
                  </View>
                </View>
                <View style={styles.restaurantCopy}>
                  <Text numberOfLines={1} style={styles.restaurantName}>{restaurant.name}</Text>
                  <Text numberOfLines={1} style={styles.restaurantMeta}>
                    {[restaurant.town, `${restaurant.rating.toFixed(1)} ★`, `${restaurant.deliveryMinutes} min`].filter(Boolean).join(" · ")}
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
  browseRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm },
  browseItem: { marginRight: tokens.spacing.xs },
  categoryPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surfaceMuted },
  browseLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize, fontWeight: "500" },
  browseLabelActive: { color: tokens.colors.blue },
  browseUnderline: { height: 2, width: 20, borderRadius: 1, backgroundColor: tokens.colors.blue, marginTop: 4 },
  restaurantGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  restaurantCard: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  restaurantImageWrap: { width: 72, height: 72, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  restaurantImage: { width: "100%", height: "100%", resizeMode: "cover" },
  restaurantImageFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  statusBadge: { position: "absolute", top: 6, right: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: "rgba(0,0,0,0.6)" },
  statusText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  restaurantCopy: { flex: 1, gap: 2 },
  restaurantName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  restaurantMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
