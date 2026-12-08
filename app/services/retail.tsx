import { useLocalSearchParams, useRouter, useFocusEffect } from "expo-router";
import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Image, RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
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
import type { ImageSourcePropType } from "react-native";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { StoreCard as CommerceStoreCard } from "@/components/commerce/StoreCard";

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
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [catalogTerms, setCatalogTerms] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(() => new Set());

  // A vertical passed in the route always wins over the local selection.
  const verticalParam: RetailCategory | null = isShopVerticalId(vertical) ? vertical : null;
  const activeCategory: RetailCategory = verticalParam ?? selectedCategory;
  // "grocery" is a real subset of the catalog but not a 15-shop vertical, so it
  // must never be resolved through getShopVertical — that would throw.
  const activeVertical =
    activeCategory === "all" || activeCategory === "grocery"
      ? null
      : getShopVertical(activeCategory);

  const loadStores = useCallback(
    async (fresh = false, signal?: AbortSignal) => {
      try {
        if (!fresh) setLoading(true);
        const result = await getCuratedRestaurants(
          language,
          signal,
          deliveryLocation,
          { fresh },
        );
        if (signal?.aborted) return;
        const availableStores = result.restaurants.filter(
          (store) => store.category === "grocery" || Boolean(store.retailCategory),
        );
        setStores(availableStores);
        setLoadFailed(false);
      } catch {
        if (signal?.aborted) return;
        setLoadFailed(true);
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [deliveryLocation, language],
  );

  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      void loadStores(true, controller.signal);
      return () => controller.abort();
    }, [loadStores]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadStores(true);
    });
    return () => subscription.remove();
  }, [loadStores]);

  const toggleFavorite = useCallback((storeId: string) => {
    setFavorites((previous) => {
      const next = new Set(previous);
      if (next.has(storeId)) next.delete(storeId);
      else next.add(storeId);
      return next;
    });
  }, []);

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
    icon: ImageSourcePropType;
  }[] = [
    {
      id: "all",
      label: "All",
      icon: require("@/assets/3d/categories/hub_boutiques.png"),
    },
    ...SHOP_VERTICALS.map((vertical) => ({
      id: vertical.id,
      label: vertical.label,
      icon: vertical.icon,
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
              style={[
                styles.browseItem,
                active && {
                  borderWidth: 2,
                  borderColor: tokens.colors.blue,
                  backgroundColor: darkMode ? "#0B1624" : "#EBF3FF",
                },
              ]}
            >
              <View style={styles.categoryIconBox}>
                <Image
                  accessible={false}
                  source={item.icon}
                  resizeMode="contain"
                  style={styles.categoryArtwork}
                />
              </View>
              <Text numberOfLines={2} style={[styles.browseLabel, active && styles.browseLabelActive]}>
                {item.label}
              </Text>
            </TapScale>
          );
        })}
      </ScrollView>
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadStores(true);
            }}
            tintColor={tokens.colors.blue}
          />
        }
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
                <CommerceStoreCard
                  store={store}
                  onPress={openStore}
                  isFavorite={favorites.has(store.id)}
                  onToggleFavorite={toggleFavorite}
                />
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

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { paddingBottom: tokens.spacing.lg, gap: tokens.spacing.md, paddingHorizontal: tokens.spacing.md },
  addressRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs },
  addressText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  listingSearchBar: { marginHorizontal: tokens.spacing.md, marginTop: tokens.spacing.xs },
  browseRow: { gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm, paddingBottom: tokens.spacing.xs, paddingRight: tokens.spacing.md },
  browseItem: {
    width: 86,
    height: 96,
    borderRadius: 16,
    backgroundColor: "#F5F6F8",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginRight: tokens.spacing.xs,
  },
  categoryIconBox: { width: 54, height: 54, alignItems: "center", justifyContent: "center" },
  categoryArtwork: { width: 54, height: 54 },
  browseLabel: { maxWidth: 78, color: tokens.colors.text, fontSize: 12, fontWeight: "600", textAlign: "center", lineHeight: 14 },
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
  grid: { flexDirection: "column", gap: tokens.spacing.md },
  gridCell: { width: "100%" },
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
  skeletonImage: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderRadius: tokens.radii.photo,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  emptyState: { minHeight: 94, alignItems: "center", justifyContent: "center", gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surface },
  emptyText: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.label.lineHeight, textAlign: "center" },
});
