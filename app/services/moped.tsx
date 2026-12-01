import {
  AppText as Text,
  Badge,
  Divider,
  SegmentedControl,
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
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { useAppTheme } from "@/services/theme";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

type PackageType = "envelope" | "medium_box" | "large_parcel";
type DeliveryMode = "send" | "receive";

const packageOptions: {
  id: PackageType;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  maxKg: number;
  baseFareAmd: number;
  etaMinutes: number;
}[] = [
  {
    id: "envelope",
    icon: "mail-outline",
    title: "Envelope / Docs",
    detail: "Up to 2 kg",
    maxKg: 2,
    baseFareAmd: 1500,
    etaMinutes: 20,
  },
  {
    id: "medium_box",
    icon: "cube-outline",
    title: "Medium Box",
    detail: "Up to 10 kg",
    maxKg: 10,
    baseFareAmd: 3500,
    etaMinutes: 30,
  },
  {
    id: "large_parcel",
    icon: "archive-outline",
    title: "Large Parcel",
    detail: "Up to 20 kg",
    maxKg: 20,
    baseFareAmd: 6000,
    etaMinutes: 45,
  },
];

export default function MopedScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<PackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");

  const deliveryDetails = useMemo<DeliveryBookingDetails>(
    () => ({
      service: "moped",
      packageType,
      recipientName: recipientName.trim(),
      recipientPhone: normalizePhoneInput(recipientPhone),
      apartment: note.trim(),
      doorToDoor: true,
    }),
    [note, packageType, recipientName, recipientPhone],
  );

  const deliveryValid =
    deliveryMode === "send"
      ? recipientName.trim().length > 1 && isValidE164Phone(recipientPhone)
      : true;

  return (
    <ServiceBookingScreen
      service="moped"
      title={t("service.chooseMoped")}
      deliveryDetails={deliveryDetails}
      deliveryValid={deliveryValid}
      hero={
        <View
          style={[
            styles.hero,
            {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <DeliveryVehicleArtwork
            type="moped"
            photorealistic
            transparent
            style={styles.artwork}
          />
          <View style={styles.heroCopy}>
            <Text variant="cardTitle" style={{ color: tokens.colors.text }}>
              {t("delivery.mopedTitle")}
            </Text>
            <Badge label={t("delivery.mopedBadge")} tone="primary" />
          </View>
        </View>
      }
      deliveryOptions={(fareAmd, etaMinutes) => (
        <View style={styles.section}>
          <SegmentedControl
            value={deliveryMode === "send" ? "Send a package" : "Receive a package"}
            onChange={(val) => {
              selectionHaptic();
              setDeliveryMode(val === "Receive a package" ? "receive" : "send");
            }}
            options={["Send a package", "Receive a package"]}
          />

          <Text
            variant="sectionTitle"
            style={{ color: tokens.colors.text, marginTop: 8 }}
          >
            {t("delivery.packageSize")}
          </Text>

          <ScrollView
            horizontal
            contentContainerStyle={styles.packageTierRow}
            showsHorizontalScrollIndicator={false}
          >
            {packageOptions.map((option) => {
              const selected = packageType === option.id;
              const shownFare =
                selected && typeof fareAmd === "number" && fareAmd > 0
                  ? fareAmd
                  : option.baseFareAmd;
              const shownEta =
                selected && typeof etaMinutes === "number" && etaMinutes > 0
                  ? etaMinutes
                  : option.etaMinutes;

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
                    {
                      backgroundColor: selected
                        ? tokens.colors.primarySoft
                        : tokens.colors.surface,
                      borderColor: selected
                        ? tokens.colors.primary
                        : tokens.colors.border,
                      borderWidth: selected ? 2 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.optionIcon,
                      {
                        backgroundColor: selected
                          ? tokens.colors.primary
                          : tokens.colors.surfaceMuted,
                      },
                    ]}
                  >
                    <Ionicons
                      name={option.icon}
                      size={22}
                      color={selected ? "#FFFFFF" : tokens.colors.textMuted}
                    />
                  </View>
                  <Text
                    variant="label"
                    weight="semibold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text }}
                  >
                    {option.title}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={1}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {option.detail}
                  </Text>
                  <View style={styles.tierFooter}>
                    <Text
                      variant="bodyCompact"
                      weight="bold"
                      tabular
                      style={{
                        color: selected
                          ? tokens.colors.primary
                          : tokens.colors.text,
                      }}
                    >
                      {formatAmd(shownFare)}
                    </Text>
                    <Text
                      variant="captionSmall"
                      tabular
                      style={{ color: tokens.colors.textSubtle }}
                    >
                      {`${shownEta} min`}
                    </Text>
                  </View>
                </TapScale>
              );
            })}
          </ScrollView>

          <Divider />

          {deliveryMode === "send" ? (
            <View style={{ gap: 10 }}>
              <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
                {t("delivery.recipient")}
              </Text>
              <TextField
                label={t("delivery.recipientName")}
                value={recipientName}
                onChangeText={setRecipientName}
                placeholder={t("delivery.recipientName")}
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
                  darkMode ? undefined : undefined,
                ]}
                value={recipientPhone}
              />
              <TextField
                label="Delivery note"
                value={note}
                onChangeText={setNote}
                placeholder="Entrance, floor, or fragile note (optional)"
              />
            </View>
          ) : (
            <Text variant="bodyCompact" style={{ color: tokens.colors.textMuted }}>
              Provide the pickup location on the map when confirming your courier.
            </Text>
          )}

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
                      ? tokens.colors.primarySoft
                      : tokens.colors.surfaceMuted,
                  borderColor:
                    paymentMethod === "cash"
                      ? tokens.colors.primary
                      : tokens.colors.border,
                  borderWidth: paymentMethod === "cash" ? 2 : 1,
                },
              ]}
            >
              <Ionicons
                name="cash-outline"
                size={20}
                color={
                  paymentMethod === "cash"
                    ? tokens.colors.primary
                    : tokens.colors.textMuted
                }
              />
              <Text
                variant="label"
                weight="semibold"
                style={{
                  color:
                    paymentMethod === "cash"
                      ? tokens.colors.primary
                      : tokens.colors.text,
                }}
              >
                Cash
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
                      ? tokens.colors.primarySoft
                      : tokens.colors.surfaceMuted,
                  borderColor:
                    paymentMethod === "card"
                      ? tokens.colors.primary
                      : tokens.colors.border,
                  borderWidth: paymentMethod === "card" ? 2 : 1,
                },
              ]}
            >
              <Ionicons
                name="card-outline"
                size={20}
                color={
                  paymentMethod === "card"
                    ? tokens.colors.primary
                    : tokens.colors.textMuted
                }
              />
              <Text
                variant="label"
                weight="semibold"
                style={{
                  color:
                    paymentMethod === "card"
                      ? tokens.colors.primary
                      : tokens.colors.text,
                }}
              >
                Card
              </Text>
            </TapScale>
          </View>

          {!deliveryValid ? (
            <Text variant="captionSmall" style={{ color: tokens.colors.danger }}>
              {t("delivery.recipientRequired")}
            </Text>
          ) : null}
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
    padding: 16,
    marginBottom: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  artwork: {
    width: 108,
    height: 86,
    backgroundColor: "transparent",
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
  packageTierRow: {
    gap: 10,
    paddingVertical: 4,
  },
  packageTier: {
    width: 158,
    padding: 14,
    borderRadius: 16,
    gap: 6,
  },
  optionIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  tierFooter: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 6,
  },
  phoneInput: {
    height: 48,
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
  },
});
