import { AppText as Text, PrimaryButton, TopBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { selectionHaptic } from "@/services/haptics";
import { loadDraftBaskets } from "@/services/draftBaskets";
import { selectDestination } from "@/store/vonixSlices";
import { useSelector } from "react-redux";
import type { VonixPlace } from "@/type";
import type { FoodCheckoutQuote } from "@/services/foodOrders";
import { formatAmd } from "@/services/orderTotals";
import { VonixMap } from "@/components/map/VonixMap";

export default function CheckoutScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const { state: connectionState } = useConnectivity();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const deliveryPlace = useSelector(selectDestination);

  const [basket, setBasket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [quote, setQuote] = useState<any>(null);
  const [placing, setPlacing] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<"delivery" | "pickup">("delivery");
  const [selectedVoucher, setSelectedVoucher] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        const baskets = await loadDraftBaskets();
        const active = baskets[0];
        setBasket(active);
        if (active) {
          setQuote({
            itemSubtotalAmd: active.totalAmd,
            totalAmd: active.totalAmd + 500,
            deliveryFeeAmd: 500,
            currency: "AMD",
          });
        }
        setLoading(false);
      } catch {
        setLoading(false);
      }
    })();
  }, []);

  const lines = basket?.items?.map((item: any) => ({
    key: item.key,
    item: item.item,
    addons: item.addons ?? [],
    quantity: item.quantity,
  })) ?? [];

  const handlePlaceOrder = useCallback(async () => {
    if (placing) return;
    setPlacing(true);
    selectionHaptic();
    try {
      Alert.alert(t("food.orderPlaced"), t("food.orderPlacedBody"), [
        { text: "OK", onPress: () => router.replace("/(tabs)") },
      ]);
    } catch {
      Alert.alert(t("food.orderError"), t("food.orderErrorBody"));
    } finally {
      setPlacing(false);
    }
  }, [placing, router, t]);

  if (loading) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <TopBar title={t("food.checkout")} fallbackRoute="/(tabs)" />
        <View style={styles.centerState}>
          <ActivityIndicator color={tokens.colors.blue} />
        </View>
      </SafeAreaView>
    );
  }

  if (!basket || !lines.length) {
    return (
      <SafeAreaView edges={["top"]} style={styles.screen}>
        <StatusBar style={darkMode ? "light" : "dark"} />
        <TopBar title={t("food.checkout")} fallbackRoute="/(tabs)" />
        <View style={styles.emptyState}>
          <Ionicons name="cart-outline" size={48} color={tokens.colors.textMuted} />
          <Text style={styles.emptyTitle}>{t("cart.emptyCart")}</Text>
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

  const totalAmd = quote?.totalAmd ?? basket.totalAmd ?? 0;

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <TopBar title={t("food.checkout")} fallbackRoute="/(tabs)" />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Delivery mode toggle */}
        <View style={styles.deliveryModeRow}>
          <TouchableOpacity
            accessibilityLabel="Delivery"
            onPress={() => setDeliveryMode("delivery")}
            style={[styles.deliveryModePill, deliveryMode === "delivery" && styles.deliveryModePillActive]}
            activeOpacity={0.8}
          >
            <Text style={[styles.deliveryModeLabel, deliveryMode === "delivery" && styles.deliveryModeLabelActive]}>Delivery</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityLabel="Self pick-up"
            onPress={() => setDeliveryMode("pickup")}
            style={[styles.deliveryModePill, deliveryMode === "pickup" && styles.deliveryModePillActive]}
            activeOpacity={0.8}
          >
            <Text style={[styles.deliveryModeLabel, deliveryMode === "pickup" && styles.deliveryModeLabelActive]}>Self pick-up</Text>
          </TouchableOpacity>
        </View>

        {/* Mini-map preview (delivery mode only) */}
        {deliveryMode === "delivery" && (
          <View style={styles.mapPreview}>
            <VonixMap
              darkMode={darkMode}
              style={styles.map}
              initialCenter={{ lat: 40.1792, lng: 44.4991 }}
              initialZoom={14}
              pitchEnabled={false}
              rotateEnabled={false}
            />
          </View>
        )}

        <View style={styles.orderSummary}>
          <Text style={styles.orderSummaryTitle}>{t("food.orderSummary")}</Text>
          {lines.map((line: any) => (
            <View key={line.key} style={styles.orderLine}>
              <View style={styles.orderLineItem}>
                <Text numberOfLines={1} style={styles.orderLineName}>{line.item.name}</Text>
                <Text style={styles.orderLineQty}>×{line.quantity}</Text>
              </View>
              <Text style={styles.orderLinePrice}>{formatAmd((line.item.priceAmd + (line.addons?.reduce((s: number, a: any) => s + a.priceAmd, 0) ?? 0)) * line.quantity)}</Text>
            </View>
          ))}
          <View style={styles.orderDivider} />
          <View style={styles.orderTotalRow}>
            <Text style={styles.orderTotalLabel}>{t("food.orderTotal")}</Text>
            <Text style={styles.orderTotalValue}>{formatAmd(totalAmd)}</Text>
          </View>
        </View>

        {/* Voucher selector */}
        <TouchableOpacity style={styles.voucherRow} activeOpacity={0.8}>
          <Ionicons name="pricetag-outline" size={20} color={tokens.colors.textMuted} />
          <Text style={styles.voucherLabel}>{selectedVoucher || "Add voucher"}</Text>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
        </TouchableOpacity>

        {/* Payment method row */}
        <TouchableOpacity style={styles.paymentRow} activeOpacity={0.8}>
          <Ionicons name="card-outline" size={20} color={tokens.colors.textMuted} />
          <Text style={styles.paymentLabel}>Payment method</Text>
          <Text style={styles.paymentValue}>Cash</Text>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.deliveryInfo}>
          <Text style={styles.sectionTitle}>{t("food.deliveryDetails")}</Text>
          <View style={styles.deliveryRow}>
            <Ionicons name="location-outline" size={20} color={tokens.colors.textMuted} />
            <View style={{ ...styles.deliveryValue, marginTop: 4 }}>
              <Text style={styles.deliveryLabel}>{t("food.deliverTo")}</Text>
              <Text numberOfLines={2} style={styles.deliveryValue}>
                {deliveryPlace?.description ?? t("food.chooseAddress")}
              </Text>
            </View>
          </View>
        </View>

        <PrimaryButton
          label={t("food.placeOrder")}
          onPress={handlePlaceOrder}
          disabled={!deliveryPlace || placing}
          loading={placing}
          style={styles.placeOrderButton}
        />
        {connectionState !== "online" && (
          <View style={styles.offlineBanner}>
            <Ionicons name="wifi-outline" size={16} color={tokens.colors.textMuted} />
            <Text style={styles.offlineText}>{t("connectivity.offline")}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  centerState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyState: { alignItems: "center", justifyContent: "center", padding: tokens.spacing.xl },
  emptyTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600", marginTop: tokens.spacing.sm },
  backButton: { marginTop: tokens.spacing.md, paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.xs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.blue },
  backButtonText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  content: { padding: tokens.spacing.md, gap: tokens.spacing.md, paddingBottom: tokens.spacing.xl },
  deliveryModeRow: { flexDirection: "row", gap: tokens.spacing.sm, marginBottom: tokens.spacing.sm },
  deliveryModePill: { flex: 1, paddingVertical: tokens.spacing.sm, borderRadius: tokens.radii.pill, borderWidth: 1, borderColor: tokens.colors.border, alignItems: "center", backgroundColor: tokens.colors.surfaceMuted },
  deliveryModePillActive: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  deliveryModeLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.body.fontSize, fontWeight: "500" },
  deliveryModeLabelActive: { color: tokens.colors.onPrimary, fontWeight: "600" },
  mapPreview: { height: 160, borderRadius: tokens.radii.card, overflow: "hidden", marginBottom: tokens.spacing.sm, borderWidth: 1, borderColor: tokens.colors.border },
  map: { flex: 1 },
  orderSummary: { gap: tokens.spacing.sm },
  orderSummaryTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "600" },
  orderLine: { flexDirection: "row", justifyContent: "space-between", gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs },
  orderLineItem: { flex: 1, gap: tokens.spacing.xxs },
  orderLineName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize },
  orderLineQty: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  orderLinePrice: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  orderDivider: { height: StyleSheet.hairlineWidth, backgroundColor: tokens.colors.border, marginVertical: tokens.spacing.xs },
  orderTotalRow: { flexDirection: "row", justifyContent: "space-between", marginTop: tokens.spacing.sm },
  orderTotalLabel: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  orderTotalValue: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  voucherRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  voucherLabel: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.body.fontSize },
  paymentRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.sm, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  paymentLabel: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.body.fontSize },
  paymentValue: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  deliveryInfo: { gap: tokens.spacing.sm },
  sectionTitle: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  deliveryRow: { flexDirection: "row", alignItems: "flex-start", gap: tokens.spacing.sm, marginTop: tokens.spacing.xs },
  deliveryLabel: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "500" },
  deliveryValue: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  placeOrderButton: { marginTop: tokens.spacing.lg },
  offlineBanner: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.sm, paddingVertical: tokens.spacing.xs, borderRadius: tokens.radii.button, backgroundColor: tokens.colors.surfaceMuted, marginTop: tokens.spacing.sm },
  offlineText: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
});
