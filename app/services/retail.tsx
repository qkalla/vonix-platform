import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { ActiveFoodOrdersDrawer } from "@/components/ActiveFoodOrdersDrawer";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SectionIntroTransition } from "@/components/SectionIntroTransition";
import { sectionArtwork } from "@/constants/sectionArtwork";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import {
  getCuratedRestaurants,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectDestination } from "@/store/vonixSlices";

const retailCategories = [
  {
    id: "shop",
    icon: "bag-handle-outline",
    image: require("@/assets/food/shopping-cart.png"),
  },
  {
    id: "pharmacy",
    icon: "medkit-outline",
    image: require("@/assets/categories/food/pharmacy.png"),
  },
  {
    id: "beauty",
    icon: "color-palette-outline",
    image: require("@/assets/food/beauty-shopping.png"),
  },
] as const satisfies readonly {
  id: "shop" | "pharmacy" | "beauty";
  icon: keyof typeof Ionicons.glyphMap;
  image: number;
}[];

type RetailCategory = (typeof retailCategories)[number]["id"];

export default function RetailServiceScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const deliveryPlace = useSelector(selectDestination);
  const deliveryLocation = deliveryPlace?.location;
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<{
    language: string;
    stores: FoodRestaurant[];
    loading: boolean;
    failed: boolean;
  }>({ language, stores: [], loading: true, failed: false });
  const loading = catalog.language !== language || catalog.loading;
  const loadFailed = catalog.language === language && catalog.failed;
  const stores = useMemo(
    () => (catalog.language === language ? catalog.stores : []),
    [catalog.language, catalog.stores, language],
  );

  useEffect(() => {
    const controller = new AbortController();
    void getCuratedRestaurants(
      language,
      controller.signal,
      deliveryLocation,
    )
      .then(({ restaurants }) => {
        setCatalog({
          language,
          stores: restaurants.filter(
            (restaurant): restaurant is FoodRestaurant & {
              retailCategory: RetailCategory;
            } =>
              restaurant.retailCategory === "shop" ||
              restaurant.retailCategory === "pharmacy" ||
              restaurant.retailCategory === "beauty",
          ),
          loading: false,
          failed: false,
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load retail partners.", cause);
        setCatalog({ language, stores: [], loading: false, failed: true });
      })
    return () => controller.abort();
  }, [
    deliveryLocation,
    language,
  ]);

  const filteredStores = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return stores;
    return stores.filter((store) =>
      [store.name, store.town, store.address]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase().includes(term)),
    );
  }, [query, stores]);
  const openCatalog = (category?: RetailCategory) => {
    selectionHaptic();
    router.push({
      pathname: "/services/food",
      params: category
        ? { category: "grocery", retailCategory: category }
        : { category: "grocery", hub: "market" },
    });
  };

  const openStore = (store: FoodRestaurant) => {
    if (!store.retailCategory) return;
    openCatalog(store.retailCategory);
  };

  return (
    <SectionIntroTransition
      section="retail"
      title={t("retail.title")}
      artwork={sectionArtwork.retail}
    >
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader
        title={t("retail.title")}
        buttonMode="back"
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScrollView
          horizontal
          contentContainerStyle={styles.featureRow}
          showsHorizontalScrollIndicator={false}
        >
          {retailCategories.map((category) => (
            <TouchableOpacity
              key={category.id}
              accessibilityRole="button"
              activeOpacity={0.92}
              onPress={() => openCatalog(category.id)}
              style={styles.featureCard}
            >
              <Text numberOfLines={2} style={styles.featureTitle}>
                {t(`retail.${category.id}`)}
              </Text>
              <Text numberOfLines={2} style={styles.featureSubtitle}>
                {t(`retail.${category.id}Subtitle`)}
              </Text>
              <View style={styles.featureIcon}>
                <Image
                  accessible={false}
                  source={category.image}
                  resizeMode="contain"
                  style={styles.featureImage}
                />
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={20} color={tokens.colors.muted} />
          <TextInput
            accessibilityLabel={t("retail.search")}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder={t("retail.search")}
            placeholderTextColor={tokens.colors.muted}
            returnKeyType="search"
            style={styles.searchInput}
            value={query}
          />
          {query.length > 0 ? (
            <TouchableOpacity
              accessibilityLabel={t("search.clear")}
              accessibilityRole="button"
              onPress={() => setQuery("")}
            >
              <Ionicons name="close-circle" size={19} color={tokens.colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("retail.storesNearby")}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => openCatalog()}
          >
            <Text style={styles.seeAll}>{t("retail.viewAll")}</Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={tokens.colors.blue} />
          </View>
        ) : loadFailed ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={24} color={tokens.colors.muted} />
            <Text style={styles.emptyText}>{t("retail.catalogUnavailable")}</Text>
          </View>
        ) : filteredStores.length ? (
          <ScrollView
            horizontal
            contentContainerStyle={styles.storeRow}
            showsHorizontalScrollIndicator={false}
          >
            {filteredStores.map((store) => (
              <StoreCard key={store.id} store={store} onPress={openStore} />
            ))}
          </ScrollView>
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="storefront-outline" size={24} color={tokens.colors.muted} />
            <Text style={styles.emptyText}>
              {query.trim() ? t("retail.noSearchResults") : t("retail.noPartners")}
            </Text>
          </View>
        )}

        {retailCategories.map((category) => {
          const categoryStores = filteredStores.filter(
            (store) => store.retailCategory === category.id,
          );
          if (query.trim() && categoryStores.length === 0) return null;
          return (
            <View key={category.id} style={styles.categoryStores}>
              <View style={styles.sectionHeading}>
                <Text style={styles.sectionTitle}>
                  {t(`retail.${category.id}`)}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => openCatalog(category.id)}
                >
                  <Text style={styles.seeAll}>{t("retail.viewAll")}</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                horizontal
                contentContainerStyle={styles.storeRow}
                showsHorizontalScrollIndicator={false}
              >
                {categoryStores.map((store) => (
                  <StoreCard key={store.id} store={store} onPress={openStore} />
                ))}
              </ScrollView>
              {categoryStores.length === 0 ? (
                <Text style={styles.categoryEmptyText}>
                  {t("retail.noPartners")}
                </Text>
              ) : null}
            </View>
          );
        })}

      </ScrollView>
      <ActiveFoodOrdersDrawer mode="store" />
    </SafeAreaView>
    </SectionIntroTransition>
  );
}

