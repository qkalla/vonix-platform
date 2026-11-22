import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import React from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";

type HubTile = {
  id: "restaurants" | "grocery" | "boutiques" | "pharmacyBeauty" | "courier";
  titleKey: string;
  subtitleKey: string;
  icon: keyof typeof Ionicons.glyphMap;
  image: number;
  route: string;
  params?: Record<string, string>;
};

const tiles: readonly HubTile[] = [
  {
    id: "restaurants",
    titleKey: "mealsHub.restaurants",
    subtitleKey: "mealsHub.restaurantsSubtitle",
    icon: "restaurant-outline",
    image: require("@/assets/categories/food/hub_restaurants.png"),
    route: "/services/food",
    params: { hub: "restaurants" },
  },
  {
    id: "grocery",
    titleKey: "mealsHub.groceries",
    subtitleKey: "mealsHub.groceriesSubtitle",
    icon: "basket-outline",
    image: require("@/assets/categories/food/hub_groceries.png"),
    route: "/services/food",
    params: { hub: "grocery" },
  },
  {
    id: "boutiques",
    titleKey: "mealsHub.boutiques",
    subtitleKey: "mealsHub.boutiquesSubtitle",
    icon: "bag-handle-outline",
    image: require("@/assets/categories/food/hub_boutiques.png"),
    route: "/services/retail",
  },
  {
    id: "pharmacyBeauty",
    titleKey: "mealsHub.pharmacyBeauty",
    subtitleKey: "mealsHub.pharmacyBeautySubtitle",
    icon: "medkit-outline",
    image: require("@/assets/categories/food/hub_pharmacy_beauty.png"),
    route: "/services/retail",
  },
  {
    id: "courier",
    titleKey: "mealsHub.courier",
    subtitleKey: "mealsHub.courierSubtitle",
    icon: "bicycle-outline",
    image: require("@/assets/categories/food/hub_courier.png"),
    route: "/services/moped",
  },
];

export default function MealsHubScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title={t("mealsHub.title")} buttonMode="back" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>{t("mealsHub.heading")}</Text>
        <LinearGradient
          colors={["#0066FF", "#0B0B0F"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.introCard}
        >
          <Image
            accessible={false}
            source={require("@/assets/images/art-2.png")}
            resizeMode="contain"
            style={styles.introArt}
          />
          <Text style={styles.introEyebrow}>{t("mealsHub.eyebrow")}</Text>
          <Text style={styles.introTitle}>{t("mealsHub.heading")}</Text>
          <Text style={styles.introSub}>{t("mealsHub.introSub")}</Text>
        </LinearGradient>
        <View style={styles.list}>
          {tiles.map((tile) => (
            <TouchableOpacity
              key={tile.id}
              accessibilityRole="button"
              activeOpacity={0.9}
              onPress={() => {
                selectionHaptic();
                router.push({
                  pathname: tile.route as never,
                  params: tile.params,
                });
              }}
              style={[
                styles.tile,
                {
                  backgroundColor: darkMode ? "#14181F" : "#FFFFFF",
                },
              ]}
            >
              <View style={styles.tileIcon}>
                <Image
                  accessible={false}
                  source={tile.image}
                  resizeMode="contain"
                  style={styles.tileImage}
                />
              </View>
              <View style={styles.tileText}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tileTitle,
                    { color: darkMode ? "#FFFFFF" : "#111827" },
                  ]}
                >
                  {t(tile.titleKey)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tileSubtitle,
                    { color: darkMode ? "#9CA3AF" : "#6B7280" },
                  ]}
                >
                  {t(tile.subtitleKey)}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={darkMode ? "#6B7280" : "#9CA3AF"}
              />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 32, gap: 6 },
  title: {
    color: Theme.colors.text,
    fontSize: 24,
    fontWeight: "900",
    marginBottom: 10,
  },
  introCard: {
    borderRadius: 24,
    borderCurve: "continuous",
    padding: 20,
    marginBottom: 14,
    overflow: "hidden",
  },
  introArt: { width: "100%", height: 150, marginBottom: 6 },
  introEyebrow: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  introTitle: { color: "#FFFFFF", fontSize: 20, fontWeight: "900" },
  introSub: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "600", marginTop: 4 },
  list: { gap: 10 },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 12,
    borderRadius: 20,
    borderCurve: "continuous",
    ...Theme.card,
  },
  tileIcon: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  tileImage: { width: 60, height: 60 },
  tileText: { flex: 1, gap: 3 },
  tileTitle: { fontSize: 15, fontWeight: "800" },
  tileSubtitle: { fontSize: 11, fontWeight: "500" },
});
