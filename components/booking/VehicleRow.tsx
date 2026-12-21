import { Ionicons } from "@expo/vector-icons";
import React, { useCallback } from "react";
import { Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { type DesignTokens } from "@/constants/tokens";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";
import { RideVehicleArtwork, type RideVehicleType } from "@/components/RideVehicleArtwork";
import type { AvailableVehicleOption } from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { formatCurrencyAMD } from "@/components/ui/format";
import { selectionHaptic } from "@/services/haptics";
import { TapScale } from "@/components/ui/VonixMotion";

type VehicleRowProps = {
  option: AvailableVehicleOption;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

const VEHICLE_ART_SIZE = 84;
const VEHICLE_ART_HEIGHT = 52;
const ROW_HEIGHT = 72;

function vehicleTypeFromName(vehicle: string): RideVehicleType | null {
  const key = vehicle.toLowerCase().replace(/\s+/u, "_");
  const map: Record<string, RideVehicleType> = {
    start: "start",
    vonix_start: "start",
    comfort: "comfort",
    vonix_comfort: "comfort",
    comfort_plus: "comfort_plus",
    vonix_comfort_plus: "comfort_plus",
    multi_place: "multi_place",
    vonix_multi_place: "multi_place",
    business: "business",
    vonix_business: "business",
    electro: "electro",
    vonix_electro: "electro",
  };
  return map[key] ?? null;
}

export function VehicleRow({
  option,
  selected,
  disabled = false,
  onSelect,
}: VehicleRowProps) {
  const tokens = useTokens();
  const { t } = useLanguage();
  const styles = useMemoStyles(tokens);
  const vehicleType = vehicleTypeFromName(option.vehicle);

  const handlePress = useCallback(() => {
    if (disabled) return;
    selectionHaptic();
    onSelect();
  }, [disabled, onSelect]);

  const artwork = (
    <View style={styles.artContainer}>
      {vehicleType ? (
        <RideVehicleArtwork
          type={vehicleType}
          style={styles.vehicleArt}
          transparent
        />
      ) : option.vehiclePhotoUrl ? (
        <View style={styles.vehicleArt}>
          <Ionicons name="car-outline" size={24} color={tokens.colors.muted} />
        </View>
      ) : (
        <View style={styles.vehicleArt} />
      )}
    </View>
  );

  const priceText = formatCurrencyAMD(option.fareAmd);
  const etaText = `${option.etaMinutes} ${t("vehicle.minutesAway")}`;
  const smoothRideText = option.smoothRidePercent > 0
    ? `${option.smoothRidePercent}% ${t("vehicle.smoothRide")}`
    : null;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${option.vehicle}, ${priceText}`}
      disabled={disabled}
      onPress={handlePress}
      style={[styles.row, selected && styles.selected, disabled && styles.disabled]}
      hitSlop={8}
    >
      {artwork}
      <View style={styles.copy}>
        <AppText variant="vehicleName" style={styles.vehicleName}>
          {option.vehicle}
        </AppText>
        {smoothRideText ? (
          <AppText variant="captionSmall" tone="muted" style={styles.subline}>
            {smoothRideText}
          </AppText>
        ) : null}
        <AppText variant="caption" tone="muted" style={styles.subline}>
          {etaText}
        </AppText>
      </View>
      <AppText variant="vehiclePrice" tabular style={styles.price}>
        {priceText}
      </AppText>
      {selected ? (
        <Ionicons name="checkmark" size={20} color={tokens.colors.onPrimary} />
      ) : null}
    </TouchableOpacity>
  );
}

function useMemoStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      height: ROW_HEIGHT,
      paddingHorizontal: tokens.spacing.md,
      gap: tokens.spacing.md,
      backgroundColor: tokens.colors.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.divider,
    },
    selected: {
      borderLeftWidth: 3,
      borderLeftColor: tokens.colors.primary,
      backgroundColor: tokens.colors.primarySoft,
    },
    disabled: {
      opacity: 0.5,
    },
    artContainer: {
      width: VEHICLE_ART_SIZE,
      height: VEHICLE_ART_HEIGHT,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.colors.surfaceMuted,
      borderRadius: tokens.radii.card,
      flexShrink: 0,
    },
    vehicleArt: {
      width: VEHICLE_ART_HEIGHT,
      height: VEHICLE_ART_HEIGHT,
    },
    copy: {
      flex: 1,
      minWidth: 0,
      gap: tokens.spacing.xxs,
    },
    vehicleName: {
      color: tokens.colors.text,
      flex: 1,
      fontSize: 16,
      fontWeight: "600",
    },
    subline: {
      color: tokens.colors.textMuted,
      fontSize: 13,
    },
    price: {
      color: tokens.colors.text,
      fontWeight: "700",
      fontSize: 16,
      flexShrink: 0,
    },
  });
}
