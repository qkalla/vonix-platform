import { Ionicons } from "@expo/vector-icons";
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
  id: "restaurants" | "grocery";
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
