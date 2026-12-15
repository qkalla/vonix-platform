import { AppText as Text, PrimaryButton, Skeleton, TopBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Image, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { CommerceOfflineBanner } from "@/components/commerce/Skeletons";
import { VonixMap } from "@/components/map/VonixMap";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useConnectivity } from "@/services/connectivity";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLockedPress } from "@/components/useLockedPress";
import {
  formatAmd,
  buildSpecialInstructions,
} from "@/services/orderTotals";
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
type HandoffMode = "leaveDoor" | "meetOutside" | "callArrival" | null;

const HANDOFF_CHIPS: { key: Exclude<HandoffMode, null>; labelKey: string }[] = [
  { key: "leaveDoor", labelKey: "food.handoff.leaveDoor" },
  { key: "meetOutside", labelKey: "food.handoff.meetOutside" },
  { key: "callArrival", labelKey: "food.handoff.callArrival" },
];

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
  const { state: connectionState } = useConnectivity();
  const [cutlery, setCutlery] = useState(true);
  const [allergies, setAllergies] = useState("");
  const [apartment, setApartment] = useState("");
  const [floor, setFloor] = useState("");
  const [entrance, setEntrance] = useState("");
  const [handoff, setHandoff] = useState<HandoffMode>(null);
  const [doorCode, setDoorCode] = useState("");

  useEffect(() => {
    if (!quote && !quoteLoading && lines.length > 0 && deliveryPlace) {
      onRefreshQuote();
    }
  }, [deliveryPlace, lines.length, onRefreshQuote, quote, quoteLoading]);
  const hasQuote = !!quote;
  const canSubmit =
    !!deliveryPlace &&
    paymentConfirmed &&
    hasQuote &&
    connectionState === "online" &&
    lines.length > 0 &&
    quote !== null &&
    quote.meetsMinimumOrder &&
    quote.requiresAddressSelection === false &&
    !placing;
  const specialInstructions = buildSpecialInstructions({
    handoffLabel: handoff ? t(`food.handoff.${handoff}`) : undefined,
    entrance,
    floor,
    apartment,
    doorCode,
    comment: [
      !cutlery ? t("food.noCutlery") : "",
      allergies.trim() ? `${t("food.allergies")}: ${allergies.trim()}` : "",
    ]
      .filter(Boolean)
      .join(". ") || undefined,
  });
  const placeOrderPress = useLockedPress(async () => {
    selectionHaptic();
    onPlaceOrder(specialInstructions);
  });

  return (
    <View style={styles.screen}>
      <TopBar title={t("food.checkout")} fallbackRoute="/(tabs)" />
      <CommerceOfflineBanner />
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.mapBlock}>
          <View style={styles.mapPreview}>
            {deliveryPlace ? (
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
            ) : (
              <Ionicons name="map-outline" size={24} color={tokens.colors.textMuted} />
            )}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={onChooseAddress} style={styles.addressRows}>
            <View style={styles.addressLine}>
              <Text style={styles.addressLabel}>{t("food.deliveryAddress")}</Text>
              <Ionicons name="chevron-forward" size={16} color={tokens.colors.textMuted} />
            </View>
            <Text numberOfLines={2} style={styles.addressValue}>
              {deliveryPlace?.description ?? t("food.chooseAddress")}
            </Text>
            {deliveryPlace && (apartment || entrance || floor || doorCode) ? (
              <Text style={styles.addressMeta}>
                {[apartment, entrance, floor, doorCode].filter(Boolean).join(" · ")}
              </Text>
            ) : null}
            <View style={styles.detailInputs}>
              <TextInput
                accessibilityLabel="Apt / Suite"
                placeholder="Apt / Suite"
                placeholderTextColor={tokens.colors.textMuted}
                value={apartment}
                onChangeText={setApartment}
                style={styles.detailInput}
              />
              <TextInput
                accessibilityLabel="Entrance"
                placeholder="Entrance"
                placeholderTextColor={tokens.colors.textMuted}
                value={entrance}
                onChangeText={setEntrance}
                style={styles.detailInput}
              />
              <TextInput
                accessibilityLabel="Floor"
                placeholder="Floor"
                placeholderTextColor={tokens.colors.textMuted}
                value={floor}
                onChangeText={setFloor}
                style={styles.detailInput}
              />
              <TextInput
                accessibilityLabel="Door code"
                placeholder="Door code"
                placeholderTextColor={tokens.colors.textMuted}
                value={doorCode}
                onChangeText={setDoorCode}
                style={styles.detailInput}
              />
            </View>
          </TouchableOpacity>
        </View>

        <View style={styles.itemsSection}>
          <Text style={styles.restaurantName}>{restaurantName}</Text>
          {lines.map((line, index) => (
            <View key={line.key}>
              <View style={styles.itemRow}>
                <View style={styles.itemImage}>
                  {line.item.photoUrl ? (
                    <Image source={{ uri: line.item.photoUrl }} resizeMode="cover" style={StyleSheet.absoluteFill} />
                  ) : line.item.photoAsset ? (
                    <Image source={line.item.photoAsset} resizeMode="cover" style={StyleSheet.absoluteFill} />
                  ) : (
                    <Ionicons name="fast-food-outline" size={20} color={tokens.colors.textMuted} />
                  )}
                </View>
                <View style={styles.itemCopy}>
                  <Text numberOfLines={2} style={styles.itemName}>
                    {line.item.name}
                    {line.addons.length ? ` · ${line.addons.map(({ label }) => label).join(", ")}` : ""}
                  </Text>
                  <Text style={styles.itemQty}>{formatAmd(line.item.priceAmd)}</Text>
                </View>
                <View style={styles.qtyBadge}>
                  <Text style={styles.qtyBadgeText}>{line.quantity}</Text>
                </View>
                <Text style={styles.itemPrice}>
                  {formatAmd(
                    (line.item.priceAmd +
                      line.addons.reduce((sum, addon) => sum + addon.priceAmd, 0)) *
                      line.quantity,
                  )}
                </Text>
              </View>
              {index < lines.length - 1 ? <View style={styles.itemDivider} /> : null}
            </View>
          ))}
          <TouchableOpacity
            accessibilityRole="switch"
            accessibilityState={{ checked: cutlery }}
            onPress={() => setCutlery((value) => !value)}
            style={styles.plainRow}
          >
            <Text style={styles.plainRowLabel}>{t("food.includeCutlery")}</Text>
            <View style={[styles.switchTrack, cutlery && styles.switchTrackOn]}>
              <View style={[styles.switchThumb, cutlery && styles.switchThumbOn]} />
            </View>
          </TouchableOpacity>
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>{t("food.handoff.title")}</Text>
            <View style={styles.handoffChips}>
              {HANDOFF_CHIPS.map(({ key, labelKey }) => {
                const selected = handoff === key;
                return (
                  <TouchableOpacity
                    key={key}
                    accessibilityRole="button"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setHandoff(selected ? null : key)}
                    style={[styles.handoffChip, selected && styles.handoffChipActive]}
                  >
                    <Ionicons
                      name={selected ? "checkmark-circle" : "ellipse"}
                      size={18}
                      color={selected ? tokens.colors.ink : tokens.colors.textMuted}
                    />
                    <Text style={[styles.handoffChipLabel, selected && styles.handoffChipLabelActive]}>
                      {t(labelKey)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <TextInput
            accessibilityLabel={t("food.allergies")}
            maxLength={500}
            onChangeText={setAllergies}
            placeholder={t("food.allergiesPlaceholder")}
            placeholderTextColor={tokens.colors.textMuted}
            returnKeyType="done"
            style={styles.allergyInput}
            value={allergies}
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t("food.paymentMethod")}</Text>
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: paymentConfirmed }}
            onPress={onConfirmCashPayment}
            style={styles.plainRow}
          >
            <Ionicons name="cash-outline" size={20} color={paymentConfirmed ? tokens.colors.ink : tokens.colors.textMuted} />
            <Text style={styles.plainRowLabel}>{t("food.cashOnDelivery")}</Text>
            {paymentConfirmed ? <Ionicons name="checkmark-circle" size={18} color={tokens.colors.ink} /> : null}
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>{t("food.receipt")}</Text>
          {quoteLoading ? (
            <View
              accessibilityLabel={t("food.receipt")}
              accessibilityRole="progressbar"
              style={styles.quoteSkeleton}
            >
              <Skeleton width="48%" height={14} radius={6} />
              <Skeleton width="38%" height={14} radius={6} />
              <Skeleton width="55%" height={20} radius={6} />
            </View>
          ) : quote ? (
            <>
              <ReceiptRow styles={styles} label={t("food.itemsSubtotal")} value={formatAmd(quote.itemSubtotalAmd)} />
              <ReceiptRow styles={styles} label={t("food.deliveryFee")} value={formatAmd(quote.deliveryFeeAmd)} />
              <Text style={styles.sectionHint}>
                {`${quote.deliveryZoneName} · ${quote.deliveryDistanceKm.toFixed(1)} km · ~${quote.deliveryEtaMinutes} min`}
              </Text>
              {!quote.meetsMinimumOrder ? (
                <Text style={styles.sectionHint}>
                  {`Minimum order: ${formatAmd(quote.minimumOrderAmd)}`}
                </Text>
              ) : null}
              {quote.requiresAddressSelection ? (
                <Text style={styles.sectionHint}>{t("food.chooseAddressForQuote")}</Text>
              ) : null}
              <ReceiptRow styles={styles} label={t("food.serviceFee")} value={formatAmd(quote.serviceFeeAmd)} />
              {quote.welcomeDiscountAmd > 0 ? (
                <ReceiptRow styles={styles} label={t("promo.welcomeDiscount")} value={`−${formatAmd(quote.welcomeDiscountAmd)}`} />
              ) : null}
              {quote.coinRedemptionAmd > 0 ? (
                <ReceiptRow styles={styles} label={t("food.vonixCoins")} value={`−${formatAmd(quote.coinRedemptionAmd)}`} />
              ) : null}
              <View style={styles.receiptDivider} />
              <ReceiptRow styles={styles} bold label={t("food.orderTotal")} value={formatAmd(quote.totalAmd)} />
            </>
          ) : !deliveryPlace ? (
            <Text style={styles.sectionHint}>{t("food.chooseAddressForQuote")}</Text>
          ) : connectionState !== "online" ? (
            <Text style={styles.sectionHint}>{t("food.quoteUnavailable")}</Text>
          ) : (
            <TouchableOpacity accessibilityRole="button" onPress={onRefreshQuote} style={styles.refreshQuote}>
              <Ionicons name="refresh" size={17} color={tokens.colors.ink} />
              <Text style={styles.refreshText}>{t("food.refreshQuote")}</Text>
            </TouchableOpacity>
          )}
        </View>
        {maxCoinRedemptionAmd > 0 ? (
          <TouchableOpacity
            accessibilityRole="switch"
            accessibilityState={{ checked: vonixCoinsEnabled }}
            onPress={onToggleVonixCoins}
            style={styles.plainRow}
          >
            <Text style={styles.plainRowLabel}>{t("food.redeemCoins")}</Text>
            <View style={[styles.switchTrack, vonixCoinsEnabled && styles.switchTrackOn]}>
              <View style={[styles.switchThumb, vonixCoinsEnabled && styles.switchThumbOn]} />
            </View>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, tokens.spacing.md) }]}>
        <View style={styles.footerTotal}>
          <Text style={styles.footerLabel}>{t("food.orderTotal")}</Text>
          <Text style={styles.footerAmount}>{hasQuote ? formatAmd(quote.totalAmd) : "—"}</Text>
        </View>
        <PrimaryButton
          label={t("food.placeOrder")}
          disabled={!canSubmit}
          loading={placing}
          onPress={() => void placeOrderPress.run()}
          style={styles.submitButton}
        />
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
  content: { gap: tokens.spacing.lg, padding: tokens.spacing.screen, paddingBottom: tokens.spacing.xxl },
  mapBlock: { gap: tokens.spacing.sm },
  mapPreview: {
    height: 120,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.photo,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  addressRows: { gap: tokens.spacing.xxs },
  addressLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  addressLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  addressValue: { color: tokens.colors.text, fontSize: tokens.typography.bodyCompact.fontSize, fontWeight: "500", lineHeight: tokens.typography.bodyCompact.lineHeight },
  addressMeta: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  detailInputs: { flexDirection: "row", gap: tokens.spacing.xs, marginTop: tokens.spacing.xs },
  detailInput: {
    flex: 1,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  itemsSection: { gap: tokens.spacing.xs },
  restaurantName: { color: tokens.colors.text, fontSize: tokens.typography.cardTitleCompact.fontSize, fontWeight: "600" },
  itemRow: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs },
  itemImage: { width: 48, height: 48, overflow: "hidden", alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.small, backgroundColor: tokens.colors.surfaceMuted },
  itemCopy: { flex: 1, gap: 2 },
  itemName: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "500" },
  itemQty: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  qtyBadge: { minWidth: 24, height: 24, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderRadius: tokens.radii.small, backgroundColor: tokens.colors.blue },
  qtyBadgeText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  itemPrice: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  itemDivider: { height: StyleSheet.hairlineWidth, backgroundColor: tokens.colors.divider },
  plainRow: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  plainRowLabel: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "500" },
  handoffChips: { flexDirection: "row", gap: tokens.spacing.xs, flexWrap: "wrap" },
  handoffChip: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  handoffChipActive: { borderColor: tokens.colors.ink, backgroundColor: tokens.colors.surfaceMuted },
  handoffChipLabel: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  handoffChipLabelActive: { color: tokens.colors.text, fontWeight: "600" },
  section: { gap: tokens.spacing.xs },
  sectionLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  sectionHint: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize },
  switchTrack: { width: 42, height: 25, justifyContent: "center", padding: 3, borderRadius: 13, backgroundColor: tokens.colors.border },
  switchTrackOn: { backgroundColor: tokens.colors.ink },
  switchThumb: { width: 19, height: 19, borderRadius: 10, backgroundColor: tokens.colors.onPrimary },
  switchThumbOn: { alignSelf: "flex-end" },
  allergyInput: {
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
  },
  skeletonRow: { height: 18, borderRadius: tokens.radii.small, backgroundColor: tokens.colors.surfaceMuted },
  quoteSkeleton: { gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs },
  receiptRow: { minHeight: 28, flexDirection: "row", justifyContent: "space-between", gap: tokens.spacing.sm },
  receiptLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize },
  receiptValue: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "500", fontVariant: ["tabular-nums"] },
  receiptDivider: { height: StyleSheet.hairlineWidth, backgroundColor: tokens.colors.divider, marginVertical: tokens.spacing.xxs },
  totalText: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  refreshQuote: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  refreshText: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  footer: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.screen,
    paddingTop: tokens.spacing.md,
    borderTopWidth: 1,
    borderTopColor: tokens.colors.divider,
    backgroundColor: tokens.colors.background,
  },
  footerTotal: { flex: 1, gap: 2 },
  footerLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  footerAmount: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  submitButton: { minWidth: 168 },
});
