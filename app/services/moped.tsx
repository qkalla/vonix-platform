import {
  AppText as Text,
  Badge,
  BottomSheet,
  Button,
  Divider,
  SegmentedControl,
  ShimmerBar,
  Switch,
  TextField,
} from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import { useAppTheme } from "@/services/theme";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import {
  buildMopedDeliveryDetails,
  isMopedDeliveryComplete,
  MOPED_PACKAGE_OPTIONS,
  type MopedPackageType,
} from "@/services/deliveryPricing";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

type DeliveryMode = "send" | "receive";

const DIRECTION_MODES: readonly DeliveryMode[] = ["send", "receive"];

export default function MopedScreen() {
  const { t } = useLanguage();
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const uiDark = darkMode;
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<MopedPackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");
  const [doorToDoor, setDoorToDoor] = useState(true);
  const [optionsVisible, setOptionsVisible] = useState(false);

  const deliveryDetails = useMemo<DeliveryBookingDetails>(
    () => ({
      ...buildMopedDeliveryDetails({
        packageType,
        recipientName: recipientName.trim(),
        recipientPhone: normalizePhoneInput(recipientPhone),
        note,
      }),
      doorToDoor,
    }),
    [doorToDoor, note, packageType, recipientName, recipientPhone],
  );

  const deliveryValid =
    deliveryMode === "send"
      ? isMopedDeliveryComplete(
          "send",
          recipientName,
          normalizePhoneInput(recipientPhone),
        ) && isValidE164Phone(recipientPhone)
      : true;

  return (
    <ServiceBookingScreen
      service="moped"
      title={t("service.chooseMoped")}
      deliveryDetails={deliveryDetails}
      deliveryValid={deliveryValid}
      hero={
        <View style={styles.hero}>
          <View style={styles.artworkWrap}>
            <DeliveryVehicleArtwork
              type="moped"
              photorealistic
              transparent
              style={styles.artwork}
            />
          </View>
          <View style={styles.heroCopy}>
            <Text variant="cardTitle" style={{ color: tokens.colors.text }}>
              {t("delivery.mopedTitle")}
            </Text>
            <Badge label={t("delivery.mopedBadge")} tone="neutral" />
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {t("delivery.expressCapacity")}
            </Text>
          </View>
        </View>
      }
      deliveryOptions={(fareAmd, etaMinutes) => (
        <View style={styles.section}>
          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("delivery.direction")}
          </Text>
          <View style={styles.directionRow}>
            {DIRECTION_MODES.map((mode) => {
              const active = deliveryMode === mode;
              return (
                <TapScale
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    selectionHaptic();
                    setDeliveryMode(mode);
                  }}
                  style={[
                    styles.directionCard,
                    active && styles.directionCardActive,
                    {
                      borderColor: active
                        ? tokens.colors.primary
                        : tokens.colors.border,
                      backgroundColor: active
                        ? tokens.colors.primarySoft
                        : tokens.colors.surfaceMuted,
                      borderWidth: active ? 1.5 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      mode === "send"
                        ? "paper-plane-outline"
                        : "arrow-down-circle-outline"
                    }
                    size={24}
                    color={active ? tokens.colors.onPrimary : tokens.colors.textMuted}
                  />
                  <View style={styles.directionCopy}>
                    <Text
                      variant="bodyCompact"
                      weight="semibold"
                      style={{
                        color: active
                          ? tokens.colors.onPrimary
                          : tokens.colors.text,
                      }}
                    >
                      {t(mode === "send" ? "delivery.sendPackage" : "delivery.receivePackage")}
                    </Text>
                    <Text
                      variant="captionSmall"
                      style={{
                        color: active
                          ? tokens.colors.onPrimaryMuted
                          : tokens.colors.textMuted,
                      }}
                    >
                      {t(
                        mode === "send"
                          ? "delivery.sendHint"
                          : "delivery.receiveHint",
                      )}
                    </Text>
                  </View>
                </TapScale>
              );
            })}
          </View>

          <Divider />

          <Text
            variant="sectionTitle"
            style={{ color: tokens.colors.text, marginTop: 4 }}
          >
            {t("delivery.packageSize")}
          </Text>

          <ScrollView
            horizontal
            contentContainerStyle={styles.packageTierRow}
            showsHorizontalScrollIndicator={false}
          >
            {MOPED_PACKAGE_OPTIONS.map((option) => {
              const selected = packageType === option.id;
              const quotedFare =
                selected && typeof fareAmd === "number" && fareAmd > 0
                  ? fareAmd
                  : undefined;
              const quotedEta =
                selected && typeof etaMinutes === "number" && etaMinutes > 0
                  ? etaMinutes
                  : undefined;

              return (
                <TapScale
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    selectionHaptic();
                    setPackageType(option.id);
                  }}
                  style={[
                    styles.packageTier,
                    selected && styles.packageTierSelected,
                    {
                      backgroundColor: tokens.colors.surface,
                      borderColor: selected
                        ? tokens.colors.primary
                        : tokens.colors.border,
                      borderWidth: selected ? 1.5 : 1,
                    },
                  ]}
                >
                  <Ionicons
                    name={option.icon}
                    size={22}
                    color={selected ? tokens.colors.primary : tokens.colors.textMuted}
                  />
                  <Text
                    variant="label"
                    weight="semibold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text }}
                  >
                    {t(option.titleKey)}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t(option.detailKey)}
                  </Text>
                  {quotedFare !== undefined || quotedEta !== undefined ? (
                    <View style={styles.tierFooter}>
                      {quotedFare !== undefined ? (
                        <Text
                          variant="bodyCompact"
                          weight="bold"
                          tabular
                          style={{
                            color: tokens.colors.text,
                          }}
                        >
                          {formatAmd(quotedFare)}
                        </Text>
                      ) : null}
                      {quotedEta !== undefined ? (
                        <Text
                          variant="captionSmall"
                          tabular
                          style={{ color: tokens.colors.textMuted }}
                        >
                          {`${quotedEta} min`}
                        </Text>
                      ) : null}
                    </View>
                  ) : selected ? (
                    <View style={styles.tierFooter}>
                      <ShimmerBar width={64} height={14} />
                    </View>
                  ) : null}
                </TapScale>
              );
            })}
          </ScrollView>

          <Divider />

          {deliveryMode === "send" ? (
            <View style={styles.recipientSection}>
              <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
                {t("delivery.recipient")}
              </Text>
              <TextField
                label={t("delivery.recipientName")}
                value={recipientName}
                onChangeText={setRecipientName}
                placeholder={t("delivery.recipientNamePlaceholder")}
                leftIcon="person-outline"
              />
              <PhoneNumberInput
                accessibilityLabel={t("delivery.recipientPhone")}
                autoComplete="tel"
                onChangeText={setRecipientPhone}
                placeholder="+374 XX XXX XXX"
                placeholderTextColor={tokens.colors.textSubtle}
                style={[
                  styles.phoneInput,
                  {
                    color: tokens.colors.text,
                    backgroundColor: tokens.colors.surfaceMuted,
                    borderColor: tokens.colors.border,
                  },
                ]}
                value={recipientPhone}
              />
              <TextField
                label={t("delivery.noteLabel")}
                value={note}
                onChangeText={setNote}
                placeholder={t("delivery.notePlaceholder")}
                leftIcon="chatbubble-outline"
              />
              {!deliveryValid ? (
                <Text variant="captionSmall" style={{ color: tokens.colors.danger }}>
                  {t("delivery.recipientRequired")}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={styles.receiveHintSection}>
              <Text variant="bodyCompact" style={{ color: tokens.colors.textMuted }}>
                {t("delivery.receiveHint")}
              </Text>
            </View>
          )}

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("delivery.optionsTitle")}
            onPress={() => {
              selectionHaptic();
              setOptionsVisible(true);
            }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              minHeight: 48,
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderTopColor: tokens.colors.border,
              borderBottomColor: tokens.colors.border,
              paddingVertical: 6,
            }}
          >
            <Ionicons
              name="options-outline"
              size={20}
              color={tokens.colors.text}
            />
            <Text
              variant="label"
              weight="semibold"
              style={{ color: tokens.colors.text, flex: 1 }}
            >
              {t("delivery.optionsTitle")}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={16}
              color={tokens.colors.muted}
            />
          </TouchableOpacity>
          <BottomSheet
            visible={optionsVisible}
            title={t("delivery.optionsTitle")}
            onClose={() => setOptionsVisible(false)}
          >
            <View
              style={{
                gap: 14,
                paddingHorizontal: tokens.spacing.md,
                paddingBottom: tokens.spacing.xs,
              }}
            >
              <Switch
                label={t("delivery.thermalBagOption")}
                value={packageType === "thermal_bag"}
                onValueChange={(v) => {
                  selectionHaptic();
                  setPackageType(v ? "thermal_bag" : "envelope");
                }}
              />
              <Switch
                label={t("delivery.doorToDoorOption")}
                value={doorToDoor}
                onValueChange={(v) => {
                  selectionHaptic();
                  setDoorToDoor(v);
                }}
              />
              <TextField
                label={t("delivery.noteLabel")}
                value={note}
                onChangeText={setNote}
                placeholder={t("delivery.notePlaceholder")}
              />
              <Button
                label={t("checkout.apply")}
                onPress={() => setOptionsVisible(false)}
              />
            </View>
          </BottomSheet>

          <Divider />

          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("checkout.payment")}
          </Text>
          <View style={styles.paymentRow}>
            <TapScale
              accessibilityRole="button"
              accessibilityState={{ selected: paymentMethod === "cash" }}
              onPress={() => {
                selectionHaptic();
                setPaymentMethod("cash");
              }}
              style={[
                styles.paymentPill,
                {
                  backgroundColor:
                    paymentMethod === "cash"
                      ? (uiDark ? '#FFFFFF' : '#111827')
                      : tokens.colors.surfaceMuted,
                  borderColor:
                    paymentMethod === "cash"
                      ? (uiDark ? '#111827' : tokens.colors.border)
                      : tokens.colors.border,
                  borderWidth: paymentMethod === "cash" ? 1.5 : 1,
                },
              ]}
            >
              <Ionicons
                name="cash-outline"
                size={20}
                color={
                  paymentMethod === "cash"
                    ? (uiDark ? '#111827' : '#FFFFFF')
                    : tokens.colors.textMuted
                }
              />
              <Text
                variant="label"
                weight="semibold"
                style={{
                  color:
                    paymentMethod === "cash"
                      ? (uiDark ? '#111827' : '#FFFFFF')
                      : tokens.colors.text,
                }}
              >
                {t("payment.cash")}
              </Text>
            </TapScale>

            <TapScale
              accessibilityRole="button"
              accessibilityState={{ selected: paymentMethod === "card" }}
              onPress={() => {
                selectionHaptic();
                setPaymentMethod("card");
              }}
              style={[
                styles.paymentPill,
                {
                  backgroundColor:
                    paymentMethod === "card"
                      ? (uiDark ? '#FFFFFF' : '#111827')
                      : tokens.colors.surfaceMuted,
                  borderColor:
                    paymentMethod === "card"
                      ? (uiDark ? '#111827' : tokens.colors.border)
                      : tokens.colors.border,
                  borderWidth: paymentMethod === "card" ? 1.5 : 1,
                },
              ]}
            >
              <Ionicons
                name="card-outline"
                size={20}
                color={
                  paymentMethod === "card"
                    ? (uiDark ? '#111827' : '#FFFFFF')
                    : tokens.colors.textMuted
                }
              />
              <Text
                variant="label"
                weight="semibold"
                style={{
                  color:
                    paymentMethod === "card"
                      ? (uiDark ? '#111827' : '#FFFFFF')
                      : tokens.colors.text,
                }}
              >
                {t("payment.card")}
              </Text>
            </TapScale>
          </View>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingBottom: 8,
  },
  artworkWrap: {
    width: 108,
    height: 86,
    alignItems: "center",
    justifyContent: "center",
  },
  artwork: {
    width: 108,
    height: 86,
  },
  heroCopy: {
    flex: 1,
    gap: 6,
    alignItems: "flex-start",
  },
  section: {
    gap: 12,
    paddingBottom: 16,
  },
  directionRow: {
    flexDirection: "row",
    gap: 10,
  },
  directionCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  directionCardActive: {
    borderWidth: 1.5,
  },
  directionCopy: {
    gap: 2,
  },
  packageTierRow: {
    gap: 10,
    paddingVertical: 4,
  },
  packageTier: {
    width: 176,
    padding: 14,
    borderRadius: 16,
    gap: 6,
    borderWidth: 1,
  },
  packageTierSelected: {
    borderWidth: 1.5,
  },
  tierFooter: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 6,
  },
  moversRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
  },
  recipientSection: {
    gap: 10,
  },
  receiveHintSection: {
    paddingVertical: 8,
  },
  phoneInput: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  paymentRow: {
    flexDirection: "row",
    gap: 10,
  },
  paymentPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
});
