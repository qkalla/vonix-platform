import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { Theme, type ThemePalette } from "@/constants/Theme";
import type { AppDispatch } from "@/store/store";
import {
  selectCargoVehicleClass,
  setCargoVehicleClass,
} from "@/store/vonixSlices";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import type { CargoVehicleClass } from "@/type";

type VehicleClass = CargoVehicleClass;

const cargoOptions: {
  id: VehicleClass;
}[] = [
  { id: "small_van" },
  { id: "medium_truck" },
  { id: "heavy_mover" },
];

const loaderSurcharge = (movers: 0 | 1 | 2) =>
  movers === 1 ? 2500 : movers === 2 ? 4500 : 0;
const packingSurcharge = 1500;

export default function CargoScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const dispatch = useDispatch<AppDispatch>();
  const selectedVehicleClass = useSelector(selectCargoVehicleClass);
  const [vehicleClass, setVehicleClass] = useState<VehicleClass>(selectedVehicleClass);
  const [movers, setMovers] = useState<0 | 1 | 2>(0);
  const [packingMaterials, setPackingMaterials] = useState(false);
  const addOnFareAmd = loaderSurcharge(movers) + (packingMaterials ? packingSurcharge : 0);
  const deliveryDetails = useMemo<DeliveryBookingDetails>(() => ({
    service: "cargo",
    vehicleClass,
    movers,
    packingMaterials,
    addOnFareAmd,
  }), [addOnFareAmd, movers, packingMaterials, vehicleClass]);
  const chooseVehicleClass = (nextClass: VehicleClass) => {
    if (nextClass !== vehicleClass) {
      setVehicleClass(nextClass);
      dispatch(setCargoVehicleClass(nextClass));
    }
  };

  return (
    <>
      <ServiceBookingScreen
        service="cargo"
        title={t("service.chooseCargo")}
        deliveryDetails={deliveryDetails}
        deliverySurchargeAmd={addOnFareAmd}
        hero={
          <View style={styles.hero}>
            <View style={styles.fleetArtwork} accessibilityLabel="Vonix cargo vehicle">
              <DeliveryVehicleArtwork
                type={
                  vehicleClass === "heavy_mover"
                    ? "xl_sprinter"
                    : vehicleClass === "medium_truck"
                      ? "medium_truck"
                      : "small_van"
                }
                photorealistic
                transparent
                style={styles.fleetVehicle}
              />
            </View>
            <View style={styles.heroCopy}>
              <Text style={styles.heroTitle}>{t("delivery.cargoTitle")}</Text>
              <View style={styles.badge}>
                <Ionicons name="cube" size={13} color={colors.blue} />
                <Text style={styles.badgeText}>{t("delivery.cargoBadge")}</Text>
              </View>
            </View>
          </View>
        }
        deliveryOptions={(fareAmd, etaMinutes) => (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t("delivery.vehicleSize")}</Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.vehicleTierRow}
              showsHorizontalScrollIndicator={false}
            >
              {cargoOptions.map((option) => {
                const selected = vehicleClass === option.id;
                return (
                  <TouchableOpacity
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => chooseVehicleClass(option.id)}
                    style={[
                      styles.vehicleTier,
                      darkMode && styles.darkFrame,
                      selected && styles.vehicleTierSelected,
                    ]}
                  >
                    <View style={styles.vehicleTierArtwork}>
                      <DeliveryVehicleArtwork
                        type={option.id === "heavy_mover" ? "xl_sprinter" : option.id}
                        photorealistic
                        transparent
                        style={styles.optionArtwork}
                      />
                    </View>
                    <Text numberOfLines={1} style={styles.optionTitle}>
                      {t(`delivery.vehicle.${option.id}`)}
                    </Text>
                    <Text numberOfLines={2} style={styles.optionDetail}>
                      {t(`delivery.capacity.${option.id}`)}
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

            <Text style={styles.sectionTitle}>{t("delivery.extraServices")}</Text>
            <View style={[styles.moversCard, darkMode && styles.darkFrame]}>
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>{t("delivery.loaders")}</Text>
                <Text style={styles.optionDetail}>{t("delivery.moverFare")}</Text>
              </View>
              <View style={styles.counter}>
                {([0, 1, 2] as const).map((count) => (
                  <TouchableOpacity
                    key={count}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: movers === count }}
                    onPress={() => setMovers(count)}
                    style={[styles.counterOption, movers === count && styles.counterOptionActive]}
                  >
                    <Text style={[styles.counterText, movers === count && styles.counterTextActive]}>
                      {count === 0 ? t("delivery.none") : `+${count}`}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
            <View style={[styles.extraCard, darkMode && styles.darkFrame]}>
              <View style={styles.optionCopy}>
                <Text style={styles.optionTitle}>{t("delivery.packing")}</Text>
                <Text style={styles.optionDetail}>{t("delivery.packingFare")}</Text>
              </View>
              <Switch
                accessibilityLabel={t("delivery.packing")}
                onValueChange={setPackingMaterials}
                trackColor={{ false: colors.border, true: colors.blue }}
                value={packingMaterials}
              />
            </View>
            {addOnFareAmd > 0 ? (
              <View style={styles.addOnSummary}>
                <Text style={styles.addOnLabel}>{t("delivery.addOns")}</Text>
                <Text style={styles.addOnAmount}>
                  +{new Intl.NumberFormat("hy-AM").format(addOnFareAmd)} ֏
                </Text>
              </View>
            ) : null}
          </View>
        )}
      />
    </>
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
  fleetArtwork: {
    width: 118,
    height: 76,
    alignItems: "center",
    justifyContent: "center",
  },
  fleetVehicle: {
    width: 118,
    height: 76,
  },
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
    backgroundColor: colors.blueSoft,
  },
  badgeText: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    flexShrink: 1,
  },
  section: { gap: Theme.spacing.sm, marginBottom: Theme.spacing.md },
  vehicleTierRow: {
    gap: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xxs,
    paddingHorizontal: Theme.spacing.xxs,
  },
  vehicleTier: {
    width: 164,
    minHeight: 150,
    alignItems: "flex-start",
    justifyContent: "center",
    gap: Theme.spacing.xxs,
    padding: Theme.spacing.sm,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  vehicleTierSelected: {
    borderWidth: 1,
    borderColor: colors.blue,
    backgroundColor: colors.blueSoft,
  },
  darkFrame: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  vehicleTierArtwork: {
    width: "100%",
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  sectionTitle: {
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    marginTop: Theme.spacing.xs,
  },
  optionArtwork: {
    position: "relative",
    overflow: "visible",
    width: 104,
    height: 52,
    borderRadius: 0,
    backgroundColor: "transparent",
  },
  optionCopy: { flex: 1, gap: Theme.spacing.xxs },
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
  moversCard: {
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  counter: { flexDirection: "row", gap: Theme.spacing.xs },
  counterOption: {
    minWidth: 60,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.input,
    backgroundColor: colors.soft,
  },
  counterOptionActive: { backgroundColor: colors.blue },
  counterText: { color: colors.text, fontSize: 11, fontWeight: "700" },
  counterTextActive: { color: Theme.brand.white },
  extraCard: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  addOnSummary: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.input,
    backgroundColor: colors.blueTint,
  },
  addOnLabel: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
  },
  addOnAmount: {
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});
