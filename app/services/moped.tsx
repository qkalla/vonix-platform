import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { Theme } from "@/constants/Theme";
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
              <Ionicons name="flash" size={13} color={Theme.colors.amber} />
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
                      color={selected ? Theme.colors.blue : Theme.colors.muted}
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
            placeholderTextColor={Theme.colors.muted}
            style={[styles.input, darkMode && styles.darkFrame]}
            value={recipientName}
          />
          <PhoneNumberInput
            accessibilityLabel={t("delivery.recipientPhone")}
            autoComplete="tel"
            onChangeText={setRecipientPhone}
            placeholder="+374 XXXXXXXXX"
            placeholderTextColor={Theme.colors.muted}
            style={[styles.input, darkMode && styles.darkFrame]}
            value={recipientPhone}
          />
          <TextInput
            accessibilityLabel={t("delivery.apartment")}
            onChangeText={setApartment}
            placeholder={t("delivery.apartment")}
            placeholderTextColor={Theme.colors.muted}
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
              trackColor={{ false: Theme.colors.border, true: Theme.colors.blue }}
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

const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
    marginBottom: 12,
    borderRadius: 20,
    backgroundColor: Theme.surfaces.elevated,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 3,
  },
  artwork: { width: 112, height: 92, backgroundColor: "transparent" },
  heroCopy: { flex: 1, gap: 8 },
  heroTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: Theme.colors.amberSoft,
  },
  badgeText: { color: Theme.colors.text, fontSize: 10, fontWeight: "700", flexShrink: 1 },
  section: { gap: 9, marginBottom: 12 },
  sectionTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800", marginTop: 5 },
  packageTierRow: { gap: 9, paddingVertical: 3, paddingHorizontal: 1 },
  packageTier: {
    width: 154,
    minHeight: 130,
    alignItems: "flex-start",
    justifyContent: "center",
    gap: 4,
    padding: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.surfaces.elevated,
  },
  packageTierSelected: {
    borderWidth: 1,
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.blueSoft,
  },
  darkFrame: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  optionIcon: {
    width: 39,
    height: 39,
    marginBottom: 3,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.soft,
  },
  optionTitle: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  optionDetail: { color: Theme.colors.muted, fontSize: 10, lineHeight: 14 },
  optionCopy: { flex: 1, gap: 3 },
  optionEta: { color: Theme.colors.muted, fontSize: 10, fontWeight: "700" },
  optionFare: { color: Theme.colors.text, fontSize: 12, fontWeight: "900" },
  input: {
    minHeight: 46,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    borderRadius: 12,
    color: Theme.colors.text,
    backgroundColor: Theme.surfaces.elevated,
    fontSize: 13,
  },
  doorCard: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.surfaces.elevated,
  },
  helper: { color: Theme.colors.danger, fontSize: 11, lineHeight: 15 },
});
