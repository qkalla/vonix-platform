import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { VonixMap } from "@/components/map/VonixMap";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { ServiceLoadingState } from "@/components/ServiceLoadingState";
import { useConnectivity } from "@/services/connectivity";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLockedPress } from "@/components/useLockedPress";
import type {
  FoodCheckoutQuote,
  FoodMenuItem,
  FoodOrderLine,
} from "@/services/foodOrders";
import type { VonixPlace } from "@/type";

type CheckoutLine = FoodOrderLine & {
  key: string;
  item: FoodMenuItem;
  addons: { id: string; label: string; priceAmd: number }[];
};

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

export function CheckoutScreen({
  restaurantName,
  lines,
  deliveryPlace,
  darkMode,
  quote,
  maxCoinRedemptionAmd,
  vonixCoinsEnabled,
  onToggleVonixCoins,
  quoteLoading,
  deliveryPinConfirmed,
  paymentConfirmed,
  onChooseAddress,
  onConfirmDeliveryPin,
  onConfirmCashPayment,
  onRefreshQuote,
  onPlaceOrder,
  placing,
}: {
  restaurantName: string;
  lines: CheckoutLine[];
  deliveryPlace: VonixPlace | null;
  darkMode: boolean;
  quote: FoodCheckoutQuote | null;
  maxCoinRedemptionAmd: number;
  vonixCoinsEnabled: boolean;
  onToggleVonixCoins: () => void;
  quoteLoading: boolean;
  deliveryPinConfirmed: boolean;
  paymentConfirmed: boolean;
  onChooseAddress: () => void;
  onConfirmDeliveryPin: () => void;
  onConfirmCashPayment: () => void;
  onRefreshQuote: () => void;
  onPlaceOrder: (specialInstructions: string) => void;
  placing: boolean;
}) {
  const { t } = useLanguage();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const { state: connectionState, retry } = useConnectivity();
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [cutlery, setCutlery] = useState(true);
  const [allergies, setAllergies] = useState("");
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const canSubmit =
    !!deliveryPlace &&
    deliveryPinConfirmed &&
    paymentConfirmed &&
    !!quote &&
    lines.length > 0 &&
    !placing;
  const specialInstructions = [
    !cutlery ? t("food.noCutlery") : "",
    allergies.trim()
      ? `${t("food.allergies")}: ${allergies.trim()}`
      : "",
  ]
    .filter(Boolean)
    .join(". ");
  const placeOrderPress = useLockedPress(async () => {
    selectionHaptic();
    onPlaceOrder(specialInstructions);
  });

  return (
    <View style={styles.screen}>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ expanded: summaryExpanded }}
        onPress={() => setSummaryExpanded((expanded) => !expanded)}
        style={[styles.summaryHeader, darkMode && styles.darkPanel]}
      >
        <View style={styles.summaryIcon}>
          <Ionicons name="receipt-outline" size={19} color={tokens.colors.blue} />
        </View>
        <View style={styles.summaryCopy}>
          <Text style={styles.cardTitle}>{t("food.yourOrder")}</Text>
          <Text style={styles.cardSubtitle}>
            {restaurantName} · {t("food.cartItemCount").replace("{count}", String(itemCount))}
          </Text>
        </View>
        <Ionicons
          name={summaryExpanded ? "chevron-up" : "chevron-down"}
          size={18}
          color={tokens.colors.muted}
        />
      </TouchableOpacity>
      {summaryExpanded ? (
        <View style={styles.summaryLines}>
          {lines.map((line) => (
            <View key={line.key} style={styles.lineRow}>
              <Text style={styles.lineName}>
                {line.quantity} × {line.item.name}
                {line.addons.length
                  ? ` · ${line.addons.map(({ label }) => label).join(", ")}`
                  : ""}
              </Text>
              <Text style={styles.linePrice}>
                {formatAmd(
                  (line.item.priceAmd +
                    line.addons.reduce((sum, addon) => sum + addon.priceAmd, 0)) *
                    line.quantity,
                )}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={[styles.card, darkMode && styles.darkPanel]}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIcon}>
            <Ionicons name="options-outline" size={17} color={tokens.colors.blue} />
          </View>
          <Text style={styles.cardTitle}>{t("food.orderOptions")}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="switch"
          accessibilityState={{ checked: cutlery }}
          onPress={() => setCutlery((value) => !value)}
          style={styles.optionRow}
        >
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>{t("food.includeCutlery")}</Text>
          </View>
          <View style={[styles.switchTrack, cutlery && styles.switchTrackOn]}>
            <View style={[styles.switchThumb, cutlery && styles.switchThumbOn]} />
          </View>
        </TouchableOpacity>
        <TextInput
          accessibilityLabel={t("food.allergies")}
          maxLength={500}
          onChangeText={setAllergies}
          placeholder={t("food.allergiesPlaceholder")}
          placeholderTextColor={tokens.colors.muted}
          returnKeyType="done"
          style={[styles.allergyInput, darkMode && styles.darkInput]}
          value={allergies}
        />
      </View>

      <View style={[styles.card, darkMode && styles.darkPanel]}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIcon}>
            <Ionicons name="location-outline" size={17} color={tokens.colors.blue} />
          </View>
          <Text style={styles.cardTitle}>{t("food.deliveryAddress")}</Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={onChooseAddress}
          style={styles.addressCard}
        >
          <View style={styles.addressPreview}>
            {deliveryPlace ? (
              <>
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <VonixMap
                    darkMode={darkMode}
                    initialCenter={deliveryPlace.location}
                    initialZoom={15.5}
                    style={StyleSheet.absoluteFill}
                  >
                    <Smooth3DVehicleMarker
                      category="flag"
                      coordinate={deliveryPlace.location}
                      title={deliveryPlace.description}
                      deadReckoning={false}
                    />
                  </VonixMap>
                </View>
                <View style={styles.mapPinBadge}>
                  <Ionicons name="location" size={16} color={tokens.colors.onPrimary} />
                </View>
              </>
            ) : (
              <Ionicons name="map-outline" size={25} color={tokens.colors.blue} />
            )}
          </View>
          <View style={styles.addressCopy}>
            <Text style={styles.addressTitle}>
              {deliveryPlace?.description ?? t("food.chooseAddress")}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.muted} />
        </TouchableOpacity>
        {deliveryPlace ? (
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: deliveryPinConfirmed }}
            onPress={onConfirmDeliveryPin}
            style={styles.confirmRow}
          >
            <Ionicons
              name={deliveryPinConfirmed ? "checkmark-circle" : "ellipse-outline"}
              size={20}
              color={deliveryPinConfirmed ? tokens.colors.blue : tokens.colors.muted}
            />
            <Text style={styles.confirmText}>
              {deliveryPinConfirmed ? t("food.pinConfirmed") : t("food.confirmPin")}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.card, darkMode && styles.darkPanel]}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIcon}>
            <Ionicons name="wallet-outline" size={17} color={tokens.colors.blue} />
          </View>
          <Text style={styles.cardTitle}>{t("food.paymentMethod")}</Text>
        </View>
        <View style={styles.paymentRow}>
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: paymentConfirmed }}
            onPress={onConfirmCashPayment}
            style={[
              styles.paymentOption,
              darkMode && styles.darkPaymentOption,
              paymentConfirmed && styles.paymentSelected,
              darkMode && paymentConfirmed && styles.darkPaymentSelected,
            ]}
          >
            <Ionicons
              name="cash-outline"
              size={19}
              color={paymentConfirmed ? tokens.colors.blue : tokens.colors.muted}
            />
            <View style={styles.paymentTextWrap}>
              <Text style={styles.paymentText}>{t("food.cashOnDelivery")}</Text>
              <Text style={styles.unavailable}>
                {paymentConfirmed ? t("food.cashConfirmed") : t("food.confirmCash")}
              </Text>
            </View>
            {paymentConfirmed ? (
              <Ionicons name="checkmark-circle" size={18} color={tokens.colors.blue} />
            ) : null}
          </TouchableOpacity>
          <View
            accessibilityState={{ disabled: true }}
            style={[
              styles.paymentOption,
              darkMode && styles.darkPaymentOption,
              styles.paymentDisabled,
              darkMode && styles.darkPaymentDisabled,
            ]}
          >
            <Ionicons name="card-outline" size={18} color={tokens.colors.muted} />
            <View style={styles.paymentTextWrap}>
              <Text style={[styles.paymentText, styles.mutedText]}>{t("food.onlinePayment")}</Text>
              <Text style={styles.unavailable}>{t("account.paymentUnavailable")}</Text>
            </View>
          </View>
        </View>
      </View>

      {maxCoinRedemptionAmd > 0 ? (
        <TouchableOpacity
          accessibilityRole="switch"
          accessibilityState={{ checked: vonixCoinsEnabled }}
          onPress={onToggleVonixCoins}
          style={[styles.coinOption, darkMode && styles.darkPanel]}
        >
          <View style={styles.coinCopy}>
            <Text style={styles.cardTitle}>{t("food.redeemCoins")}</Text>
            <Text style={styles.cardSubtitle}>
              {t("food.redeemCoinsLimit").replace(
                "{amount}",
                formatAmd(maxCoinRedemptionAmd),
              )}
            </Text>
          </View>
          <View style={[styles.switchTrack, vonixCoinsEnabled && styles.switchTrackOn]}>
            <View style={[styles.switchThumb, vonixCoinsEnabled && styles.switchThumbOn]} />
          </View>
        </TouchableOpacity>
      ) : null}

      <View style={[styles.receiptCard, darkMode && styles.darkPanel]}>
        <Text style={styles.cardTitle}>{t("food.receipt")}</Text>
        {quoteLoading || (connectionState !== "online" && !quote) ? (
          <ServiceLoadingState
            compact
            offline={connectionState === "offline"}
            onRetry={() => void retry()}
          />
        ) : quote ? (
          <>
            <ReceiptRow styles={styles} label={t("food.itemsSubtotal")} value={formatAmd(quote.itemSubtotalAmd)} />
            <ReceiptRow styles={styles} label={t("food.deliveryFee")} value={formatAmd(quote.deliveryFeeAmd)} />
            <Text style={styles.cardSubtitle}>
              {t("food.deliveryDistance").replace(
                "{distance}",
                quote.deliveryDistanceMeters < 1_000
                  ? `${Math.round(quote.deliveryDistanceMeters)} m`
                  : `${(quote.deliveryDistanceMeters / 1_000).toFixed(2)} km`,
              )}
            </Text>
            <ReceiptRow styles={styles} label={t("food.serviceFee")} value={formatAmd(quote.serviceFeeAmd)} />
            {quote.welcomeDiscountAmd > 0 ? (
              <ReceiptRow
                styles={styles}
                label={t("promo.welcomeDiscount")}
                value={`−${formatAmd(quote.welcomeDiscountAmd)}`}
              />
            ) : null}
            {quote.coinRedemptionAmd > 0 ? (
              <ReceiptRow
                styles={styles}
                label={t("food.vonixCoins")}
                value={`−${formatAmd(quote.coinRedemptionAmd)}`}
              />
            ) : null}
            <View style={styles.receiptDivider} />
            <ReceiptRow
              styles={styles}
              bold
              label={t("food.orderTotal")}
              value={formatAmd(quote.totalAmd)}
            />
          </>
        ) : deliveryPlace ? (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={onRefreshQuote}
            style={styles.refreshQuote}
          >
            <Ionicons name="refresh" size={17} color={tokens.colors.blue} />
            <Text style={styles.refreshText}>{t("food.refreshQuote")}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.cardSubtitle}>{t("food.chooseAddressForQuote")}</Text>
        )}
      </View>

      </ScrollView>
      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, tokens.spacing.md) },
        ]}
      >
        <View style={styles.footerTotal}>
          <Text style={styles.footerLabel}>{t("food.orderTotal")}</Text>
          <Text style={styles.footerAmount}>
            {quote ? formatAmd(quote.totalAmd) : "—"}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={!canSubmit || placeOrderPress.busy}
          onPress={() => void placeOrderPress.run()}
          style={[styles.submitButton, (!canSubmit || placeOrderPress.busy) && styles.disabled]}
        >
          {placing ? (
            <ActivityIndicator color={tokens.colors.onPrimary} />
          ) : (
            <>
              <Text style={styles.submitText}>{t("food.placeOrder")}</Text>
              <Ionicons name="arrow-forward" size={18} color={tokens.colors.onPrimary} />
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function ReceiptRow({
  label,
  value,
  bold = false,
  styles,
}: {
  label: string;
  value: string;
  bold?: boolean;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={styles.receiptRow}>
      <Text style={[styles.receiptLabel, bold && styles.totalText]}>{label}</Text>
      <Text style={[styles.receiptValue, bold && styles.totalText]}>{value}</Text>
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.md, paddingBottom: 24 },
  summaryHeader: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  darkPanel: {
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  summaryIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.blueSoft,
  },
  summaryCopy: { flex: 1, gap: 4 },
  card: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  cardTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  cardSubtitle: { color: tokens.colors.muted, fontSize: tokens.typography.bodySmall.fontSize, lineHeight: tokens.typography.bodySmall.lineHeight },
  summaryLines: {
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingBottom: 5,
  },
  lineRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  lineName: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, lineHeight: tokens.typography.bodySmall.lineHeight },
  linePrice: { color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  sectionIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: tokens.colors.blueSoft,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 2,
  },
  optionCopy: { flex: 1, gap: 3 },
  optionTitle: { color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600" },
  switchTrack: {
    width: 42,
    height: 25,
    justifyContent: "center",
    padding: 3,
    borderRadius: 13,
    backgroundColor: tokens.colors.border,
  },
  switchTrackOn: { backgroundColor: tokens.colors.blue },
  switchThumb: {
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: tokens.colors.onPrimary,
  },
  switchThumbOn: { alignSelf: "flex-end" },
  allergyInput: {
    minHeight: 52,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
  },
  darkInput: {
    backgroundColor: tokens.colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  addressCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  addressPreview: {
    width: 72,
    height: 64,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.blueSoft,
  },
  mapPinBadge: {
    width: 27,
    height: 27,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: tokens.colors.blue,
  },
  addressCopy: { flex: 1, gap: 4 },
  addressTitle: { color: tokens.colors.text, fontSize: 11, fontWeight: "700" },
  confirmRow: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 2,
  },
  confirmText: { color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600" },
  paymentRow: { gap: tokens.spacing.sm },
  paymentOption: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  darkPaymentOption: {
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  paymentSelected: {
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  darkPaymentSelected: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  paymentDisabled: { opacity: 0.62 },
  darkPaymentDisabled: {
    borderColor: tokens.colors.border,
  },
  paymentText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600" },
  paymentTextWrap: { flex: 1, gap: 2 },
  mutedText: { color: tokens.colors.muted },
  unavailable: { color: tokens.colors.muted, fontSize: 9 },
  receiptCard: {
    gap: 11,
    padding: 15,
    borderRadius: 18,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  coinOption: {
    alignItems: "center",
    backgroundColor: tokens.colors.surface,
    borderColor: tokens.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
  },
  coinCopy: { flex: 1, gap: 4, paddingRight: 12 },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  receiptLabel: { color: tokens.colors.muted, fontSize: tokens.typography.bodySmall.fontSize },
  receiptValue: { color: tokens.colors.text, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  receiptDivider: { height: 1, backgroundColor: tokens.colors.border },
  totalText: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  refreshQuote: { flexDirection: "row", alignItems: "center", gap: 7 },
  refreshText: { color: tokens.colors.blue, fontSize: tokens.typography.bodySmall.fontSize, fontWeight: "600" },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  footerTotal: { flex: 1, gap: 2 },
  footerLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  footerAmount: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  submitButton: {
    flex: 1.15,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  submitText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  disabled: { opacity: 0.45 },
});
