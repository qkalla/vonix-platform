import { Ionicons } from "@expo/vector-icons";
import { ActiveFoodOrdersDrawer } from "@/components/ActiveFoodOrdersDrawer";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSelector } from "react-redux";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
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
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style="auto" />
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
          {retailCategories.map((category, index) => (
            <TouchableOpacity
              key={category.id}
              accessibilityRole="button"
              onPress={() => openCatalog(category.id)}
              style={[
                styles.featureCard,
                index === 0
                  ? styles.featureBlue
                  : index === 1
                    ? styles.featureGreen
                    : styles.featureViolet,
              ]}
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
          <Ionicons name="search-outline" size={20} color={Theme.colors.muted} />
          <TextInput
            accessibilityLabel={t("retail.search")}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setQuery}
            placeholder={t("retail.search")}
            placeholderTextColor={Theme.colors.muted}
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
              <Ionicons name="close-circle" size={19} color={Theme.colors.muted} />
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
            <ActivityIndicator color={Theme.colors.blue} />
          </View>
        ) : loadFailed ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={24} color={Theme.colors.muted} />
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
            <Ionicons name="storefront-outline" size={24} color={Theme.colors.muted} />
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
  );
}

function StoreCard({
  store,
  onPress,
}: {
  store: FoodRestaurant;
  onPress: (store: FoodRestaurant) => void;
}) {
  const category = retailCategories.find(
    (item) => item.id === store.retailCategory,
  );
  const [imageUnavailable, setImageUnavailable] = useState(false);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={() => onPress(store)}
      style={styles.storeCard}
    >
      <View style={styles.storeImage}>
        {store.photoAsset || store.photoUrl ? (
          imageUnavailable ? (
            <Ionicons
              name={category?.icon ?? "storefront-outline"}
              size={32}
              color={Theme.colors.blue}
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
            color={Theme.colors.blue}
          />
        )}
      </View>
      <Text numberOfLines={1} style={styles.storeName}>
        {store.name}
      </Text>
      <Text numberOfLines={1} style={styles.storeMeta}>
        {store.town} · {store.region}
      </Text>
      {store.distanceMeters !== undefined ? (
        <Text numberOfLines={1} style={styles.storeMeta}>
          {store.distanceMeters < 1000
            ? `${Math.round(store.distanceMeters)} m`
            : `${(store.distanceMeters / 1000).toFixed(1)} km`} ·{" "}
          {store.deliveryMinutes} min
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { paddingBottom: 28, gap: 20 },
  featureRow: { gap: 10, paddingHorizontal: 16, paddingTop: 8 },
  featureCard: {
    width: 235,
    minHeight: 142,
    overflow: "hidden",
    justifyContent: "center",
    padding: 16,
    borderRadius: 21,
    borderCurve: "continuous",
  },
  featureBlue: { backgroundColor: "#1687F8" },
  featureGreen: { backgroundColor: "#16A784" },
  featureViolet: { backgroundColor: "#7752C8" },
  featureEyebrow: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.1,
    textTransform: "uppercase",
    opacity: 0.85,
  },
  featureTitle: {
    width: "68%",
    marginTop: 9,
    color: "#FFFFFF",
    fontSize: 19,
    lineHeight: 22,
    fontWeight: "900",
  },
  featureSubtitle: {
    width: "68%",
    marginTop: 5,
    color: "#FFFFFF",
    fontSize: 10,
    lineHeight: 14,
    opacity: 0.88,
  },
  featureIcon: {
    position: "absolute",
    right: 15,
    bottom: 17,
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  searchBox: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    paddingHorizontal: 15,
    borderRadius: 18,
    backgroundColor: Theme.colors.surface,
    ...Theme.card,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    color: Theme.colors.text,
    fontSize: 14,
  },
  featureImage: { width: 50, height: 50 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
  },
  sectionTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "900" },
  seeAll: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "800",
  },
  storeRow: { gap: 11, paddingHorizontal: 16 },
  storeCard: { width: 152 },
  storeImage: {
    width: 152,
    height: 112,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: Theme.colors.surface,
    ...Theme.card,
  },
  storeName: {
    marginTop: 7,
    color: Theme.colors.text,
    fontSize: 13,
    fontWeight: "800",
  },
  storeMeta: { marginTop: 3, color: Theme.colors.muted, fontSize: 10 },
  categoryStores: { gap: 10 },
  categoryEmptyText: {
    marginHorizontal: 16,
    color: Theme.colors.muted,
    fontSize: 11,
    lineHeight: 16,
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
    gap: 8,
    marginHorizontal: 16,
    padding: 16,
    borderRadius: 17,
    backgroundColor: Theme.colors.surface,
  },
  emptyText: {
    color: Theme.colors.muted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
});