function StoreCard({
  store,
  onPress,
}: {
  store: FoodRestaurant;
  onPress: (store: FoodRestaurant) => void;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const category = retailCategories.find(
    (item) => item.id === store.retailCategory,
  );
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const location = [store.town, store.region]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(" · ");
  const deliveryDetails = [
    store.distanceMeters !== undefined
      ? store.distanceMeters < 1000
        ? `${Math.round(store.distanceMeters)} m`
        : `${(store.distanceMeters / 1000).toFixed(1)} km`
      : null,
    Number.isFinite(store.deliveryMinutes)
      ? `${store.deliveryMinutes} min`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.92}
      onPress={() => onPress(store)}
      style={styles.storeCard}
    >
      <View style={styles.storeImage}>
        {store.photoAsset || store.photoUrl ? (
          imageUnavailable ? (
            <Ionicons
              name={category?.icon ?? "storefront-outline"}
              size={32}
              color={tokens.colors.blue}
            />
          ) : (
            <Image
              onError={() => setImageUnavailable(true)}
              resizeMode={store.photoAsset ? "contain" : "cover"}
              source={store.photoAsset ?? { uri: store.photoUrl }}
              style={StyleSheet.absoluteFill}
            />
          )
        ) : (
          <Ionicons
            name={category?.icon ?? "storefront-outline"}
            size={32}
            color={tokens.colors.blue}
          />
        )}
      </View>
      <Text numberOfLines={1} style={styles.storeName}>
        {store.name}
      </Text>
      {location ? (
        <Text numberOfLines={1} style={styles.storeMeta}>
          {location}
        </Text>
      ) : null}
      {deliveryDetails ? (
        <Text numberOfLines={1} style={styles.storeMeta}>
          {deliveryDetails}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md },
  featureRow: {
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.sm,
  },
  featureCard: {
    width: 244,
    minHeight: 148,
    overflow: "hidden",
    justifyContent: "center",
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderCurve: "continuous",
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  featureEyebrow: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    opacity: 0.85,
  },
  featureTitle: {
    width: "58%",
    marginTop: tokens.spacing.sm,
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "600",
  },
  featureSubtitle: {
    width: "58%",
    marginTop: tokens.spacing.xs,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
    opacity: 1,
  },
  featureIcon: {
    position: "absolute",
    right: tokens.spacing.sm,
    top: tokens.spacing.sm,
    width: 98,
    height: 112,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginHorizontal: tokens.spacing.screen,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  searchInput: {
    flex: 1,
    paddingVertical: tokens.spacing.sm,
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
  },
  featureImage: { width: 92, height: 104 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: tokens.spacing.screen,
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  seeAll: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  storeRow: { gap: tokens.spacing.md, paddingHorizontal: tokens.spacing.screen },
  storeCard: { width: 168 },
  storeImage: {
    width: 168,
    height: 124,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  storeName: {
    marginTop: tokens.spacing.sm,
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  storeMeta: {
    marginTop: tokens.spacing.xxs,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  categoryStores: { gap: tokens.spacing.sm },
  categoryEmptyText: {
    marginHorizontal: tokens.spacing.screen,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  stateBox: {
    height: 118,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    minHeight: 94,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    marginHorizontal: tokens.spacing.screen,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
  },
  emptyText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
    textAlign: "center",
  },
});
