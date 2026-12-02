import { useLocalSearchParams, useRouter } from "expo-router";
import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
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
import { SHOP_VERTICALS, getShopVertical, matchShopVertical, type ShopVerticalId } from "@/constants/shopCatalog";
import { resolveStorefrontCategories, getActivityDefinition } from "@/constants/activityCategories";
import { getIconForText } from "@/constants/categoryIcons";
import { storeRatingLabel } from "@/services/storePresentation";
import type { ImageSourcePropType } from "react-native";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";

type RetailCategory = ShopVerticalId | "grocery" | "all";

const isShopVerticalId = (value: string | null | undefined): value is ShopVerticalId =>
  Boolean(value) && Boolean(getShopVertical(value));

const shopPlaceholder = (
  category: RetailCategory,
  t: (key: string) => string,
) => {
  if (category === "grocery") return t("retail.searchGroceries");
  if (category === "all") return t("retail.searchShops");
  const label = getShopVertical(category)?.label;
  return label
    ? t("retail.searchVertical").replace("{label}", label)
    : t("retail.searchShops");
};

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
  const [selectedCategory, setSelectedCategory] = useState<RetailCategory>("all");
  const [stores, setStores] = useState<FoodRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [catalogTerms, setCatalogTerms] = useState<string[]>([]);

  // A vertical passed in the route always wins over the local selection.
  const verticalParam: RetailCategory | null = isShopVerticalId(vertical) ? vertical : null;
  const activeCategory: RetailCategory = verticalParam ?? selectedCategory;
  // "grocery" is a real subset of the catalog but not a 15-shop vertical, so it
  // must never be resolved through getShopVertical — that would throw.
  const activeVertical =
    activeCategory === "all" || activeCategory === "grocery"
      ? null
      : getShopVertical(activeCategory);

  // Load the curated store list once per language / delivery location.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    getCuratedRestaurants(language, controller.signal, deliveryLocation)
      .then((result) => {
        if (cancelled) return;
        const shops = result.restaurants.filter(
          (store) => store.category === "grocery" || Boolean(store.retailCategory),
        );
        setStores(shops);
        setLoadFailed(!shops.length);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
    // Coordinates are primitives so the effect only re-runs on real movement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, deliveryLocation?.lat, deliveryLocation?.lng]);

  const filteredStores = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const scoped = stores.filter(
      (store) => activeCategory === "all" || store.retailCategory === activeCategory,
    );
    if (!term) return scoped;
    return scoped.filter((store) =>
      [store.name, store.town, store.address]
        .filter(Boolean)
        .some((value) => value?.toLocaleLowerCase().includes(term)),
    );
  }, [activeCategory, query, stores]);

  const openCatalog = (category?: ShopVerticalId | "grocery") => {
    selectionHaptic();
    router.push({
      pathname: "/services/food",
      params: category && category !== "grocery"
        ? { category: "grocery", retailCategory: category }
        : { category: "grocery", hub: "market" },
    });
  };

  /** Cleanup: the catalog is the vertical-wide browse view, a store opens its own menu. */
  const openStore = (store: FoodRestaurant) => {
    const vertical = store.retailCategory ? getShopVertical(store.retailCategory) : undefined;
    const subcategory = matchShopVertical(store.name, store.retailCategory)?.subcategory?.id;
    selectionHaptic();
    router.push({
      pathname: "/services/food",
      params: {
        category: "grocery",
        store: store.id,
        ...(vertical ? { retailCategory: vertical.id } : { hub: "market" }),
        ...(subcategory ? { subcategory } : {}),
      },
    });
  };

  const openOrders = () => {
    selectionHaptic();
    router.push("/(tabs)/activity");
  };

  /** Category rail: "All" plus every shop vertical, same proportions. */
  const railItems: {
    id: ShopVerticalId | "all";
    label: string;
    icon?: ImageSourcePropType;
    iconName?: keyof typeof Ionicons.glyphMap;
  }[] = [
    { id: "all", label: "All", iconName: "grid-outline" },
    // Every vertical exposes either a unique studio PNG or a distinct Ionicon,
    // so no two chips ever share the same artwork.
    ...SHOP_VERTICALS.map((vertical) => ({
      id: vertical.id,
      label: vertical.label,
      icon: vertical.icon,
      iconName: vertical.iconName,
    })),
  ];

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
          <IconButton
            accessibilityLabel={t("tabs.orders")}
            icon="receipt-outline"
            tone="ghost"
            iconSize={22}
            iconColor={tokens.colors.text}
            onPress={openOrders}
          />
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
        accessibilityLabel={shopPlaceholder(activeCategory, t)}
        value={query}
        onChangeText={setQuery}
        placeholder={shopPlaceholder(activeCategory, t)}
        onClear={() => setQuery("")}
        style={styles.listingSearchBar}
      />
      <ScrollView
        horizontal
        contentContainerStyle={styles.browseRow}
        showsHorizontalScrollIndicator={false}
      >
        {railItems.map((item) => {
          const active = activeCategory === item.id;
          return (
            <TapScale
              key={item.id}
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              haptic={false}
              onPress={() => {
                selectionHaptic();
                // Keep the route param and the rail in sync so the highlighted
                // chip always matches the stores actually shown.
                router.setParams({ vertical: item.id === "all" ? undefined : item.id });
                setSelectedCategory(item.id);
              }}
              style={styles.browseItem}
            >
              <View style={styles.categoryIconBox}>
                {item.icon ? (
                  <Image
                    accessible={false}
                    source={item.icon}
                    resizeMode="contain"
                    style={styles.categoryArtwork}
                  />
                ) : (
                  <Ionicons
                    name={item.iconName ?? "grid-outline"}
                    size={26}
                    color={tokens.colors.textMuted}
                  />
                )}
              </View>
              <Text numberOfLines={1} style={[styles.browseLabel, active && styles.browseLabelActive]}>
                {item.label}
              </Text>
              {active ? <View style={styles.browseUnderline} /> : null}
            </TapScale>
          );
        })}
      </ScrollView>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {activeVertical ? (
          <View style={styles.pillSection}>
            <Text style={styles.sectionSubtitle}>
              {getActivityDefinition(activeVertical.id)?.label ?? activeVertical.label}
            </Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.pillRow}
              showsHorizontalScrollIndicator={false}
            >
              {resolveStorefrontCategories(activeVertical.id as any, catalogTerms).map((cat) => (
                <TapScale
                  key={cat.id}
                  accessibilityLabel={cat.label}
                  haptic={false}
                  onPress={() => {
                    selectionHaptic();
                    setCatalogTerms((prev) =>
                      prev.includes(cat.id) ? prev.filter((id) => id !== cat.id) : [...prev, cat.id],
                    );
                  }}
                  style={[styles.pill, cat.id === "all" ? styles.pillActive : {}]}
                >
                  <Text numberOfLines={1} style={[styles.pillText, { color: tokens.colors.text }]}>
                    {cat.label}
                  </Text>
                </TapScale>
              ))}
            </ScrollView>
          </View>
        ) : null}
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>
            {activeVertical ? activeVertical.label : t("retail.storesNearby")}
          </Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => openCatalog()}>
            <Text style={styles.seeAll}>{t("retail.viewAll")}</Text>
          </TouchableOpacity>
        </View>
        {loading ? (
          <View style={styles.grid}>
            <View style={styles.skeletonImage} />
            <View style={styles.skeletonImage} />
            <View style={styles.skeletonImage} />
            <View style={styles.skeletonImage} />
          </View>
        ) : loadFailed ? (
          <View style={styles.emptyState}>
            <Ionicons name="cloud-offline-outline" size={24} color={tokens.colors.textMuted} />
            <Text style={styles.emptyText}>{t("retail.catalogUnavailable")}</Text>
          </View>
        ) : filteredStores.length ? (
          <View style={styles.grid}>
            {filteredStores.map((store) => (
              <View key={store.id} style={styles.gridCell}>
                <StoreCard store={store} onPress={openStore} />
              </View>
            ))}
          </View>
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
  const vertical = store.retailCategory ? getShopVertical(store.retailCategory) : undefined;
  // One district only — dedupe town/region so the label never repeats itself.
  const district = useMemo(() => {
    const parts = [store.town, store.region]
      .map((value) => value?.trim())
      .filter((value): value is string => Boolean(value));
    const unique = [...new Set(parts)];
    if (unique.length === 1) return unique[0];
    return unique[unique.length - 1] ?? null;
  }, [store.region, store.town]);
  const distance = store.distanceMeters === undefined
    ? null
    : store.distanceMeters < 1000
      ? `${Math.round(store.distanceMeters)} m`
      : `${(store.distanceMeters / 1000).toFixed(1)} km`;
  const details = [
    vertical?.label ?? (store.retailCategory === "grocery" ? "Grocery" : null),
    distance,
  ].filter(Boolean).join(" · ");
  const fallbackIcon = vertical?.icon ?? getIconForText(store.name, details);

  return (
    <TapScale
      accessibilityLabel={`${store.name}${storeRatingLabel(store) ? `, ${storeRatingLabel(store)} stars` : ""}`}
      haptic={false}
      onPress={() => onPress(store)}
      scaleTo={0.98}
      style={styles.storeCard}
    >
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
            {fallbackIcon ? (
              <Image accessible={false} source={fallbackIcon} resizeMode="contain" style={styles.storeFallbackIcon} />
            ) : (
              <Text style={styles.storeInitial}>{store.name.trim().charAt(0).toLocaleUpperCase()}</Text>
            )}
          </View>
        )}
        {store.deliveryMinutes > 0 ? (
          <View style={styles.deliveryTimePill}>
            <Text style={styles.deliveryTimeText}>〜{store.deliveryMinutes} min</Text>
          </View>
        ) : null}
        <TapScale
          accessibilityLabel={favorite ? "Remove favorite" : "Add favorite"}
          haptic={false}
          onPress={() => setFavorite((value) => !value)}
          style={styles.favoriteButton}
        >
          <Ionicons name={favorite ? "heart" : "heart-outline"} size={17} color={favorite ? tokens.colors.danger : tokens.colors.text} />
        </TapScale>
      </View>
      <Text numberOfLines={1} style={styles.storeName}>{store.name}</Text>
      {(() => {
        const ratingLabel = storeRatingLabel(store);
        return (
          <View style={styles.storeMetaRow}>
            {ratingLabel ? (
              <>
                <Ionicons name="star" size={12} color={tokens.colors.textMuted} />
                <Text style={styles.storeMeta}>{ratingLabel}</Text>
              </>
            ) : null}
            {details ? (
              <Text numberOfLines={1} style={styles.storeMeta}>
                {ratingLabel ? `· ${details}` : details}
              </Text>
            ) : null}
          </View>
        );
      })()}
      {district ? <Text numberOfLines={1} style={styles.storeDistrict}>{district}</Text> : null}
    </TapScale>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md, paddingHorizontal: tokens.spacing.md },
  addressRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs },
  addressText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  listingSearchBar: { marginHorizontal: tokens.spacing.md, marginTop: tokens.spacing.xs },
  browseRow: { gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, paddingRight: tokens.spacing.md },
  browseItem: { width: 64, minHeight: 78, alignItems: "center", gap: tokens.spacing.xxs, paddingVertical: tokens.spacing.xxs },
  categoryIconBox: { width: 52, height: 52, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.transparent },
  categoryArtwork: { width: 44, height: 44 },
  browseLabel: { maxWidth: 68, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500", textAlign: "center" },
  browseLabelActive: { color: tokens.colors.blue },
  browseUnderline: { width: 30, height: 2, borderRadius: 1, backgroundColor: tokens.colors.blue },
  pillSection: { marginHorizontal: tokens.spacing.md, marginTop: tokens.spacing.xs },
  sectionSubtitle: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
    marginBottom: tokens.spacing.xs,
  },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, fontWeight: "600" },
  seeAll: { color: tokens.colors.blue, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.sm },
  gridCell: { width: "48.2%" },
  pillRow: { gap: tokens.spacing.xs, paddingRight: tokens.spacing.md },
  pill: {
    minHeight: 32,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surfaceMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
  },
  pillActive: {
    backgroundColor: tokens.colors.blue,
    borderColor: tokens.colors.blue,
  },
  pillText: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  storeCard: { gap: tokens.spacing.xxs },
  storeMetaRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  storeFallbackIcon: { width: 44, height: 44 },
  storeImage: { width: "100%", aspectRatio: 16 / 10, position: "relative", borderRadius: tokens.radii.photo, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  storeSkeleton: { ...StyleSheet.absoluteFill, backgroundColor: tokens.colors.surfaceMuted },
  storePlaceholder: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  storeInitial: { color: tokens.colors.textMuted, fontSize: 40, fontWeight: "600" },
  deliveryTimePill: { position: "absolute", top: tokens.spacing.sm, left: tokens.spacing.sm, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.surface },
  deliveryTimeText: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  favoriteButton: { position: "absolute", top: tokens.spacing.sm, right: tokens.spacing.sm, width: 36, height: 36, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surface },
  storeName: { marginTop: tokens.spacing.xs, color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  storeMeta: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  storeDistrict: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  skeletonImage: {
    width: "48.2%",
    aspectRatio: 16 / 10,
    borderRadius: tokens.radii.photo,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  emptyState: { minHeight: 94, alignItems: "center", justifyContent: "center", gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surface },
  emptyText: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.label.lineHeight, textAlign: "center" },
});
