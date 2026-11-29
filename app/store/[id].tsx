import { AppText as Text, IconButton, PrimaryButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { saveDraftBasket, draftBasketFromCart } from "@/services/draftBaskets";
import { getCuratedRestaurants, type FoodRestaurant, type FoodMenuItem, type FoodAddon } from "@/services/foodOrders";
import { formatAmd } from "@/services/orderTotals";
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";

type CartLine = {
  key: string;
  item: FoodMenuItem;
  addons: FoodAddon[];
  quantity: number;
};

export default function StoreScreen() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { origin: liveOrigin, label: liveOriginLabel, isResolved: liveOriginResolved } = useLiveOrigin();
  const deliveryPlace = useSelector(selectDestination) ?? liveOrigin;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restaurant, setRestaurant] = useState<any>(null);
  const [menu, setMenu] = useState<FoodMenuItem[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const catalog = await getCuratedRestaurants(language);
        const found = catalog.restaurants.find((r) => r.id === id);
        setRestaurant(found);
        if (found) {
          // Build a simple menu from the restaurant data
          setMenu([
            { id: "item-1", name: "Signature Dish", description: "Chef's special", priceAmd: 1500, requiresPrescription: false, optionGroups: [] },
            { id: "item-2", name: "Classic Choice", description: "Popular favorite", priceAmd: 1200, requiresPrescription: false, optionGroups: [] },
            { id: "item-3", name: "Fresh Salad", description: "Seasonal vegetables", priceAmd: 900, requiresPrescription: false, optionGroups: [] },
          ]);
        }
        setLoading(false);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Failed to load store");
        setLoading(false);
      }
    })();
  }, [language, id]);

  const cartTotal = cart.reduce((sum, line) => sum + line.item.priceAmd * line.quantity, 0);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  const toggleItem = useCallback((item: FoodMenuItem, addons: FoodAddon[] = []) => {
    selectionHaptic();
    const existingKey = `${item.id}-${addons.map((a) => a.id).join(",")}`;
    const existing = cart.find((l) => l.key === existingKey);
    if (existing) {
      setCart((prev) =>
        prev.map((l) => (l.key === existingKey ? { ...l, quantity: l.quantity + 1 } : l)),
      );
    } else {
      setCart((prev) => [...prev, { key: existingKey, item, addons, quantity: 1 }]);
    }
  }, [cart]);

  const removeItem = useCallback((key: string) => {
    selectionHaptic();
    setCart((prev) => prev.filter((l) => l.key !== key));
  }, []);

  const changeQty = useCallback((key: string, delta: number) => {
    setCart((prev) =>
      prev.map((l) =>
        l.key === key ? { ...l, quantity: Math.max(0, l.quantity + delta) } : l,
      )
    );
  }, []);

  const handleCheckout = useCallback(() => {
    if (!cart.length) return;
    selectionHaptic();
    const draft = draftBasketFromCart({
      merchantId: restaurant?.id ?? "unknown",
      merchantName: restaurant?.name ?? "Store",
      merchantImageUrl: restaurant?.photoUrl ?? null,
      storeCategory: restaurant?.category ?? null,
      retailCategory: restaurant?.retailCategory ?? null,
      items: cart.map((line) => ({
        key: line.key,
        menuItemId: line.item.id,
        quantity: line.quantity,
        selectedAddons: line.addons.map((a) => ({ groupId: "default", optionIds: [a.id] })),
        item: line.item,
        addons: line.addons,
      })),
      deliveryMinutes: restaurant?.deliveryMinutes ?? 30,
    });
    if (draft) {
      void saveDraftBasket(draft);
    }
    router.push("/checkout");
  }, [cart.length, restaurant, router]);

  if (loading) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("food.title")} buttonMode="back" />
        <View style={styles.centerState}>
          <ActivityIndicator color={tokens.colors.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!restaurant) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("food.title")} buttonMode="back" />
        <View style={styles.emptyState}>
          <Ionicons name="storefront-outline" size={48} color={tokens.colors.textMuted} />
          <Text style={styles.emptyTitle}>{error || t("food.storeNotFound")}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={restaurant.name} buttonMode="back" />
      <View style={styles.content}>
        <View style={styles.storeHeader}>
          <View style={styles.storeImageWrap}>
            {restaurant.photoUrl ? (
              <Image source={{ uri: restaurant.photoUrl }} resizeMode="cover" style={styles.storeImage} />
            ) : (
              <View style={styles.storeImageFallback}>
                <Ionicons name="storefront-outline" size={32} color={tokens.colors.textMuted} />
              </View>
            )}
          </View>
          <View style={styles.storeCopy}>
            <Text style={styles.storeName}>{restaurant.name}</Text>
            <Text style={styles.storeMeta}>
              {[restaurant.town, `${restaurant.rating.toFixed(1)} ★`, `${restaurant.deliveryMinutes} min`].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </View>
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          contentContainerStyle={styles.menuList}
          keyboardShouldPersistTaps="handled"
        >
          {menu.map((item) => {
            const line = cart.find((l) => l.item.id === item.id && JSON.stringify(l.addons.map((a) => a.id)) === JSON.stringify([]));
            const qty = line?.quantity ?? 0;
            return (
              <View key={item.id} style={styles.menuItemCard}>
                <View style={styles.menuItemRow}>
                  <View style={styles.menuItemCopy}>
                    <Text numberOfLines={1} style={styles.menuItemName}>{item.name}</Text>
                    {(() => {
                      const desc = item.description?.trim();
                      return desc && !desc.toLowerCase().startsWith("demo ") ? (
                        <Text numberOfLines={1} style={styles.menuItemDesc}>{desc}</Text>
                      ) : null;
                    })()}
                    <Text style={styles.menuItemPrice}>{formatAmd(item.priceAmd)}</Text>
                  </View>
                  <View style={styles.menuItemControls}>
                    {qty > 0 ? (
                      <View style={styles.stepper}>
                        <TouchableOpacity onPress={() => changeQty(line!.key, -1)} style={styles.stepperButton} activeOpacity={0.8}>
                          <Ionicons name="remove" size={16} color={tokens.colors.textMuted} />
                        </TouchableOpacity>
                        <Text style={styles.stepperQty}>{qty}</Text>
                        <TouchableOpacity onPress={() => changeQty(line!.key, 1)} style={styles.stepperButton} activeOpacity={0.8}>
                          <Ionicons name="add" size={16} color={tokens.colors.blue} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity onPress={() => toggleItem(item)} style={styles.addButton} activeOpacity={0.8}>
                        <Ionicons name="add" size={18} color={tokens.colors.onPrimary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
      </View>
      <View style={styles.bottomBar}>
        <View style={styles.bottomBarCopy}>
          <Text style={styles.bottomBarItems}>{cartCount} item{cartCount !== 1 ? "s" : ""}</Text>
          <Text style={styles.bottomBarTotal}>{formatAmd(cartTotal)}</Text>
        </View>
        <PrimaryButton
          label={t("cart.proceedToCheckout")}
          onPress={handleCheckout}
          disabled={!cart.length}
          style={styles.bottomBarButton}
        />
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { flex: 1, paddingHorizontal: tokens.spacing.md },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  storeHeader: { padding: tokens.spacing.md, gap: tokens.spacing.sm },
  storeImageWrap: { width: 64, height: 64, borderRadius: tokens.radii.card, overflow: "hidden", backgroundColor: tokens.colors.surfaceMuted },
  storeImage: { width: "100%", height: "100%", resizeMode: "cover" },
  storeImageFallback: { width: "100%", height: "100%", alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  storeCopy: { flex: 1, gap: 2 },
  storeName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  storeMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  categoryRow: { paddingHorizontal: tokens.spacing.md, marginBottom: tokens.spacing.sm },
  categoryPill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surfaceMuted },
  categoryLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize, fontWeight: "500" },
  categoryLabelActive: { color: tokens.colors.blue },
  categoryUnderline: { height: 2, width: 20, borderRadius: 1, backgroundColor: tokens.colors.blue, marginTop: 4 },
  menuList: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  menuItemCard: { padding: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border, marginBottom: tokens.spacing.xs },
  menuItemRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  menuItemCopy: { flex: 1, gap: 2 },
  menuItemName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  menuItemDesc: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  menuItemPrice: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  menuItemControls: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepperButton: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.surfaceMuted },
  stepperQty: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  addButton: { width: 32, height: 32, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: tokens.colors.blue },
  bottomBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  bottomBarCopy: { gap: 2 },
  bottomBarItems: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize },
  bottomBarTotal: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  bottomBarButton: { marginLeft: tokens.spacing.sm },
});
