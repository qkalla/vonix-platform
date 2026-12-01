import { AppText as Text, Badge, Divider, Switch } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import { selectCargoVehicleClass, setCargoVehicleClass } from "@/store/vonixSlices";
import type { AppDispatch } from "@/store/store";
import type { CargoVehicleClass } from "@/type";
import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";

type VehicleClass = CargoVehicleClass;

const cargoOptions: { id: VehicleClass }[] = [
  { id: "small_van" },
  { id: "medium_truck" },
  { id: "heavy_mover" },
];

const loaderSurcharge = (movers: 0 | 1 | 2) =>
  movers === 1 ? 2500 : movers === 2 ? 4500 : 0;
const packingSurcharge = 1500;

export default function CargoScreen() {
  const { t } = useLanguage();
  const tokens = useTokens();
  const dispatch = useDispatch<AppDispatch>();
  const selectedVehicleClass = useSelector(selectCargoVehicleClass);
  const [vehicleClass, setVehicleClass] =
    useState<VehicleClass>(selectedVehicleClass);
  const [movers, setMovers] = useState<0 | 1 | 2>(0);
  const [packingMaterials, setPackingMaterials] = useState(false);

  const addOnFareAmd =
    loaderSurcharge(movers) + (packingMaterials ? packingSurcharge : 0);

  const deliveryDetails = useMemo<DeliveryBookingDetails>(
    () => ({
      service: "cargo",
      vehicleClass,
      movers,
      packingMaterials,
      addOnFareAmd,
    }),
    [addOnFareAmd, movers, packingMaterials, vehicleClass],
  );

  const chooseVehicleClass = (nextClass: VehicleClass) => {
    selectionHaptic();
    if (nextClass !== vehicleClass) {
      setVehicleClass(nextClass);
      dispatch(setCargoVehicleClass(nextClass));
    }
  };

  return (
    <ServiceBookingScreen
      service="cargo"
      title={t("service.chooseCargo")}
      deliveryDetails={deliveryDetails}
      deliverySurchargeAmd={addOnFareAmd}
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
            <Text variant="cardTitle" style={{ color: tokens.colors.text }}>
              {t("delivery.cargoTitle")}
            </Text>
            <Badge label={t("delivery.cargoBadge")} tone="primary" />
          </View>
        </View>
      }
      deliveryOptions={(fareAmd, etaMinutes) => (
        <View style={styles.section}>
          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("delivery.vehicleSize")}
          </Text>

          <ScrollView
            horizontal
            contentContainerStyle={styles.vehicleTierRow}
            showsHorizontalScrollIndicator={false}
          >
            {cargoOptions.map((option) => {
              const selected = vehicleClass === option.id;
              return (
                <TapScale
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => chooseVehicleClass(option.id)}
                  style={[
                    styles.vehicleTier,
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
                  <View style={styles.vehicleTierArtwork}>
                    <DeliveryVehicleArtwork
                      type={
                        option.id === "heavy_mover" ? "xl_sprinter" : option.id
                      }
                      photorealistic
                      transparent
                      style={styles.optionArtwork}
                    />
                  </View>
                  <Text
                    variant="label"
                    weight="semibold"
                    numberOfLines={1}
                    style={{ color: tokens.colors.text }}
                  >
                    {t(`delivery.vehicle.${option.id}`)}
                  </Text>
                  <Text
                    variant="captionSmall"
                    numberOfLines={2}
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t(`delivery.capacity.${option.id}`)}
                  </Text>
                  {selected && fareAmd !== undefined ? (
                    <View style={styles.tierFooter}>
                      <Text
                        variant="bodyCompact"
                        weight="bold"
                        tabular
                        style={{ color: tokens.colors.primary }}
                      >
                        {formatAmd(fareAmd)}
                      </Text>
                      {etaMinutes !== undefined ? (
                        <Text
                          variant="captionSmall"
                          tabular
                          style={{ color: tokens.colors.textSubtle }}
                        >
                          {`${etaMinutes} min`}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </TapScale>
              );
            })}
          </ScrollView>

          <Divider />

          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("delivery.extraServices")}
          </Text>

          <View
            style={[
              styles.moversCard,
              {
                backgroundColor: tokens.colors.surface,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text
                variant="label"
                weight="semibold"
                style={{ color: tokens.colors.text }}
              >
                {t("delivery.loaders")}
              </Text>
              <Text
                variant="captionSmall"
                style={{ color: tokens.colors.textMuted, marginTop: 2 }}
              >
                {t("delivery.moverFare")}
              </Text>
            </View>
            <View style={styles.counter}>
              {([0, 1, 2] as const).map((count) => {
                const active = movers === count;
                return (
                  <TapScale
                    key={count}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      selectionHaptic();
                      setMovers(count);
                    }}
                    style={[
                      styles.counterOption,
                      {
                        backgroundColor: active
                          ? tokens.colors.primary
                          : tokens.colors.surfaceMuted,
                        borderColor: active
                          ? tokens.colors.primary
                          : tokens.colors.border,
                      },
                    ]}
                  >
                    <Text
                      variant="label"
                      weight="semibold"
                      tabular
                      style={{
                        color: active ? "#FFFFFF" : tokens.colors.text,
                      }}
                    >
                      {count === 0 ? t("delivery.none") : `+${count}`}
                    </Text>
                  </TapScale>
                );
              })}
            </View>
          </View>

          <View
            style={[
              styles.extraCard,
              {
                backgroundColor: tokens.colors.surface,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <Switch
              label={t("delivery.packing")}
              subtitle={t("delivery.packingFare")}
              value={packingMaterials}
              onValueChange={(v) => {
                selectionHaptic();
                setPackingMaterials(v);
              }}
            />
          </View>

          {addOnFareAmd > 0 ? (
            <View
              style={[
                styles.addOnSummary,
                { backgroundColor: tokens.colors.primarySoft },
              ]}
            >
              <Text
                variant="label"
                weight="semibold"
                style={{ color: tokens.colors.primary }}
              >
                {t("delivery.addOns")}
              </Text>
              <Text
                variant="bodyCompact"
                weight="bold"
                tabular
                style={{ color: tokens.colors.primary }}
              >
                {`+${formatAmd(addOnFareAmd)}`}
              </Text>
            </View>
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
  heroCopy: {
    flex: 1,
    gap: 6,
    alignItems: "flex-start",
  },
  section: {
    gap: 12,
    paddingBottom: 16,
  },
  vehicleTierRow: {
    gap: 10,
    paddingVertical: 4,
  },
  vehicleTier: {
    width: 176,
    padding: 14,
    borderRadius: 16,
    gap: 6,
  },
  vehicleTierArtwork: {
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  optionArtwork: {
    width: 120,
    height: 64,
  },
  tierFooter: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 6,
  },
  moversCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  counter: {
    flexDirection: "row",
    gap: 6,
  },
  counterOption: {
    minWidth: 44,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  extraCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  addOnSummary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
});
