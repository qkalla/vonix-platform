import { AppText as Text, Badge, Divider, ShimmerBar, Switch } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import { useAppTheme } from "@/services/theme";
import type { DeliveryBookingDetails } from "@/services/vonixApi";
import {
  buildCargoDeliveryDetails,
  cargoAddOnFareAmd,
  CARGO_LOADER_SURCHARGE_AMD,
  CARGO_SIZE_ORDER,
  CARGO_VEHICLE_SPECS,
  type CargoSpecLocale,
} from "@/services/deliveryPricing";
import { selectCargoVehicleClass, setCargoVehicleClass } from "@/store/vonixSlices";
import type { AppDispatch } from "@/store/store";
import type { CargoVehicleClass } from "@/type";
import React, { useMemo, useState } from "react";
import { Modal, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";

type VehicleClass = CargoVehicleClass;

const cargoOptions: { id: VehicleClass }[] = CARGO_SIZE_ORDER.map((id) => ({
  id,
}));

export default function CargoScreen() {
  const { t, language } = useLanguage();
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const uiDark = darkMode;
  const dispatch = useDispatch<AppDispatch>();
  const selectedVehicleClass = useSelector(selectCargoVehicleClass);
  const [vehicleClass, setVehicleClass] =
    useState<VehicleClass>(selectedVehicleClass);
  const [movers, setMovers] = useState<0 | 1 | 2>(0);
  const [packingMaterials, setPackingMaterials] = useState(false);
  const [specClass, setSpecClass] = useState<VehicleClass | null>(null);

  const addOnFareAmd = cargoAddOnFareAmd(movers, packingMaterials);

  const deliveryDetails = useMemo<DeliveryBookingDetails>(
    () =>
      buildCargoDeliveryDetails({
        vehicleClass,
        movers,
        packingMaterials,
      }),
    [movers, packingMaterials, vehicleClass],
  );

  const chooseVehicleClass = (nextClass: VehicleClass) => {
    selectionHaptic();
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
            <Text variant="cardTitle" style={{ color: tokens.colors.text }}>
              {t("delivery.cargoTitle")}
            </Text>
            <Badge label={t("delivery.cargoBadge")} tone="neutral" />
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {`${CARGO_VEHICLE_SPECS[vehicleClass][language as CargoSpecLocale].dimensions} · ${CARGO_VEHICLE_SPECS[vehicleClass][language as CargoSpecLocale].payload}`}
            </Text>
          </View>
        </View>
      }
      deliveryOptions={(fareAmd, etaMinutes, cargoFares) => (
        <View style={[styles.section, { paddingBottom: 130 }]}>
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
              const classFare = cargoFares?.[option.id];
              const optionFareAmd = classFare?.fareAmd ??
                (selected ? fareAmd : undefined);
              const optionEtaMinutes = classFare?.etaMinutes ??
                (selected ? etaMinutes : undefined);
              return (
                <TapScale
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    selectionHaptic();
                    setSpecClass(option.id);
                  }}
                  style={[
                    styles.vehicleTier,
                    {
                      backgroundColor: tokens.colors.surface,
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
                  <View style={styles.vehicleTierCopy}>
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
                  </View>
                  <View style={styles.vehicleTierFooter}>
                    {optionFareAmd !== undefined ? (
                      <View style={styles.tierPrice}>
                        <Text
                          variant="bodyCompact"
                          weight="bold"
                          tabular
                          style={{ color: tokens.colors.text }}
                        >
                          {formatAmd(optionFareAmd)}
                        </Text>
                        {optionEtaMinutes !== undefined ? (
                          <Text
                            variant="captionSmall"
                            tabular
                            style={{ color: tokens.colors.textMuted }}
                          >
                            {`${optionEtaMinutes} min`}
                          </Text>
                        ) : null}
                      </View>
                    ) : selected ? (
                      <ShimmerBar width={64} height={14} />
                    ) : null}
                    {selected && (
                      <View style={[styles.tierCheck, { backgroundColor: tokens.colors.primary }]} />
                    )}
                  </View>
                </TapScale>
              );
            })}
          </ScrollView>

          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("delivery.weightCheck")}
          </Text>
          <View style={styles.counter}>
            {CARGO_SIZE_ORDER.map((optionId) => {
              const active = vehicleClass === optionId;
              const weightLabel =
                optionId === "small_van"
                  ? "≤ 700 kg"
                  : optionId === "medium_truck"
                    ? "≤ 1.5 t"
                    : "≤ 3.5 t";
              return (
                <TapScale
                  key={optionId}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => chooseVehicleClass(optionId)}
                  style={[
                    styles.counterOption,
                    active && styles.counterOptionActive,
                    {
                      backgroundColor: active
                        ? (uiDark ? '#FFFFFF' : '#111827')
                        : tokens.colors.surfaceMuted,
                      borderColor: active
                        ? (uiDark ? '#111827' : tokens.colors.border)
                        : tokens.colors.border,
                    },
                  ]}
                >
                  <Text
                    variant="label"
                    weight="semibold"
                    tabular
                    style={{
                      color: active
                        ? (uiDark ? '#111827' : '#FFFFFF')
                        : tokens.colors.text,
                    }}
                  >
                    {weightLabel}
                  </Text>
                </TapScale>
              );
            })}
          </View>

          <Divider />

          <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
            {t("delivery.extraServices")}
          </Text>

          <View style={styles.moversRow}>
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
                tabular
                style={{ color: tokens.colors.textMuted, marginTop: 2 }}
              >
                {movers === 0
                  ? t("delivery.noLoadersHelp")
                  : `+${formatAmd(CARGO_LOADER_SURCHARGE_AMD[movers])}`}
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
                      active && styles.counterOptionActive,
                      {
                        backgroundColor: active
                          ? (uiDark ? '#FFFFFF' : '#111827')
                          : tokens.colors.surfaceMuted,
                        borderColor: active
                          ? (uiDark ? '#111827' : tokens.colors.border)
                          : tokens.colors.border,
                      },
                    ]}
                  >
                    <Text
                      variant="label"
                      weight="semibold"
                      tabular
                      style={{
                        color: active
                          ? (uiDark ? '#111827' : '#FFFFFF')
                          : tokens.colors.text,
                      }}
                    >
                      {count === 0 ? t("delivery.none") : `+${count}`}
                    </Text>
                  </TapScale>
                );
              })}
            </View>
          </View>

          <Divider />
          <Switch
            label={t("delivery.packing")}
            subtitle={t("delivery.packingFare")}
            value={packingMaterials}
            onValueChange={(v) => {
              selectionHaptic();
              setPackingMaterials(v);
            }}
          />

          {(() => {
            const selectedFareAmd =
              cargoFares?.[vehicleClass]?.fareAmd ?? fareAmd;
            if (selectedFareAmd === undefined) return null;
            return (
              <View style={styles.fareBreakdown}>
                <Text variant="sectionTitle" style={{ color: tokens.colors.text }}>
                  {t("booking.fareBreakdown")}
                </Text>
                <View style={[
                  styles.fareRow,
                  { borderTopColor: tokens.colors.border },
                ]}>
                  <Text
                    variant="label"
                    weight="semibold"
                    style={{ color: tokens.colors.textMuted }}
                  >
                    {t("delivery.vehicleFare")}
                  </Text>
                  <Text
                    variant="bodyCompact"
                    weight="semibold"
                    tabular
                    style={{ color: tokens.colors.text }}
                  >
                    {formatAmd(selectedFareAmd)}
                  </Text>
                </View>
                {addOnFareAmd > 0 ? (
                  <View style={[
                  styles.fareRow,
                  { borderTopColor: tokens.colors.border },
                ]}>
                    <Text
                      variant="label"
                      weight="semibold"
                      style={{ color: tokens.colors.textMuted }}
                    >
                      {t("delivery.addOns")}
                    </Text>
                    <Text
                      variant="bodyCompact"
                      weight="semibold"
                      tabular
                      style={{ color: tokens.colors.text }}
                    >
                      {`+${formatAmd(addOnFareAmd)}`}
                    </Text>
                  </View>
                ) : null}
                <View style={[styles.fareRow, styles.fareTotalRow]}>
                  <Text
                    variant="label"
                    weight="bold"
                    style={{ color: tokens.colors.ink }}
                  >
                    {t("delivery.fareTotal")}
                  </Text>
                  <Text
                    variant="bodyCompact"
                    weight="bold"
                    tabular
                    style={{ color: tokens.colors.ink }}
                  >
                    {formatAmd(selectedFareAmd + addOnFareAmd)}
                  </Text>
                </View>
              </View>
            );
          })()}
        </View>
      )}
    />
    <CargoSpecSheet
      language={language as CargoSpecLocale}
      onClose={() => setSpecClass(null)}
      onSelect={(next) => chooseVehicleClass(next)}
      selected={vehicleClass}
      vehicleClass={specClass}
    />
    </>
  );
}

