import {
  AppText as Text,
  Dialog,
  EmptyState,
  ErrorState,
  SearchBar,
  SecondaryButton,
  SectionHeader,
  StickyCartBar,
} from "@/components/ui";
import {
  ItemBottomSheet,
  type ItemSheetSelection,
} from "@/components/commerce/ItemBottomSheet";
import { ProductGridCard } from "@/components/commerce/ProductCards";
import {
  CommerceOfflineBanner,
  ProductGridSkeleton,
} from "@/components/commerce/Skeletons";
import { customerFacingMenu } from "@/components/commerce/catalogItems";
import { StoreCard } from "@/components/commerce/StoreCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { getIconForText } from "@/constants/categoryIcons";
import { sortStoresByArea } from "@/constants/yerevanCatalog";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import {
  draftBasketFromCart,
  loadDraftBaskets,
  saveDraftBasket,
  type DraftBasket,
} from "@/services/draftBaskets";
import {
  getCuratedRestaurants,
  getRestaurantMenu,
  type FoodMenuItem,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AppState,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function PharmacyScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const { origin: liveOrigin, label: liveOriginLabel } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pharmacies, setPharmacies] = useState<FoodRestaurant[]>([]);
  const [products, setProducts] = useState<FoodMenuItem[]>([]);
  const [menuUnavailable, setMenuUnavailable] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());

  const [activeBasket, setActiveBasket] = useState<DraftBasket | null>(null);
  const [sheetItem, setSheetItem] = useState<FoodMenuItem | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<ItemSheetSelection | null>(
    null,
  );

  const primaryPharmacy = pharmacies[0] ?? null;

  const productSections = useMemo(() => {
    const sections = new Map<string, string>();
    for (const product of products) {
      const section = product.sectionName?.trim();
      if (!section || /^(en|ru|hy|fr)$/i.test(section)) continue;
      const key = section.toLowerCase();
      if (!sections.has(key)) sections.set(key, section);
    }
    return Array.from(sections.values());
  }, [products]);

  const refreshBaskets = useCallback(async () => {
    const all = await loadDraftBaskets();
    setActiveBasket(all[0] ?? null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refreshBaskets();
    }, [refreshBaskets]),
  );

  const loadPharmacy = useCallback(
    async (isRefresh = false) => {
      try {
        if (!isRefresh) setLoading(true);
        setError(null);
        const catalog = await getCuratedRestaurants(
          language,
          undefined,
          deliveryPlace?.location,
          { fresh: isRefresh },
        );
        const filtered = sortStoresByArea(
          catalog.restaurants.filter((r) => r.retailCategory === "pharmacy"),
          deliveryPlace?.location,
          deliveryPlace?.description || liveOriginLabel,
        );
        setPharmacies(filtered);
        if (filtered[0]) {
          const menuRes = await getRestaurantMenu(filtered[0].id, language);
          const customerMenu = customerFacingMenu(menuRes);
          setProducts(customerMenu.items);
          setMenuUnavailable(customerMenu.unavailable);
        } else {
          setProducts([]);
          setMenuUnavailable(false);
        }
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not load pharmacy.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [language],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPharmacy(true);
    }, [loadPharmacy]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadPharmacy(true);
    });
    return () => subscription.remove();
  }, [loadPharmacy]);

  const visibleProducts = useMemo(() => {
    let list = products;
    if (selectedCategory) {
      list = list.filter(
        (p) =>
          (p.sectionName ?? "").toLowerCase() === selectedCategory.toLowerCase(),
      );
    }
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q),
      );
    }
    return list;
  }, [products, selectedCategory, searchQuery]);

  const basketForPrimary =
    primaryPharmacy && activeBasket?.merchantId === primaryPharmacy.id
      ? activeBasket
      : null;

  const quantityForItem = useCallback(
    (itemId: string) => {
      if (!basketForPrimary) return 0;
      return basketForPrimary.items
        .filter((l) => l.menuItemId === itemId)
        .reduce((sum, l) => sum + l.quantity, 0);
    },
    [basketForPrimary],
  );

  const commitSelection = useCallback(
    async (selection: ItemSheetSelection, forceNewStore = false) => {
      if (!primaryPharmacy) return;
      const all = await loadDraftBaskets();
      const currentOther = all.find(
        (b) => b.merchantId !== primaryPharmacy.id && b.itemCount > 0,
      );
      if (currentOther && !forceNewStore) {
        setPendingSwitch(selection);
        return;
      }

      const existing =
        forceNewStore || !basketForPrimary ? [] : [...basketForPrimary.items];
      const addonKey = selection.addons.map((a) => a.id).sort().join(",");
      const key = `${selection.item.id}-${addonKey}`;
      const idx = existing.findIndex((l) => l.key === key);
      if (idx >= 0) {
        existing[idx] = {
          ...existing[idx],
          quantity: existing[idx].quantity + selection.quantity,
        };
      } else {
        existing.push({
          key,
          menuItemId: selection.item.id,
          quantity: selection.quantity,
          selectedAddons: selection.selectedAddons,
          item: selection.item,
          addons: selection.addons,
        });
      }

      const nextDraft = draftBasketFromCart({
        merchantId: primaryPharmacy.id,
        merchantName: primaryPharmacy.name,
        merchantImageUrl: primaryPharmacy.photoUrl ?? null,
        storeCategory: primaryPharmacy.category,
        retailCategory: primaryPharmacy.retailCategory ?? "pharmacy",
        items: existing,
        deliveryMinutes: primaryPharmacy.deliveryMinutes,
      });
      if (nextDraft) {
        await saveDraftBasket(nextDraft);
        setActiveBasket(nextDraft);
      }
    },
    [primaryPharmacy, basketForPrimary],
  );

  const updateQuickQty = useCallback(
    async (item: FoodMenuItem, delta: number) => {
      if (!primaryPharmacy || !basketForPrimary) return;
      const key = `${item.id}-`;
      const nextItems = basketForPrimary.items
        .map((l) =>
          l.menuItemId === item.id || l.key === key
            ? { ...l, quantity: l.quantity + delta }
            : l,
        )
        .filter((l) => l.quantity > 0);
      const nextDraft = draftBasketFromCart({
        merchantId: primaryPharmacy.id,
        merchantName: primaryPharmacy.name,
        merchantImageUrl: primaryPharmacy.photoUrl ?? null,
        storeCategory: primaryPharmacy.category,
        retailCategory: primaryPharmacy.retailCategory ?? "pharmacy",
        items: nextItems,
        deliveryMinutes: primaryPharmacy.deliveryMinutes,
      });
      if (nextDraft) {
        await saveDraftBasket(nextDraft);
        setActiveBasket(nextDraft);
      } else {
        setActiveBasket(null);
      }
    },
    [primaryPharmacy, basketForPrimary],
  );

  const productRows = useMemo(() => {
    const pairs: FoodMenuItem[][] = [];
    for (let i = 0; i < visibleProducts.length; i += 2) {
      pairs.push(visibleProducts.slice(i, i + 2));
    }
    return pairs;
  }, [visibleProducts]);

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("food.pharmacyTitle")} buttonMode="back" />

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadPharmacy(true);
            }}
            tintColor={tokens.colors.primary}
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          activeBasket && activeBasket.itemCount > 0
            ? { paddingBottom: 96 }
            : undefined,
        ]}
      >
        <CommerceOfflineBanner />

        {/* Prominent search bar first */}
        <SearchBar
          accessibilityLabel={t("food.searchPharmacy")}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("food.searchPharmacy")}
          onClear={() => setSearchQuery("")}
        />

        {/* Trust row */}
        <View
          style={[
            styles.trustRow,
            { backgroundColor: tokens.colors.successSoft },
          ]}
        >
          <Ionicons
            name="shield-checkmark"
            size={18}
            color={tokens.colors.success}
          />
          <Text
            variant="label"
            weight="semibold"
            style={{ color: tokens.colors.success }}
          >
            {t("food.licensedPharmacies")}
          </Text>
        </View>

        {/* Category tiles */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryRail}
        >
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: selectedCategory === null }}
            onPress={() => {
              selectionHaptic();
              setSelectedCategory(null);
            }}
            style={styles.categoryItem}
          >
            <Image
              accessible={false}
              source={require("@/assets/3d/categories/pharmacy.png")}
              resizeMode="contain"
              style={styles.categoryArtwork}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.categoryLabel,
                { color: tokens.colors.textMuted },
                selectedCategory === null && {
                  color: tokens.colors.primary,
                  fontWeight: "700",
                },
              ]}
            >
              {t("food.cat.all")}
            </Text>
            {selectedCategory === null ? (
              <View
                style={[
                  styles.categoryUnderline,
                  { backgroundColor: tokens.colors.primary },
                ]}
              />
            ) : null}
          </TouchableOpacity>
          {productSections.map((section) => {
            const active = selectedCategory === section;
            return (
              <TouchableOpacity
                key={section}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  selectionHaptic();
                  setSelectedCategory(active ? null : section);
                }}
                style={styles.categoryItem}
              >
                <Image
                  accessible={false}
                  source={
                    getIconForText(section) ??
                    require("@/assets/3d/categories/pharmacy.png")
                  }
                  resizeMode="contain"
                  style={styles.categoryArtwork}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.categoryLabel,
                    { color: tokens.colors.textMuted },
                    active && {
                      color: tokens.colors.primary,
                      fontWeight: "700",
                    },
                  ]}
                >
                  {section}
                </Text>
                {active ? (
                  <View
                    style={[
                      styles.categoryUnderline,
                      { backgroundColor: tokens.colors.primary },
                    ]}
                  />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={{ marginTop: 16 }}>
            <ProductGridSkeleton count={4} />
          </View>
        ) : error ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title="Could not load pharmacy"
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadPharmacy()}
            />
          </View>
        ) : menuUnavailable ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title={t("food.menuUnavailable")}
              description={t("retail.catalogUnavailable")}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadPharmacy()}
            />
          </View>
        ) : visibleProducts.length === 0 ? (
          <View style={{ marginTop: 24 }}>
            <EmptyState
              icon="medkit-outline"
              title={
                searchQuery.trim()
                  ? t("food.noMatchingItems")
                  : t("food.menuEmpty")
              }
              description={
                searchQuery.trim()
                  ? t("food.noMatchingHint")
                  : t("food.menuEmpty")
              }
              action={
                searchQuery.trim() ? (
                  <SecondaryButton
                    label={t("common.clearSearch")}
                    onPress={() => {
                      setSelectedCategory(null);
                      setSearchQuery("");
                    }}
                  />
                ) : undefined
              }
            />
          </View>
        ) : (
          <View style={{ marginTop: 16 }}>
            <SectionHeader
              title={primaryPharmacy ? primaryPharmacy.name : t("food.pharmacyTitle")}
            />
            <View style={{ gap: 12 }}>
              {productRows.map((pair, idx) => (
                <View key={idx} style={styles.gridRow}>
                  {pair.map((item) => (
                    <ProductGridCard
                      key={item.id}
                      item={item}
                      quantity={quantityForItem(item.id)}
                      storeOpen={primaryPharmacy?.isOpen !== false}
                      onPress={(it) => setSheetItem(it)}
                      onQuickAdd={(it) =>
                        void commitSelection({
                          item: it,
                          quantity: 1,
                          selectedAddons: [],
                          addons: [],
                          note: "",
                        })
                      }
                      onIncrement={(it) => void updateQuickQty(it, 1)}
                      onDecrement={(it) => void updateQuickQty(it, -1)}
                    />
                  ))}
                  {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                </View>
              ))}
            </View>
          </View>
        )}

        {pharmacies.length > 0 ? (
          <View style={{ marginTop: 24 }}>
            <SectionHeader title={t("food.licensedPharmacies")} />
            {pharmacies.map((pharmacy) => (
              <StoreCard
                key={pharmacy.id}
                store={pharmacy}
                isFavorite={favorites.has(pharmacy.id)}
                onToggleFavorite={(id) =>
                  setFavorites((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onPress={(store) => router.push(`/store/${store.id}`)}
              />
            ))}
          </View>
        ) : null}
      </ScrollView>

      {activeBasket && activeBasket.itemCount > 0 ? (
        <StickyCartBar
          itemCount={activeBasket.itemCount}
          totalAmount={activeBasket.totalAmd}
          actionLabel="View cart"
          onPress={() => router.push("/cart")}
        />
      ) : null}

      <ItemBottomSheet
        visible={Boolean(sheetItem)}
        item={sheetItem}
        storeOpen={primaryPharmacy?.isOpen !== false}
        onClose={() => setSheetItem(null)}
        onAddToOrder={(sel) => {
          setSheetItem(null);
          void commitSelection(sel);
        }}
      />

      <Dialog
        visible={Boolean(pendingSwitch)}
        title={t("food.startNewOrderTitle")}
        description={t("food.startNewOrderBody")}
        onClose={() => setPendingSwitch(null)}
        secondaryAction={{
          label: t("nav.close"),
          onPress: () => setPendingSwitch(null),
        }}
        primaryAction={{
          label: t("food.startNewOrderConfirm"),
          onPress: () => {
            const sel = pendingSwitch;
            setPendingSwitch(null);
            if (sel) void commitSelection(sel, true);
          },
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  trustRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 12,
  },
  categoryRail: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 8,
  },
  categoryItem: {
    width: 76,
    minHeight: 76,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 4,
    paddingHorizontal: 2,
  },
  categoryArtwork: { width: 48, height: 48 },
  categoryLabel: {
    maxWidth: 76,
    fontSize: 10,
    fontWeight: "500",
    textAlign: "center",
  },
  categoryUnderline: {
    position: "absolute",
    bottom: 0,
    width: 28,
    height: 2,
    borderRadius: 1,
  },
  gridRow: {
    flexDirection: "row",
    gap: 12,
  },
});
