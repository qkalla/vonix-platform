import { AppText as Text, SectionHeader } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { MarketplacePromos } from "@/components/commerce/MarketplacePromos";
import { PromoCarousel } from "@/components/home/PromoCarousel";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SectionIntroTransition } from "@/components/SectionIntroTransition";
import { useTokens } from "@/components/ui/useTokens";
import { sectionArtwork } from "@/constants/sectionArtwork";
import {
  CATEGORY_VISUAL_CONTAINER_STYLE,
  CATEGORY_VISUAL_IMAGE_STYLE,
} from "@/services/categoryVisuals";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import {
  ensureRemoteConfig,
  getActivePromos,
  refreshDashboardConfig,
  type PromoCode,
} from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useState } from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const HUB_CATEGORIES = [
  { id: "pizza", labelKey: "food.cat.pizza", icon: require("@/assets/categories/food/pizza.png") },
  { id: "burgers", labelKey: "food.cat.burgers", icon: require("@/assets/categories/food/burgers.png") },
  { id: "shawarma", labelKey: "food.cat.shawarma", icon: require("@/assets/categories/food/shawarma.png") },
  { id: "kebab", labelKey: "food.cat.kebab", icon: require("@/assets/categories/food/kebab.png") },
  { id: "sushi", labelKey: "food.cat.sushi", icon: require("@/assets/categories/food/sushi.png") },
  { id: "desserts", labelKey: "food.cat.desserts", icon: require("@/assets/categories/food/desserts.png") },
] as const;