function CargoSpecSheet({
  vehicleClass,
  selected,
  language,
  onSelect,
  onClose,
}: {
  vehicleClass: VehicleClass | null;
  selected: VehicleClass;
  language: CargoSpecLocale;
  onSelect: (vehicleClass: VehicleClass) => void;
  onClose: () => void;
}) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const spec = vehicleClass ? CARGO_VEHICLE_SPECS[vehicleClass][language] : null;
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      transparent
      visible={vehicleClass !== null}
    >
      <View style={styles.specBackdrop}>
        <View
          style={[
            styles.specSheet,
            { backgroundColor: tokens.colors.background },
          ]}
        >
          <View
            style={[
              styles.specHandle,
              { backgroundColor: tokens.colors.border },
            ]}
          />
          {vehicleClass && spec ? (
            <>
              <View style={styles.specArtwork}>
                <DeliveryVehicleArtwork
                  type={
                    vehicleClass === "heavy_mover"
                      ? "xl_sprinter"
                      : vehicleClass
                  }
                  photorealistic
                  transparent
                  style={styles.specVehicle}
                />
              </View>
              <Text
                variant="sectionTitle"
                style={{ color: tokens.colors.text, textAlign: "center" }}
              >
                {t(`delivery.vehicle.${vehicleClass}`)}
              </Text>
              <View style={styles.specRows}>
                <View style={styles.specRow}>
                  <Text
                    style={[
                      styles.specLabel,
                      { color: tokens.colors.textMuted },
                    ]}
                  >
                    {t("delivery.specModels")}
                  </Text>
                  <Text style={[styles.specValue, { color: tokens.colors.text }]}>
                    {spec.models}
                  </Text>
                </View>
                <View style={styles.specRow}>
                  <Text
                    style={[
                      styles.specLabel,
                      { color: tokens.colors.textMuted },
                    ]}
                  >
                    {t("delivery.specPayload")}
                  </Text>
                  <Text style={[styles.specValue, { color: tokens.colors.text }]}>
                    {spec.payload}
                  </Text>
                </View>
                <View style={styles.specRow}>
                  <Text
                    style={[
                      styles.specLabel,
                      { color: tokens.colors.textMuted },
                    ]}
                  >
                    {t("delivery.specSize")}
                  </Text>
                  <Text style={[styles.specValue, { color: tokens.colors.text }]}>
                    {spec.dimensions}
                  </Text>
                </View>
              </View>
              <TapScale
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  onSelect(vehicleClass);
                  onClose();
                }}
                style={[
                  styles.specSelect,
                  {
                    backgroundColor: tokens.colors.primary,
                    borderRadius: tokens.radii.button,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.specSelectText,
                    { color: tokens.colors.onPrimary },
                  ]}
                >
                  {vehicleClass === selected
                    ? t("delivery.specSelected")
                    : t("delivery.specSelect")}
                </Text>
              </TapScale>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={onClose}
                style={styles.specClose}
              >
                <Text style={{ color: tokens.colors.textMuted }}>
                  {t("common.close")}
                </Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingBottom: 8,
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
    gap: 8,
  },
  vehicleTierArtwork: {
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  optionArtwork: {
    width: 120,
    height: 64,
  },
  vehicleTierCopy: {
    flex: 1,
    gap: 4,
  },
  vehicleTierFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  tierPrice: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  tierCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  moversRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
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
  counterOptionActive: {
    transform: [{ scale: 1.02 }],
  },
  specBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  specSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 32,
    gap: 12,
  },
  specHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 4,
  },
  specArtwork: {
    height: 110,
    alignItems: "center",
    justifyContent: "center",
  },
  specVehicle: { width: 200, height: 110 },
  specRows: { gap: 10 },
  specRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  specLabel: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
  },
  specValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: "500",
    textAlign: "right",
  },
  specSelect: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  specSelectText: { fontSize: 16, fontWeight: "700" },
  specClose: { alignItems: "center", paddingVertical: 8 },
  fareBreakdown: {
    gap: 2,
  },
  fareRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  fareTotalRow: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingBottom: 10,
  },
});
