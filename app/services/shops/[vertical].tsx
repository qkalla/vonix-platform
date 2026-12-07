import {
  AppText as Text,
  Dialog,
  EmptyState,
  ErrorState,
  SearchBar,
  SectionHeader,
  StickyCartBar,
} from "@/components/ui";
import {
  ItemBottomSheet,
  type ItemSheetSelection,
} from "@/components/commerce/ItemBottomSheet";
import { EditorialProductCard } from "@/components/commerce/ProductCards";
import {
  CommerceOfflineBanner,
  ProductGridSkeleton,
} from "@/components/commerce/Skeletons";
import { customerFacingMenu } from "@/components/commerce/catalogItems";
import { StoreCard } from "@/components/commerce/StoreCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { getIconForText } from "@/constants/categoryIcons";
import { getShopVertical } from "@/constants/shopCatalog";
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
import { applyQuantityDelta, quantityForMenuItem } from "@/services/basketQuantities";
import {
  getCuratedRestaurants,
  getRestaurantMenu,
  type FoodMenuItem,
  type FoodRestaurant,
} from "@/services/foodOrders";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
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

const BEAUTY_CHIPS = ["Skincare", "Haircare", "Makeup", "Fragrance"] as const;

export default function ShopsVerticalScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const router = useRouter();
  const { origin: liveOrigin, label: liveOriginLabel } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const { vertical } = useLocalSearchParams<{ vertical?: string }>();

  const verticalDef = vertical ? getShopVertical(vertical) : undefined;
  const isBeauty = verticalDef?.id === "beauty";

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shops, setShops] = useState<FoodRestaurant[]>([]);
  const [products, setProducts] = useState<FoodMenuItem[]>([]);
  const [menuUnavailable, setMenuUnavailable] = useState(false);
  const [selectedSection, setSelectedSection] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());

  const [activeBasket, setActiveBasket] = useState<DraftBasket | null>(null);
  const [sheetItem, setSheetItem] = useState<FoodMenuItem | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<ItemSheetSelection | null>(
    null,
  );

  const primaryShop = shops[0] ?? null;

  useFocusEffect(
    useCallback(() => {
      void loadDraftBaskets().then((all) => setActiveBasket(all[0] ?? null));
    }, []),
  );

  const loadVertical = useCallback(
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
          catalog.restaurants.filter((r) => r.retailCategory === verticalDef?.id),
          deliveryPlace?.location,
          deliveryPlace?.description || liveOriginLabel,
        );
        setShops(filtered);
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
          cause instanceof Error ? cause.message : t("shops.catalogLoadFailed"),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [deliveryPlace, language, liveOriginLabel, t, verticalDef],
  );

  useFocusEffect(
    useCallback(() => {
      void loadVertical(true);
    }, [loadVertical]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void loadVertical(true);
    });
    return () => subscription.remove();
  }, [loadVertical]);

  // Beauty hub filter chips rendered ONLY when matching sections exist
  const availableFilterChips = useMemo(() => {
    if (isBeauty) {
      const present = new Set(
        products.map((p) => (p.sectionName ?? "").toLowerCase()),
      );
      return BEAUTY_CHIPS.filter((chip) => present.has(chip.toLowerCase()));
    }
    const sections = Array.from(
      new Set(
        products
          .map((p) => p.sectionName)
          .filter((s): s is string => Boolean(s)),
      ),
    );
    return sections;
  }, [isBeauty, products]);

  const visibleProducts = useMemo(() => {
    let list = products;
    if (selectedSection) {
      list = list.filter(
        (p) =>
          (p.sectionName ?? "").toLowerCase() === selectedSection.toLowerCase(),
      );
    }
    if (searchQuery.trim().length >= 2) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.brand ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [products, selectedSection, searchQuery]);

  const basketForPrimary =
    primaryShop && activeBasket?.merchantId === primaryShop.id
      ? activeBasket
      : null;

  const quantityForItem = useCallback(
    (itemId: string) =>
      basketForPrimary ? quantityForMenuItem(basketForPrimary.items, itemId) : 0,
    [basketForPrimary],
  );

  const commitSelection = useCallback(
    async (selection: ItemSheetSelection, forceNewStore = false) => {
      if (!primaryShop) return;
      const all = await loadDraftBaskets();
      const currentOther = all.find(
        (b) => b.merchantId !== primaryShop.id && b.itemCount > 0,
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
        merchantId: primaryShop.id,
        merchantName: primaryShop.name,
        merchantImageUrl: primaryShop.photoUrl ?? null,
        storeCategory: primaryShop.category,
        retailCategory: primaryShop.retailCategory ?? verticalDef?.id ?? null,
        items: existing,
        deliveryMinutes: primaryShop.deliveryMinutes,
      });
      if (nextDraft) {
        await saveDraftBasket(nextDraft);
        setActiveBasket(nextDraft);
      }
    },
    [primaryShop, basketForPrimary, verticalDef],
  );

  const updateQuickQty = useCallback(
    async (item: FoodMenuItem, delta: number) => {
      if (!primaryShop || !basketForPrimary) return;
      const nextItems = applyQuantityDelta(basketForPrimary.items, item.id, delta);
      const nextDraft = draftBasketFromCart({
        merchantId: primaryShop.id,
        merchantName: primaryShop.name,
        merchantImageUrl: primaryShop.photoUrl ?? null,
        storeCategory: primaryShop.category,
        retailCategory: primaryShop.retailCategory ?? verticalDef?.id ?? null,
        items: nextItems,
        deliveryMinutes: primaryShop.deliveryMinutes,
      });
      if (nextDraft) {
        await saveDraftBasket(nextDraft);
        setActiveBasket(nextDraft);
      } else {
        setActiveBasket(null);
      }
    },
    [primaryShop, basketForPrimary, verticalDef],
  );

  const productRows = useMemo(() => {
    const pairs: FoodMenuItem[][] = [];
    for (let i = 0; i < visibleProducts.length; i += 2) {
      pairs.push(visibleProducts.slice(i, i + 2));
    }
    return pairs;
  }, [visibleProducts]);

  const title = verticalDef?.label ?? t("food.shopsTitle");

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={title} buttonMode="back" />

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadVertical(true);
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

        <SearchBar
          accessibilityLabel={t("shops.searchIn").replace("{title}", title)}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t("shops.searchIn").replace("{title}", title)}
          onClear={() => setSearchQuery("")}
        />

        {availableFilterChips.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: selectedSection === null }}
              onPress={() => setSelectedSection(null)}
              style={styles.categoryItem}
            >
              {verticalDef?.icon ? (
                <Image
                  accessible={false}
                  source={verticalDef.icon}
                  resizeMode="contain"
                  style={styles.categoryArtwork}
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.categoryLabel,
                  { color: tokens.colors.textMuted },
                  selectedSection === null && {
                    color: tokens.colors.primary,
                    fontWeight: "700",
                  },
                ]}
              >
                {t("food.cat.all")}
              </Text>
              {selectedSection === null ? (
                <View
                  style={[
                    styles.categoryUnderline,
                    { backgroundColor: tokens.colors.primary },
                  ]}
                />
              ) : null}
            </TouchableOpacity>
            {availableFilterChips.map((sec) => {
              const active = selectedSection === sec;
              const artwork = getIconForText(sec) ?? verticalDef?.icon;
              return (
                <TouchableOpacity
                  key={sec}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedSection(active ? null : sec)}
                  style={styles.categoryItem}
                >
                  {artwork ? (
                    <Image
                      accessible={false}
                      source={artwork}
                      resizeMode="contain"
                      style={styles.categoryArtwork}
                    />
                  ) : null}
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
                    {sec}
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
        ) : null}

        {loading ? (
          <View style={{ marginTop: 16 }}>
            <ProductGridSkeleton count={4} />
          </View>
        ) : error ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title={t("shops.catalogLoadFailed")}
              description={error}
              retryLabel={t("connectivity.retry")}
              onRetry={() => void loadVertical()}
            />
          </View>
        ) : shops.length === 0 ? (
          <View style={{ marginTop: 24 }}>
            <EmptyState
              icon="storefront-outline"
              title={t("shops.noStores").replace("{title}", title)}
              description={t("shops.comingSoonBody")}
            />
          </View>
        ) : (
          <>
            {menuUnavailable ? (
              <View style={{ marginTop: 24 }}>
                <ErrorState
                  title={t("food.menuUnavailable")}
                  description={t("retail.catalogUnavailable")}
                  retryLabel={t("connectivity.retry")}
                  onRetry={() => void loadVertical()}
                />
              </View>
            ) : visibleProducts.length > 0 ? (
              <View style={{ marginTop: 16 }}>
                <SectionHeader title={primaryShop?.name ?? title} />
                <View style={{ gap: 12 }}>
                  {productRows.map((pair, idx) => (
                    <View key={idx} style={styles.gridRow}>
                      {pair.map((item) => (
                        <EditorialProductCard
                          key={item.id}
                          item={item}
                          quantity={quantityForItem(item.id)}
                          storeOpen={primaryShop?.isOpen !== false}
                          onPress={(it) => setSheetItem(it)}
                          onQuickAdd={(it) => {
                            if (it.optionGroups.some((g) => g.required)) {
                              setSheetItem(it);
                              return;
                            }
                            void commitSelection({
                              item: it,
                              quantity: 1,
                              selectedAddons: [],
                              addons: [],
                              note: "",
                            });
                          }}
                          onIncrement={(it) => void updateQuickQty(it, 1)}
                          onDecrement={(it) => void updateQuickQty(it, -1)}
                        />
                      ))}
                      {pair.length === 1 ? <View style={{ flex: 1 }} /> : null}
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            <View style={{ marginTop: 24 }}>
              <SectionHeader title={t("food.storesNearYou")} />
              {shops.map((shop) => (
                <StoreCard
                  key={shop.id}
                  store={shop}
                  isFavorite={favorites.has(shop.id)}
                  onToggleFavorite={(id) =>
                    setFavorites((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onPress={(s) => router.push(`/store/${s.id}`)}
                />
              ))}
            </View>
          </>
        )}
      </ScrollView>

      {activeBasket && activeBasket.itemCount > 0 ? (
        <StickyCartBar
          itemCount={activeBasket.itemCount}
          totalAmount={activeBasket.totalAmd}
          actionLabel={t("food.viewCart")}
          onPress={() => router.push("/cart")}
        />
      ) : null}

      <ItemBottomSheet
        visible={Boolean(sheetItem)}
        item={sheetItem}
        storeOpen={primaryShop?.isOpen !== false}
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
  chipsRow: {
    paddingVertical: 12,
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
