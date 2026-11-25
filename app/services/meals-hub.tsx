import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SectionIntroTransition } from "@/components/SectionIntroTransition";
import { sectionArtwork } from "@/constants/sectionArtwork";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

type HubTile = {
  id: "restaurants" | "grocery";
  titleKey: string;
  subtitleKey: string;
  image: number;
  route: string;
  params?: Record<string, string>;
};

const tiles: readonly HubTile[] = [
  {
    id: "restaurants",
    titleKey: "mealsHub.restaurants",
    subtitleKey: "mealsHub.restaurantsSubtitle",
    image: require("@/assets/categories/food/hub_restaurants.png"),
    route: "/services/food",
    params: { hub: "restaurants" },
  },
  {
    id: "grocery",
    titleKey: "mealsHub.groceries",
    subtitleKey: "mealsHub.groceriesSubtitle",
    image: require("@/assets/categories/food/hub_groceries.png"),
    route: "/services/food",
    params: { hub: "grocery" },
  },
];

export default function MealsHubScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);

  return (
    <SectionIntroTransition
      section="food"
      title={t("mealsHub.heading")}
      artwork={sectionArtwork.food}
    >
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title={t("mealsHub.title")} buttonMode="back" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>VONIX</Text>
        <Text style={styles.title}>{t("mealsHub.heading")}</Text>
        <View style={styles.list}>
          {tiles.map((tile) => (
            <TouchableOpacity
              key={tile.id}
              accessibilityRole="button"
              activeOpacity={0.92}
              onPress={() => {
                selectionHaptic();
                router.push({
                  pathname: tile.route as never,
                  params: tile.params,
                });
              }}
              style={[
                styles.tile,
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
                  ]}
                >
                  {t(tile.titleKey)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tileSubtitle,
                  ]}
                >
                  {t(tile.subtitleKey)}
                </Text>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={tokens.colors.muted}
              />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
    </SectionIntroTransition>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: {
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.xs,
  },
  eyebrow: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 1,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    lineHeight: tokens.typography.screenTitle.lineHeight,
    fontWeight: "700",
    letterSpacing: tokens.typography.screenTitle.letterSpacing,
    marginBottom: tokens.spacing.md,
  },
  list: { gap: tokens.spacing.md },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    minHeight: 124,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  tileIcon: {
    width: 100,
    height: 100,
    alignItems: "center",
    justifyContent: "center",
  },
  tileImage: { width: 96, height: 96 },
  tileText: { flex: 1, gap: tokens.spacing.xxs },
  tileTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  tileSubtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "400",
  },
});
