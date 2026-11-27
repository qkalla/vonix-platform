import { useLocalSearchParams, useRouter } from "expo-router";
import { AppText as Text, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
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
import { useLiveOrigin } from "@/hooks/useLiveOrigin";

const retailCategories = ["shop", "pharmacy", "beauty"] as const;
type RetailCategory = (typeof retailCategories)[number];

const retailCategoryAssets: Record<RetailCategory | "all", number> = {
  all: require("@/assets/categories/food/hub_boutiques.png"),
  shop: require("@/assets/categories/food/sub_electronics.png"),
  pharmacy: require("@/assets/categories/food/sub_vitamins.png"),
  beauty: require("@/assets/categories/food/sub_skincare.png"),
};

const searchPlaceholder = (category?: RetailCategory) =>
  category === "pharmacy" ? "Medicines, vitamins..."
    : category === "beauty" ? "Salons and services"
      : category === "shop" ? "Search shops"
        : "Search groceries";

export default function RetailServiceScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  // Auto GPS origin keeps the delivery header truthful while the store resolves.
  const { origin: liveOrigin, label: liveOriginLabel } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const deliveryLocation = deliveryPlace?.location;
  const [query, setQuery] = useState("");
  const { vertical } = useLocalSearchParams<{ vertical?: string }>();
  const verticalParam = typeof vertical === "string" && (retailCategories as readonly string[]).includes(vertical)
    ? (vertical as RetailCategory)
    : null;
  const [selectedCategory, setSelectedCategory] = useState<RetailCategory | "all">(verticalParam ?? "all");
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

  // A vertical passed in the route always wins over the local selection.
  const activeCategory = verticalParam ?? selectedCategory;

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
        right={
          <TouchableOpacity
            onPress={() => {
              selectionHaptic();
              router.push("/(tabs)/activity");
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="receipt-outline" size={22} color={tokens.colors.blue} />
          </TouchableOpacity>
        }
      />
      <TouchableOpacity
        accessibilityLabel={liveOriginLabel}
        accessibilityRole="button"
        onPress={() => {
          selectionHaptic();
          router.push({ pathname: "/location-picker", params: { target: "destination" } });
        }}
        style={styles.addressRow}
      >
        <Ionicons name="location-outline" size={17} color={tokens.colors.blue} />
        <Text numberOfLines={1} style={styles.addressText}>
          {deliveryPlace?.description ?? liveOriginLabel}
        </Text>
        <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
      </TouchableOpacity>
      <SearchBar
        accessibilityLabel={searchPlaceholder(activeCategory === "all" ? undefined : activeCategory)}
        value={query}
        onChangeText={setQuery}
        placeholder={searchPlaceholder(activeCategory === "all" ? undefined : activeCategory)}
        onClear={() => setQuery("")}
        style={styles.listingSearchBar}
      />
      <ScrollView
        horizontal
        contentContainerStyle={styles.browseRow}
        showsHorizontalScrollIndicator={false}
      >
        {(["all", ...retailCategories] as const).map((category) => {
          const active = activeCategory === category;
          const label = category === "all" ? t("retail.viewAll") : t(`retail.${category}`);
          return (
            <TouchableOpacity
              key={category}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                selectionHaptic();
                setSelectedCategory(category);
              }}
              style={styles.browseItem}
            >
              <View style={styles.categoryIconBox}>
                {category === "all" ? (
                  <Ionicons name="grid-outline" size={24} color={tokens.colors.textMuted} />
                ) : (
                  <Image
                    accessible={false}
                    source={retailCategoryAssets[category]}
                    resizeMode="contain"
                    style={styles.categoryArtwork}
                  />
                )}
              </View>
              <Text numberOfLines={1} style={[styles.browseLabel, active && styles.browseLabelActive]}>
                {label}
              </Text>
              {active ? <View style={styles.browseUnderline} /> : null}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>{t("retail.storesNearby")}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => openCatalog()}>
            <Text style={styles.seeAll}>{t("retail.viewAll")}</Text>
          </TouchableOpacity>
        </View>
        {loading ? (
          <View style={styles.skeletonList}>
            <View style={styles.skeletonImage} />
            <View style={styles.skeletonImage} />
          </View>
        ) : loadFailed ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={24} color={tokens.colors.textMuted} />
            <Text style={styles.emptyText}>{t("retail.catalogUnavailable")}</Text>
          </View>
        ) : filteredStores.length ? (
          filteredStores
            .filter((store) => activeCategory === "all" || store.retailCategory === activeCategory)
                        .map((store) => <StoreCard key={store.id} store={store} onPress={openStore} />)
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="storefront-outline" size={24} color={tokens.colors.textMuted} />
            <Text style={styles.emptyText}>
              {query.trim() ? t("retail.noSearchResults") : t("retail.noPartners")}
            </Text>
          </View>
        )}
      </ScrollView>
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [imageLoading, setImageLoading] = useState(Boolean(store.photoUrl));
  const [imageUnavailable, setImageUnavailable] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const distance = store.distanceMeters === undefined
    ? null
    : (store.distanceMeters / 1000).toFixed(1);
  const details = [
    store.rating > 0 ? store.rating.toFixed(1) : null,
    store.retailCategory ?? null,
    distance ? `${distance} km` : null,
  ].filter(Boolean).join(" · ");
  return (
    <TouchableOpacity accessibilityRole="button" activeOpacity={0.92} onPress={() => onPress(store)} style={styles.storeCard}>
      <View style={styles.storeImage}>
        {imageLoading && store.photoUrl ? <View style={styles.storeSkeleton} /> : null}
        {store.photoUrl && !imageUnavailable ? (
          <Image
            accessible={false}
            source={{ uri: store.photoUrl }}
            resizeMode="cover"
            onLoadEnd={() => setImageLoading(false)}
            onError={() => {
              setImageLoading(false);
              setImageUnavailable(true);
            }}
            style={StyleSheet.absoluteFill}
          />
        ) : store.photoAsset && !imageUnavailable ? (
          <Image accessible={false} source={store.photoAsset} resizeMode="cover" onError={() => setImageUnavailable(true)} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={styles.storePlaceholder}>
            <Text style={styles.storeInitial}>{store.name.trim().charAt(0).toLocaleUpperCase()}</Text>
          </View>
        )}
        <View style={styles.deliveryTimePill}>
          <Text style={styles.deliveryTimeText}>〜{store.deliveryMinutes} min</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={favorite ? "Remove favorite" : "Add favorite"}
          onPress={() => setFavorite((value) => !value)}
          style={styles.favoriteButton}
        >
          <Ionicons name={favorite ? "heart" : "heart-outline"} size={18} color={favorite ? tokens.colors.danger : tokens.colors.text} />
        </TouchableOpacity>
      </View>
      <Text numberOfLines={1} style={styles.storeName}>{store.name}</Text>
      {details ? <Text numberOfLines={1} style={styles.storeMeta}>{details}</Text> : null}
      {store.town?.trim() ? <Text numberOfLines={1} style={styles.storeDistrict}>{store.town.trim()}</Text> : null}
    </TouchableOpacity>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md, paddingHorizontal: tokens.spacing.md },
  addressRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs },
  addressText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  listingSearchBar: { marginHorizontal: tokens.spacing.md, marginTop: tokens.spacing.xs },
  browseRow: { gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, paddingRight: tokens.spacing.md },
  browseItem: { width: 68, minHeight: 92, alignItems: "center", gap: tokens.spacing.xxs, paddingVertical: tokens.spacing.xxs },
  categoryIconBox: { width: 60, height: 60, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.transparent },
  categoryArtwork: { width: 52, height: 52 },
  browseLabel: { maxWidth: 68, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500", textAlign: "center" },
  browseLabelActive: { color: tokens.colors.blue },
  browseUnderline: { width: 30, height: 2, borderRadius: 1, backgroundColor: tokens.colors.blue },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, fontWeight: "600" },
  seeAll: { color: tokens.colors.blue, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  storeCard: { gap: tokens.spacing.xxs },
  storeImage: { height: 180, position: "relative", borderRadius: tokens.radii.photo, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  storeSkeleton: { ...StyleSheet.absoluteFill, backgroundColor: tokens.colors.surfaceMuted },
  storePlaceholder: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  storeInitial: { color: tokens.colors.textMuted, fontSize: 40, fontWeight: "600" },
  deliveryTimePill: { position: "absolute", top: tokens.spacing.sm, left: tokens.spacing.sm, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.surface },
  deliveryTimeText: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  favoriteButton: { position: "absolute", top: tokens.spacing.sm, right: tokens.spacing.sm, width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surface },
  storeName: { marginTop: tokens.spacing.xs, color: tokens.colors.text, fontSize: tokens.typography.cardTitleCompact.fontSize, fontWeight: "600" },
  storeMeta: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  storeDistrict: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  skeletonList: { gap: tokens.spacing.md },
  skeletonImage: { height: 180, borderRadius: tokens.radii.photo, backgroundColor: tokens.colors.surfaceMuted },
  emptyState: { minHeight: 94, alignItems: "center", justifyContent: "center", gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surface },
  emptyText: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.label.lineHeight, textAlign: "center" },
});
