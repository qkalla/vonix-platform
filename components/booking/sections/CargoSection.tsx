import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { Section } from "@/components/ui/kit";
import { Divider, AppText } from "@/components/ui/primitives";
import { Stepper, Switch as UiSwitch } from "@/components/ui/inputs";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { CARGO_SIZE_ORDER, CARGO_VEHICLE_SPECS, type CargoSpecLocale } from "@/services/deliveryPricing";
import type { CargoVehicleClass } from "@/type";

type CargoSectionProps = {
  vehicleClass: CargoVehicleClass | null;
  onVehicleClassChange: (vehicleClass: CargoVehicleClass) => void;
  movers: number;
  onMoversChange: (movers: number) => void;
  packingMaterials: boolean;
  onPackingMaterialsChange: (value: boolean) => void;
  floor: string;
  onFloorChange: (text: string) => void;
  entrance: string;
  onEntranceChange: (text: string) => void;
  freightElevator: boolean;
  onFreightElevatorChange: (value: boolean) => void;
  labels: {
    vehicleSize: string;
    extraServices: string;
    loaders: string;
    none: string;
    packing: string;
    accessDetails: string;
    floor: string;
    entrance: string;
    freightElevator: string;
  };
};

const LOCALE: CargoSpecLocale = "en";

export function CargoSection({
  vehicleClass,
  onVehicleClassChange,
  movers,
  onMoversChange,
  packingMaterials,
  onPackingMaterialsChange,
  floor,
  onFloorChange,
  entrance,
  onEntranceChange,
  freightElevator,
  onFreightElevatorChange,
  labels,
}: CargoSectionProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const styles = useMemoStyles(tokens);

  const selectedSpec = vehicleClass ? CARGO_VEHICLE_SPECS[vehicleClass][LOCALE as CargoSpecLocale] : null;

  const vehicleNameKey = (cls: CargoVehicleClass) => `delivery.vehicle.${cls}` as const;

  const handleVehicleClassSelect = useCallback(
    (next: CargoVehicleClass) => {
      onVehicleClassChange(next);
    },
    [onVehicleClassChange],
  );

  const handlePackingToggle = useCallback(() => {
    onPackingMaterialsChange(!packingMaterials);
  }, [packingMaterials, onPackingMaterialsChange]);

  const handleFreightElevatorToggle = useCallback(() => {
    onFreightElevatorChange(!freightElevator);
  }, [freightElevator, onFreightElevatorChange]);

  return (
    <View style={styles.container}>
      <Section title={labels.vehicleSize}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.vehicleRow}
        >
          {CARGO_SIZE_ORDER.map((cls) => {
            const selected = vehicleClass === cls;
            const spec = CARGO_VEHICLE_SPECS[cls as CargoVehicleClass][LOCALE as CargoSpecLocale];
            return (
              <TouchableOpacity
                key={cls}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={t(vehicleNameKey(cls))}
                onPress={() => handleVehicleClassSelect(cls)}
                style={[styles.vehicleChip, selected && styles.vehicleChipSelected]}
                hitSlop={8}
              >
                <AppText variant="label" weight="semibold" style={styles.vehicleName}>
                  {t(vehicleNameKey(cls))}
                </AppText>
                <AppText variant="captionSmall" tone="muted" style={styles.vehiclePayload}>
                  {spec.payload}
                </AppText>
                <AppText variant="caption" tone="muted" style={styles.vehicleDimensions}>
                  {spec.dimensions}
                </AppText>
                {selected ? (
                  <Ionicons name="checkmark" size={20} color={tokens.colors.onPrimary} />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </Section>

      <Divider style={styles.divider} />

      <Section title={t("delivery.extraServices")}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("delivery.loaders")}
          onPress={() => undefined}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact">{t("delivery.loaders")}</AppText>
          <Stepper
            value={movers}
            onChange={onMoversChange}
            minimum={0}
            maximum={2}
            decreaseLabel="Decrease loaders"
            increaseLabel="Increase loaders"
          />
        </TouchableOpacity>
        <AppText variant="caption" tone="muted" style={styles.moverFare}>
          {t("delivery.moverFare")}
        </AppText>
      </Section>

      <Divider style={styles.divider} />

      <Section title={labels.extraServices}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("delivery.packing")}
          onPress={handlePackingToggle}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact">{t("delivery.packing")}</AppText>
          <UiSwitch
            label=""
            value={packingMaterials}
            onValueChange={handlePackingToggle}
            trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
            thumbColor={packingMaterials ? tokens.colors.onMonochrome : tokens.colors.surface}
          />
        </TouchableOpacity>
        <AppText variant="caption" tone="muted" style={styles.packingFare}>
          {t("delivery.packingFare")}
        </AppText>
      </Section>

      <Divider style={styles.divider} />

      <Section title={labels.accessDetails}>
        <TextInput
          style={styles.input}
          value={floor}
          onChangeText={onFloorChange}
          placeholder={t("food.floor")}
          keyboardType="numeric"
        />
        <AppText variant="caption" tone="muted" style={styles.inputHint}>
          {t("booking.entrancePlaceholder")}
        </AppText>
        <TextInput
          style={styles.input}
          value={entrance}
          onChangeText={onEntranceChange}
          placeholder={t("booking.entrancePlaceholder")}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={labels.freightElevator}
          onPress={handleFreightElevatorToggle}
          style={styles.optionsRow}
          hitSlop={8}
        >
          <AppText variant="bodyCompact">{labels.freightElevator}</AppText>
          <UiSwitch
            label=""
            value={freightElevator}
            onValueChange={handleFreightElevatorToggle}
            trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
            thumbColor={freightElevator ? tokens.colors.onMonochrome : tokens.colors.surface}
          />
        </TouchableOpacity>
      </Section>
    </View>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    container: {
      flex: 1,
    },
    divider: {
      opacity: 0.5,
    },
    vehicleRow: {
      flexDirection: "row",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
    },
    vehicleChip: {
      width: 150,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
      gap: tokens.spacing.xs,
    },
    vehicleChipSelected: {
      borderColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primarySoft,
    },
    vehicleName: {
      color: tokens.colors.text,
    },
    vehiclePayload: {
      color: tokens.colors.textMuted,
      fontSize: 12,
    },
    vehicleDimensions: {
      color: tokens.colors.textSubtle,
      fontSize: 11,
    },
    optionsRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: tokens.spacing.sm,
    },
    moverFare: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
    packingFare: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
    input: {
      height: tokens.sizes.inputHeight,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.input,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
      color: tokens.colors.text,
      marginHorizontal: tokens.spacing.md,
      marginBottom: tokens.spacing.xs,
    },
    inputHint: {
      paddingHorizontal: tokens.spacing.md,
      paddingBottom: tokens.spacing.xs,
      color: tokens.colors.textSubtle,
    },
  });
}
