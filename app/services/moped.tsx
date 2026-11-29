import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useTokens } from "@/components/ui/useTokens";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";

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
  { id: "envelope", icon: "mail-outline", title: "Envelope / Docs", detail: "Up to 2 kg", maxKg: 2, baseFareAmd: 1500, etaMinutes: 20 },
  { id: "medium_box", icon: "cube-outline", title: "Medium Box", detail: "Up to 10 kg", maxKg: 10, baseFareAmd: 3500, etaMinutes: 30 },
  { id: "large_parcel", icon: "archive-outline", title: "Large Parcel", detail: "Up to 20 kg", maxKg: 20, baseFareAmd: 6000, etaMinutes: 45 },
];

export default function MopedScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<PackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card">("cash");

  const selectedPackage = packageOptions.find((p) => p.id === packageType);
  const estimatedFare = selectedPackage?.baseFareAmd ?? 0;
  const estimatedEta = selectedPackage?.etaMinutes ?? 20;

  const deliveryDetails = useMemo<DeliveryBookingDetails>(() => ({
    service: "moped",
    packageType,
    recipientName: recipientName.trim(),
    recipientPhone: normalizePhoneInput(recipientPhone),
    apartment: note.trim(),
    doorToDoor: true,
  }), [note, packageType, recipientName, recipientPhone]);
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
        <View style={styles.hero}>
          <DeliveryVehicleArtwork
            type="moped"
            photorealistic
            transparent
            style={styles.artwork}
          />
          <View style={styles.heroCopy}>
            <Text style={styles.heroTitle}>{t("delivery.mopedTitle")}</Text>
            <View style={styles.badge}>
              <Ionicons name="flash" size={13} color={tokens.colors.blue} />
              <Text style={styles.badgeText}>{t("delivery.mopedBadge")}</Text>
            </View>
          </View>
        </View>
      }
      deliveryOptions={(fareAmd, etaMinutes) => (
        <View style={styles.section}>
          {/* Send vs Receive toggle */}
          <View style={styles.modeRow}>
            <TouchableOpacity
              accessibilityLabel="Send a package"
              onPress={() => setDeliveryMode("send")}
              style={[styles.modePill, deliveryMode === "send" && styles.modePillActive]}
              activeOpacity={0.8}
            >
              <Text style={[styles.modeLabel, deliveryMode === "send" && styles.modeLabelActive]}>Send a package</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Receive a package"
              onPress={() => setDeliveryMode("receive")}
              style={[styles.modePill, deliveryMode === "receive" && styles.modePillActive]}
              activeOpacity={0.8}
            >
              <Text style={[styles.modeLabel, deliveryMode === "receive" && styles.modeLabelActive]}>Receive a package</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.sectionTitle}>{t("delivery.packageSize")}</Text>
          <ScrollView
            horizontal
            contentContainerStyle={styles.packageTierRow}
            showsHorizontalScrollIndicator={false}
          >
            {packageOptions.map((option) => {
              const selected = packageType === option.id;
              return (
                <TouchableOpacity
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setPackageType(option.id)}
                  style={[
                    styles.packageTier,
                    darkMode && styles.darkFrame,
                    selected && styles.packageTierSelected,
                  ]}
                >
                  <View style={styles.optionIcon}>
                    <Ionicons
                      name={option.icon}
                      size={24}
                      color={selected ? tokens.colors.blue : tokens.colors.muted}
                    />
                  </View>
                  <Text numberOfLines={1} style={styles.optionTitle}>
                    {option.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.optionDetail}>
                    {option.detail}
                  </Text>
                  <Text style={styles.optionFare}>
                    {new Intl.NumberFormat("hy-AM", {
                      style: "currency",
                      currency: "AMD",
                      maximumFractionDigits: 0,
                    }).format(option.baseFareAmd)}
                  </Text>
                  <Text style={styles.optionEta}>
                    {option.etaMinutes} {t("vehicle.minutesAway")}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {deliveryMode === "send" ? (
            <>
              <Text style={styles.sectionTitle}>{t("delivery.recipient")}</Text>
              <TextInput
                accessibilityLabel={t("delivery.recipientName")}
                autoCapitalize="words"
                onChangeText={setRecipientName}
                placeholder={t("delivery.recipientName")}
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, darkMode && styles.darkFrame]}
                value={recipientName}
              />
              <PhoneNumberInput
                accessibilityLabel={t("delivery.recipientPhone")}
                autoComplete="tel"
                onChangeText={setRecipientPhone}
                placeholder="+374 XXXXXXXXX"
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, darkMode && styles.darkFrame]}
                value={recipientPhone}
              />
              <TextInput
                accessibilityLabel="Note"
                onChangeText={setNote}
                placeholder="Note (optional)"
                placeholderTextColor={tokens.colors.muted}
                style={[styles.input, darkMode && styles.darkFrame]}
                value={note}
              />
            </>
          ) : (
            <Text style={styles.helper}>Provide pickup location when confirming</Text>
          )}

          {/* Payment method selector */}
          <Text style={styles.sectionTitle}>Payment method</Text>
          <View style={styles.paymentRow}>
            <TouchableOpacity
              accessibilityLabel="Cash"
              onPress={() => setPaymentMethod("cash")}
              style={[styles.paymentPill, paymentMethod === "cash" && styles.paymentPillActive]}
              activeOpacity={0.8}
            >
              <Ionicons name="cash-outline" size={20} color={paymentMethod === "cash" ? tokens.colors.blue : tokens.colors.muted} />
              <Text style={[styles.paymentLabel, paymentMethod === "cash" && styles.paymentLabelActive]}>Cash</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel="Card"
              onPress={() => setPaymentMethod("card")}
              style={[styles.paymentPill, paymentMethod === "card" && styles.paymentPillActive]}
              activeOpacity={0.8}
            >
              <Ionicons name="card-outline" size={20} color={paymentMethod === "card" ? tokens.colors.blue : tokens.colors.muted} />
              <Text style={[styles.paymentLabel, paymentMethod === "card" && styles.paymentLabelActive]}>Card</Text>
            </TouchableOpacity>
          </View>

          {!deliveryValid ? (
            <Text style={styles.helper}>{t("delivery.recipientRequired")}</Text>
          ) : null}
        </View>
      )}
    />
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    marginBottom: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  artwork: { width: 112, height: 92, backgroundColor: "transparent" },
  heroCopy: { flex: 1, gap: tokens.spacing.xs },
  heroTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueTint,
  },
  badgeText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    flexShrink: 1,
  },
  section: { gap: tokens.spacing.sm, marginBottom: tokens.spacing.md },
  modeRow: { flexDirection: "row", gap: tokens.spacing.sm, marginBottom: tokens.spacing.sm },
  modePill: { flex: 1, paddingVertical: tokens.spacing.sm, borderRadius: tokens.radii.pill, borderWidth: 1, borderColor: tokens.colors.border, alignItems: "center", backgroundColor: tokens.colors.surfaceMuted },
  modePillActive: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  modeLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.body.fontSize, fontWeight: "500" },
  modeLabelActive: { color: tokens.colors.onPrimary, fontWeight: "600" },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
    marginTop: tokens.spacing.xs,
  },
  packageTierRow: {
    gap: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.xxs,
  },
  packageTier: {
    width: 180,
    minHeight: 150,
    alignItems: "flex-start",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    padding: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  packageTierSelected: {
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    backgroundColor: tokens.colors.blueSoft,
  },
  darkFrame: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  optionIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    marginBottom: tokens.spacing.xxs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.soft,
  },
  optionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  optionDetail: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
  },
  optionCopy: { flex: 1, gap: tokens.spacing.xxs },
  optionEta: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  optionFare: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  input: {
    minHeight: 52,
    paddingHorizontal: tokens.spacing.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.input,
    color: tokens.colors.text,
    backgroundColor: tokens.colors.surface,
    fontSize: tokens.typography.label.fontSize,
  },
  paymentRow: { flexDirection: "row", gap: tokens.spacing.sm },
  paymentPill: { flex: 1, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingVertical: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, borderRadius: tokens.radii.pill, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surfaceMuted },
  paymentPillActive: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  paymentLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.body.fontSize, fontWeight: "500" },
  paymentLabelActive: { color: tokens.colors.onPrimary, fontWeight: "600" },
  helper: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
});