export default function MealsHubScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [promos, setPromos] = useState<PromoCode[]>(() =>
    getActivePromos().filter(
      (p) => p.appliesTo === "all" || p.appliesTo === "restaurants",
    ),
  );

  useEffect(() => {
    let active = true;
    void ensureRemoteConfig().then(() => {
      if (active) {
        setPromos(
          getActivePromos().filter(
            (p) => p.appliesTo === "all" || p.appliesTo === "restaurants",
          ),
        );
      }
      return refreshDashboardConfig().then(() => {
        if (active) {
          setPromos(
            getActivePromos().filter(
              (p) => p.appliesTo === "all" || p.appliesTo === "restaurants",
            ),
          );
        }
      });
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <SectionIntroTransition
      section="food"
      title={t("mealsHub.heading")}
      artwork={sectionArtwork.food}
    >
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("mealsHub.title")} buttonMode="back" />

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          {/* Top auto-rotating promo banner */}
          <PromoCarousel
            promos={promos}
            onPointsPress={() => router.push("/account/points" as never)}
            onNavigate={(route) => router.push(route as never)}
            onPromoPress={(code) =>
              router.push({ pathname: "/checkout", params: { promoCode: code } })
            }
          />

          {/* Bento quick-access grid: Restaurants (large left) + Boutiques & Offers (stacked right) */}
          <View style={styles.bentoRow}>
            <TapScale
              accessibilityRole="button"
              accessibilityLabel={t("mealsHub.restaurants")}
              onPress={() => {
                selectionHaptic();
                router.push("/services/restaurants" as never);
              }}
              style={styles.bentoLeftWrap}
              contentStyle={[
                styles.bentoLargeCard,
                {
                  backgroundColor: tokens.colors.surface,
                  borderColor: tokens.colors.border,
                },
              ]}
            >
              <View>
                <Text variant="cardTitle" weight="bold" style={{ color: tokens.colors.text }}>
                  {t("mealsHub.restaurants")}
                </Text>
                <Text
                  variant="captionSmall"
                  numberOfLines={2}
                  style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                >
                  {t("mealsHub.restaurantsSubtitle")}
                </Text>
              </View>
              <Image
                source={require("@/assets/categories/food/hub_restaurants.png")}
                resizeMode="contain"
                style={styles.bentoLargeArt}
              />
            </TapScale>

            <View style={styles.bentoRightCol}>
              <TapScale
                accessibilityRole="button"
                accessibilityLabel={t("mealsHub.groceries")}
                onPress={() => {
                  selectionHaptic();
                  router.push("/services/markets" as never);
                }}
                contentStyle={[
                  styles.bentoSmallCard,
                  {
                    backgroundColor: tokens.colors.surface,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    variant="label"
                    weight="bold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text }}
                  >
                    {t("food.marketsTitle")}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t("mealsHub.groceriesSubtitle")}
                  </Text>
                </View>
                <Image
                  source={require("@/assets/categories/food/hub_groceries.png")}
                  resizeMode="contain"
                  style={styles.bentoSmallArt}
                />
              </TapScale>

              <TapScale
                accessibilityRole="button"
                accessibilityLabel={t("food.filterOffers")}
                onPress={() => {
                  selectionHaptic();
                  router.push("/services/restaurants" as never);
                }}
                contentStyle={[
                  styles.bentoSmallCard,
                  {
                    backgroundColor: tokens.colors.primarySoft,
                    borderColor: tokens.colors.primary,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    variant="label"
                    weight="bold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.primary }}
                  >
                    {t("food.filterOffers")}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t("food.promotions")}
                  </Text>
                </View>
                <View
                  style={[
                    styles.offerIconCircle,
                    { backgroundColor: tokens.colors.primary },
                  ]}
                >
                  <Ionicons name="pricetag" size={18} color="#FFFFFF" />
                </View>
              </TapScale>
            </View>
          </View>

          {/* Horizontal Deals for you */}
          <View style={styles.sectionBlock}>
            <SectionHeader title={t("food.promotions")} />
            <MarketplacePromos
              vertical="restaurants"
              onQuickFilter={() => router.push("/services/restaurants" as never)}
            />
          </View>

          {/* Horizontal 3D Food Category Strip */}
          <View style={styles.sectionBlock}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.categoryRail}
            >
              {HUB_CATEGORIES.map((cat) => (
                <TouchableOpacity
                  key={cat.id}
                  accessibilityRole="button"
                  accessibilityLabel={t(cat.labelKey)}
                  onPress={() => {
                    selectionHaptic();
                    router.push({
                      pathname: "/services/restaurants" as never,
                      params: { cuisine: cat.id },
                    });
                  }}
                  style={styles.categoryItem}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.categoryVisualWrap,
                      CATEGORY_VISUAL_CONTAINER_STYLE,
                    ]}
                  >
                    <Image
                      source={cat.icon}
                      resizeMode="contain"
                      style={CATEGORY_VISUAL_IMAGE_STYLE}
                    />
                  </View>
                  <Text
                    variant="captionSmall"
                    weight="medium"
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{ color: tokens.colors.text, marginTop: 6 }}
                  >
                    {t(cat.labelKey)}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </ScrollView>
      </SafeAreaView>
    </SectionIntroTransition>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    content: {
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 32,
    },
    bentoRow: {
      flexDirection: "row",
      gap: 10,
      marginTop: 14,
    },
    bentoLeftWrap: {
      flex: 1,
    },
    bentoLargeCard: {
      height: 174,
      borderRadius: 18,
      borderWidth: 1,
      padding: 14,
      justifyContent: "space-between",
      overflow: "hidden",
    },
    bentoLargeArt: {
      width: 92,
      height: 92,
      alignSelf: "flex-end",
    },
    bentoRightCol: {
      flex: 1,
      gap: 10,
    },
    bentoSmallCard: {
      height: 82,
      borderRadius: 18,
      borderWidth: 1,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    bentoSmallArt: {
      width: 48,
      height: 48,
    },
    offerIconCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
    },
    sectionBlock: {
      marginTop: 18,
    },
    categoryRail: {
      gap: 12,
      paddingVertical: 4,
    },
    categoryItem: {
      width: 74,
      alignItems: "center",
    },
    categoryVisualWrap: {
      width: 54,
      height: 54,
    },
  });
