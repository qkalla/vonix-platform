import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { Theme, type ThemePalette } from "@/constants/Theme";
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
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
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
              <Ionicons name="flash" size={13} color={colors.blue} />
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
                      color={selected ? colors.blue : colors.muted}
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
            placeholderTextColor={colors.muted}
            style={[styles.input, darkMode && styles.darkFrame]}
            value={recipientName}
          />
          <PhoneNumberInput
            accessibilityLabel={t("delivery.recipientPhone")}
            autoComplete="tel"
            onChangeText={setRecipientPhone}
            placeholder="+374 XXXXXXXXX"
            placeholderTextColor={colors.muted}
            style={[styles.input, darkMode && styles.darkFrame]}
            value={recipientPhone}
          />
          <TextInput
            accessibilityLabel={t("delivery.apartment")}
            onChangeText={setApartment}
            placeholder={t("delivery.apartment")}
            placeholderTextColor={colors.muted}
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
              trackColor={{ false: colors.border, true: colors.blue }}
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

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    marginBottom: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    backgroundColor: colors.surface,
    ...Theme.card,
  },
  artwork: { width: 112, height: 92, backgroundColor: "transparent" },
  heroCopy: { flex: 1, gap: Theme.spacing.xs },
  heroTitle: {
    color: colors.text,
    fontSize: Theme.typography.title.fontSize,
    fontWeight: "600",
  },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.input,
    backgroundColor: colors.blueTint,
  },
  badgeText: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    flexShrink: 1,
  },
  section: { gap: Theme.spacing.sm, marginBottom: Theme.spacing.md },
  sectionTitle: {
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    marginTop: Theme.spacing.xs,
  },
  packageTierRow: {
    gap: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xxs,
    paddingHorizontal: Theme.spacing.xxs,
  },
  packageTier: {
    width: 164,
    minHeight: 130,
    alignItems: "flex-start",
    justifyContent: "center",
    gap: Theme.spacing.xs,
    padding: Theme.spacing.sm,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  packageTierSelected: {
    borderWidth: 1,
    borderColor: colors.blue,
    backgroundColor: colors.blueSoft,
  },
  darkFrame: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  optionIcon: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    marginBottom: Theme.spacing.xxs,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.input,
    backgroundColor: colors.soft,
  },
  optionTitle: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  optionDetail: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    lineHeight: Theme.typography.metadata.lineHeight,
  },
  optionCopy: { flex: 1, gap: Theme.spacing.xxs },
  optionEta: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  optionFare: {
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  input: {
    minHeight: 52,
    paddingHorizontal: Theme.spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: Theme.radii.input,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  doorCard: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  helper: {
    color: colors.danger,
    fontSize: Theme.typography.metadata.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
  },
});
