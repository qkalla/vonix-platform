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

export default function PharmacyScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pharmacies, setPharmacies] = useState<FoodRestaurant[]>([]);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const catalog = await getCuratedRestaurants(language);
        const filtered = catalog.restaurants.filter((r) => r.retailCategory === "pharmacy");
        setPharmacies(filtered);
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load pharmacy");
        setLoading(false);
      }
    })();
  }, [language]);

  const visiblePharmacies = useMemo(() => {
    if (searchQuery.trim().length < 2) return pharmacies;
    const q = searchQuery.toLowerCase();
    return pharmacies.filter((p) => p.name.toLowerCase().includes(q));
  }, [pharmacies, searchQuery]);

  const openPharmacy = useCallback((pharmacy: FoodRestaurant) => {
    selectionHaptic();
    router.push(`/store/${pharmacy.id}`);
  }, [router]);

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("retail.pharmacy")} buttonMode="back" />
      <View style={styles.content}>
        <View style={styles.locationRow}>
          <Ionicons name={liveOriginResolved || deliveryPlace?.description?.trim() ? "location" : "location-outline"} size={16} color={tokens.colors.blue} />
          <Text numberOfLines={1} style={styles.locationText}>{deliveryPlace?.description?.trim() || liveOriginLabel}</Text>
        </View>
        <SearchBar
          accessibilityLabel="Search pharmacy"
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search pharmacy"
          onClear={() => setSearchQuery("")}
          style={styles.searchBar}
        />
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.pharmacyGrid}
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
          ) : visiblePharmacies.length === 0 ? (
            <View style={styles.centerState}>
              <Text style={styles.muted}>{t("retail.noPartners")}</Text>
            </View>
          ) : (
            visiblePharmacies.map((pharmacy: FoodRestaurant) => (
              <TouchableOpacity key={pharmacy.id} accessibilityRole="button" onPress={() => openPharmacy(pharmacy)} style={styles.pharmacyCard} activeOpacity={0.8}>
                <View style={styles.pharmacyImageWrap}>
                  {pharmacy.photoUrl ? (
                    <Image source={{ uri: pharmacy.photoUrl }} resizeMode="cover" style={styles.pharmacyImage} />
                  ) : (
                    <View style={styles.pharmacyImageFallback}>
                      <Ionicons name="medkit-outline" size={28} color={tokens.colors.textMuted} />
                    </View>
                  )}
                  <View style={styles.ratingPill}>
                    <Ionicons name="star" size={12} color="#FFD700" />
                    <Text style={styles.ratingText}>{pharmacy.rating.toFixed(1)} ★</Text>
                  </View>
                  <View style={styles.deliveryPill}>
                    <Text style={styles.deliveryText}>{pharmacy.deliveryMinutes} min</Text>
                  </View>
                </View>
                <View style={styles.pharmacyCopy}>
                  <Text numberOfLines={1} style={styles.pharmacyName}>{pharmacy.name}</Text>
                  <View style={styles.pharmacyMetaRow}>
                    <Text numberOfLines={1} style={styles.pharmacyMeta}>{pharmacy.town}</Text>
                    <Text numberOfLines={1} style={styles.pharmacyMeta}>{`${pharmacy.rating.toFixed(1)} ★`}</Text>
                    <Text numberOfLines={1} style={styles.pharmacyMeta}>{`${pharmacy.deliveryMinutes} min`}</Text>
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
  pharmacyGrid: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  pharmacyCard: { backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border, borderRadius: tokens.radii.card, overflow: "hidden", shadowColor: tokens.colors.textMuted, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 2 },
  pharmacyImageWrap: { width: "100%", height: 150, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  pharmacyImage: { width: "100%", height: 150, resizeMode: "cover" },
  pharmacyImageFallback: { width: "100%", height: 150, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  ratingPill: { position: "absolute", top: 10, left: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,0,0,0.7)" },
  ratingText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  deliveryPill: { position: "absolute", top: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "rgba(0,102,255,0.9)" },
  deliveryText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  pharmacyCopy: { padding: tokens.spacing.sm, gap: tokens.spacing.xs },
  pharmacyName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  pharmacyMetaRow: { flexDirection: "row", gap: tokens.spacing.xs, marginTop: tokens.spacing.xxs },
  pharmacyMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  favoriteWrap: { padding: tokens.spacing.xxs },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.body.fontSize, textAlign: "center" },
});
