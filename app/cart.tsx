import { AppText as Text, PrimaryButton } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import { loadDraftBaskets, deleteDraftBasket } from "@/services/draftBaskets";
import { formatAmd } from "@/services/orderTotals";

export default function CartScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();

  const [baskets, setBaskets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const bs = await loadDraftBaskets();
        setBaskets(bs);
        setLoading(false);
      } catch {
        setLoading(false);
      }
    })();
  }, []);

  const totalAmd = baskets.reduce((sum, b) => sum + (b.totalAmd ?? 0), 0);
  const itemCount = baskets.reduce((sum, b) => sum + (b.itemCount ?? 0), 0);

  const handleCheckout = useCallback(() => {
    if (!baskets.length) return;
    selectionHaptic();
    router.push("/checkout");
  }, [baskets.length, router]);

  const handleRemove = useCallback(async (basket: any) => {
    selectionHaptic();
    await deleteDraftBasket(basket.merchantId);
    setBaskets((prev) => prev.filter((b) => b.merchantId !== basket.merchantId));
  }, []);

  if (loading) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("cart.title")} buttonMode="back" />
        <View style={styles.centerState}>
          <ActivityIndicator color={tokens.colors.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!baskets.length) {
    return (
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <ScreenHeader title={t("cart.title")} buttonMode="back" />
        <View style={styles.emptyState}>
          <Ionicons name="cart-outline" size={48} color={tokens.colors.textMuted} />
          <Text style={styles.emptyTitle}>{t("cart.emptyCart")}</Text>
          <Text style={styles.emptySubtitle}>{t("cart.emptySubtitle")}</Text>
          <TouchableOpacity
            accessibilityLabel={t("food.backToFood")}
            onPress={() => router.push("/services/restaurants")}
            style={styles.backButton}
          >
            <Text style={styles.backButtonText}>{t("food.backToFood")}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("cart.title")} buttonMode="back" />
      <View style={styles.content}>
        {baskets.map((basket) => (
          <View key={basket.merchantId} style={styles.basketCard}>
            <View style={styles.basketHeader}>
              <Text style={styles.basketName}>{basket.merchantName}</Text>
              <Text style={styles.basketMeta}>
                {basket.storeCategory ?? basket.retailCategory ?? "Store"} · {basket.deliveryMinutes} min
              </Text>
            </View>
            {basket.items?.map((item: any) => (
              <View key={item.key} style={styles.basketItem}>
                <TouchableOpacity
                  accessibilityLabel={`Remove ${item.item.name}`}
                  onPress={() => handleRemove(basket)}
                  style={styles.removeButton}
                >
                  <Ionicons name="trash-outline" size={18} color={tokens.colors.textMuted} />
                </TouchableOpacity>
                <View style={styles.basketItemCopy}>
                  <Text numberOfLines={1} style={styles.basketItemName}>{item.item.name}</Text>
                  <Text style={styles.basketItemMeta}>
                    {item.addons?.map((a: any) => a.label).join(", ") ?? ""}
                  </Text>
                </View>
                <View style={styles.basketItemControls}>
                  <Text style={styles.basketItemQty}>×{item.quantity}</Text>
                  <Text style={styles.basketItemPrice}>
                    {formatAmd((item.item.priceAmd + (item.addons?.reduce((s: number, a: any) => s + a.priceAmd, 0) ?? 0)) * item.quantity)}
                  </Text>
                </View>
              </View>
            ))}
            <View style={styles.basketFooter}>
              <Text style={styles.basketFooterLabel}>{t("food.itemsSubtotal")}</Text>
              <Text style={styles.basketFooterValue}>{formatAmd(basket.totalAmd ?? 0)}</Text>
            </View>
          </View>
        ))}
        <PrimaryButton
          label={t("cart.proceedToCheckout")}
          onPress={handleCheckout}
          disabled={!itemCount}
          style={styles.checkoutButton}
        />
      </View>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600", marginTop: tokens.spacing.sm },
  emptySubtitle: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize, marginTop: tokens.spacing.xs },
  backButton: { marginTop: tokens.spacing.md, paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.xs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.blue },
  backButtonText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  content: { padding: tokens.spacing.md, gap: tokens.spacing.md },
  basketCard: { marginBottom: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.white, borderWidth: StyleSheet.hairlineWidth, borderColor: tokens.colors.border },
  basketHeader: { padding: tokens.spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: tokens.colors.border },
  basketName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  basketMeta: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, marginTop: 2 },
  basketItem: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm },
  removeButton: { padding: tokens.spacing.xxs },
  basketItemCopy: { flex: 1, gap: 2 },
  basketItemName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize },
  basketItemMeta: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  basketItemControls: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  basketItemQty: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  basketItemPrice: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  basketFooter: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.colors.border },
  basketFooterLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  basketFooterValue: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  checkoutButton: { marginTop: tokens.spacing.lg },
});
