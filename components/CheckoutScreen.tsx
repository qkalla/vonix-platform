import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { VonixMap } from "@/components/map/VonixMap";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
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

  return (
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
          <Ionicons name="receipt-outline" size={19} color={Theme.colors.blue} />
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
          color={Theme.colors.muted}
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
            <Ionicons name="options-outline" size={17} color={Theme.colors.blue} />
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
          placeholderTextColor={Theme.colors.muted}
          returnKeyType="done"
          style={[styles.allergyInput, darkMode && styles.darkInput]}
          value={allergies}
        />
      </View>

      <View style={[styles.card, darkMode && styles.darkPanel]}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIcon}>
            <Ionicons name="location-outline" size={17} color={Theme.colors.blue} />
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
                  <Ionicons name="location" size={16} color="#FFFFFF" />
                </View>
              </>
            ) : (
              <Ionicons name="map-outline" size={25} color={Theme.colors.blue} />
            )}
          </View>
          <View style={styles.addressCopy}>
            <Text style={styles.addressTitle}>
              {deliveryPlace?.description ?? t("food.chooseAddress")}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Theme.colors.muted} />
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
              color={deliveryPinConfirmed ? Theme.colors.blue : Theme.colors.muted}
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
            <Ionicons name="wallet-outline" size={17} color={Theme.colors.blue} />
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
              color={paymentConfirmed ? Theme.colors.blue : Theme.colors.muted}
            />
            <View style={styles.paymentTextWrap}>
              <Text style={styles.paymentText}>{t("food.cashOnDelivery")}</Text>
              <Text style={styles.unavailable}>
                {paymentConfirmed ? t("food.cashConfirmed") : t("food.confirmCash")}
              </Text>
            </View>
            {paymentConfirmed ? (
              <Ionicons name="checkmark-circle" size={18} color={Theme.colors.blue} />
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
            <Ionicons name="card-outline" size={18} color={Theme.colors.muted} />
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
        {quoteLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Theme.colors.blue} />
            <Text style={styles.cardSubtitle}>{t("food.quoteLoading")}</Text>
          </View>
        ) : quote ? (
          <>
            <ReceiptRow label={t("food.itemsSubtotal")} value={formatAmd(quote.itemSubtotalAmd)} />
            <ReceiptRow label={t("food.deliveryFee")} value={formatAmd(quote.deliveryFeeAmd)} />
            <Text style={styles.cardSubtitle}>
              {t("food.deliveryDistance").replace(
                "{distance}",
                quote.deliveryDistanceMeters < 1_000
                  ? `${Math.round(quote.deliveryDistanceMeters)} m`
                  : `${(quote.deliveryDistanceMeters / 1_000).toFixed(2)} km`,
              )}
            </Text>
            <ReceiptRow label={t("food.serviceFee")} value={formatAmd(quote.serviceFeeAmd)} />
            {quote.welcomeDiscountAmd > 0 ? (
              <ReceiptRow
                label={t("promo.welcomeDiscount")}
                value={`−${formatAmd(quote.welcomeDiscountAmd)}`}
              />
            ) : null}
            {quote.coinRedemptionAmd > 0 ? (
              <ReceiptRow
                label={t("food.vonixCoins")}
                value={`−${formatAmd(quote.coinRedemptionAmd)}`}
              />
            ) : null}
            <View style={styles.receiptDivider} />
            <ReceiptRow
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
            <Ionicons name="refresh" size={17} color={Theme.colors.blue} />
            <Text style={styles.refreshText}>{t("food.refreshQuote")}</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.cardSubtitle}>{t("food.chooseAddressForQuote")}</Text>
        )}
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        disabled={!canSubmit}
        onPress={() => onPlaceOrder(specialInstructions)}
        style={[styles.submitButton, !canSubmit && styles.disabled]}
      >
        {placing ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Text style={styles.submitText}>{t("food.placeOrder")}</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

function ReceiptRow({
  label,
  value,
  bold = false,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <View style={styles.receiptRow}>
      <Text style={[styles.receiptLabel, bold && styles.totalText]}>{label}</Text>
      <Text style={[styles.receiptValue, bold && styles.totalText]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, padding: 14, paddingBottom: 30 },
  summaryHeader: {
    minHeight: 67,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 13,
    borderRadius: 18,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  darkPanel: {
    backgroundColor: "#151515",
    borderWidth: 0,
    borderColor: "transparent",
  },
  summaryIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blueSoft,
  },
  summaryCopy: { flex: 1, gap: 4 },
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  cardTitle: { color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  cardSubtitle: { color: Theme.colors.muted, fontSize: 10, lineHeight: 15 },
  summaryLines: {
    gap: 10,
    paddingHorizontal: 13,
    paddingBottom: 5,
  },
  lineRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  lineName: { flex: 1, color: Theme.colors.text, fontSize: 10, lineHeight: 15 },
  linePrice: { color: Theme.colors.text, fontSize: 10, fontWeight: "800" },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  sectionIcon: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.blueSoft,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingTop: 2,
  },
  optionCopy: { flex: 1, gap: 3 },
  optionTitle: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  switchTrack: {
    width: 42,
    height: 25,
    justifyContent: "center",
    padding: 3,
    borderRadius: 13,
    backgroundColor: Theme.colors.border,
  },
  switchTrackOn: { backgroundColor: Theme.colors.blue },
  switchThumb: {
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
  },
  switchThumbOn: { alignSelf: "flex-end" },
  allergyInput: {
    minHeight: 43,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.background,
    color: Theme.colors.text,
    fontSize: 11,
  },
  darkInput: {
    backgroundColor: "#0A0A0A",
    borderWidth: 0,
    borderColor: "transparent",
  },
  addressCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  addressPreview: {
    width: 65,
    height: 58,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blueSoft,
  },
  mapPinBadge: {
    width: 27,
    height: 27,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: Theme.colors.blue,
  },
  addressCopy: { flex: 1, gap: 4 },
  addressTitle: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  confirmRow: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 2,
  },
  confirmText: { color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  paymentRow: { gap: 8 },
  paymentOption: {
    minHeight: 47,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 11,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  darkPaymentOption: {
    backgroundColor: "#111111",
    borderWidth: 0,
    borderColor: "transparent",
  },
  paymentSelected: {
    borderWidth: 1,
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.blueSoft,
  },
  darkPaymentSelected: {
    borderWidth: 1,
    borderColor: "#2563EB",
    backgroundColor: "#111B2B",
  },
  paymentDisabled: { opacity: 0.62 },
  darkPaymentDisabled: {
    borderColor: Theme.colors.border,
  },
  paymentText: { flex: 1, color: Theme.colors.text, fontSize: 11, fontWeight: "800" },
  paymentTextWrap: { flex: 1, gap: 2 },
  mutedText: { color: Theme.colors.muted },
  unavailable: { color: Theme.colors.muted, fontSize: 9 },
  receiptCard: {
    gap: 11,
    padding: 15,
    borderRadius: 18,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  coinOption: {
    alignItems: "center",
    backgroundColor: Theme.colors.surface,
    borderColor: Theme.colors.border,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 16,
  },
  coinCopy: { flex: 1, gap: 4, paddingRight: 12 },
  loadingRow: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 9 },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  receiptLabel: { color: Theme.colors.muted, fontSize: 11 },
  receiptValue: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  receiptDivider: { height: 1, backgroundColor: Theme.colors.border },
  totalText: { color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  refreshQuote: { flexDirection: "row", alignItems: "center", gap: 7 },
  refreshText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "800" },
  submitButton: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 17,
    backgroundColor: Theme.colors.blue,
  },
  submitText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
});
