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

type PackageType = "envelope" | "small_box" | "thermal_bag";

const packageOptions: {
  id: PackageType;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
}[] = [
  { id: "envelope", icon: "mail-outline", title: "Envelope / documents", detail: "Fast documents & keys" },
  { id: "small_box", icon: "cube-outline", title: "Small box", detail: "Up to 5 kg · electronics, gifts" },
  { id: "thermal_bag", icon: "fast-food-outline", title: "Thermal food bag", detail: "Temperature-controlled food" },
];

export default function MopedScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [packageType, setPackageType] = useState<PackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [apartment, setApartment] = useState("");
  const [doorToDoor, setDoorToDoor] = useState(true);

  const deliveryDetails = useMemo<DeliveryBookingDetails>(() => ({
    service: "moped",
    packageType,
    recipientName: recipientName.trim(),
    recipientPhone: normalizePhoneInput(recipientPhone),
    apartment: apartment.trim(),
    doorToDoor,
  }), [apartment, doorToDoor, packageType, recipientName, recipientPhone]);
  const deliveryValid =
    recipientName.trim().length > 1 &&
    isValidE164Phone(recipientPhone);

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
                      size={20}
                      color={selected ? tokens.colors.blue : tokens.colors.muted}
                    />
                  </View>
                  <Text numberOfLines={1} style={styles.optionTitle}>
                    {t(`delivery.package.${option.id}`)}
                  </Text>
                  <Text numberOfLines={1} style={styles.optionDetail}>
                    {t(`delivery.packageDetail.${option.id}`)}
                  </Text>
                  {selected && fareAmd !== undefined ? (
                    <Text style={styles.optionFare}>
                      {new Intl.NumberFormat("hy-AM", {
                        style: "currency",
                        currency: "AMD",
                        maximumFractionDigits: 0,
                      }).format(fareAmd)}
                    </Text>
                  ) : null}
                  {selected && etaMinutes !== undefined ? (
                    <Text style={styles.optionEta}>
                      {etaMinutes} {t("vehicle.minutesAway")}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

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
            accessibilityLabel={t("delivery.apartment")}
            onChangeText={setApartment}
            placeholder={t("delivery.apartment")}
            placeholderTextColor={tokens.colors.muted}
            style={[styles.input, darkMode && styles.darkFrame]}
            value={apartment}
          />
          <View style={[styles.doorCard, darkMode && styles.darkFrame]}>
            <View style={styles.optionCopy}>
              <Text style={styles.optionTitle}>{t("delivery.doorToDoor")}</Text>
              <Text style={styles.optionDetail}>{t("delivery.doorToDoorDetail")}</Text>
            </View>
            <Switch
              accessibilityLabel={t("delivery.doorToDoor")}
              onValueChange={setDoorToDoor}
              trackColor={{ false: tokens.colors.border, true: tokens.colors.blue }}
              value={doorToDoor}
            />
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
    width: 164,
    minHeight: 130,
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
  doorCard: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  helper: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
});
