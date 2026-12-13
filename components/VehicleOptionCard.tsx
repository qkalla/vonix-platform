import { AppText as Text } from "@/components/ui";
import { Skeleton } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { AvailableVehicleOption } from "@/services/vonixApi";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { ServiceType } from "@/type";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import {
  RideVehicleArtwork,
  type RideVehicleType,
} from "@/components/RideVehicleArtwork";
import type { ServiceFilter } from "@/components/ServicePicker";
import { useLanguage } from "@/services/language";
import { TapScale } from "@/components/ui/VonixMotion";
import { useAppTheme } from "@/services/theme";

const formatAmd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

export function VehicleOptionCard({
  option,
  service,
  rideFilter,
  selected,
  disabled,
  onSelect,
  forceDark = false,
  compact = false,
  refreshing = false,
}: {
  option: AvailableVehicleOption;
  service: ServiceType;
  rideFilter?: ServiceFilter;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  forceDark?: boolean;
  /** Retained for backward compatibility; the card is always a uniform row. */
  compact?: boolean;
  refreshing?: boolean;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const isDark = forceDark || darkMode;
  const tokens = useTokens();
  const styles = createStyles(tokens, isDark);
  const foreground = tokens.colors.text;
  const muted = tokens.colors.muted;
  const surface = tokens.colors.surface;
  const artSurface = tokens.colors.surfaceMuted;

  const rideVehicleType: RideVehicleType | undefined =
    rideFilter === "select"
      ? "electro"
      : rideFilter === "start" ||
          rideFilter === "comfort" ||
          rideFilter === "comfort_plus" ||
          rideFilter === "multi_place" ||
          rideFilter === "business"
        ? rideFilter
        : undefined;
  const vehicleLabel = rideVehicleType
    ? t(`service.model.${rideVehicleType}`)
    : option.vehicle;

  return (
    <TapScale
      disabled={disabled}
      accessibilityLabel={vehicleLabel}
      accessibilityState={{ selected, disabled }}
      accessibilityRole="button"
      onPress={() => {
        onSelect();
      }}
      style={styles.wrapper}
    >
      <View
        style={[
          styles.row,
          selected && styles.rowSelected,
          disabled && styles.disabled,
        ]}
      >
        <View style={[styles.artContainer, { backgroundColor: artSurface }]}>
          {rideVehicleType ? (
            <RideVehicleArtwork
              type={rideVehicleType}
              style={styles.art}
              transparent
            />
          ) : (
            <MobilityArtwork type={service} size={48} />
          )}
        </View>
        <View style={styles.body}>
          <Text
            numberOfLines={1}
            style={[styles.vehicleName, { color: foreground }]}
          >
            {vehicleLabel}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.vehicleSubtitle, { color: muted }]}
          >
            {option.etaMinutes} {t("vehicle.minutesAway")}
          </Text>
        </View>
        <View style={styles.priceWrap}>
          {refreshing ? (
            <Skeleton width={72} height={20} />
          ) : (
            <Text
              numberOfLines={1}
              style={[styles.vehiclePrice, { color: foreground }]}
            >
              {formatAmd(option.fareAmd)}
            </Text>
          )}
        </View>
      </View>
    </TapScale>
  );
}

const createStyles = (
  tokens: DesignTokens,
  isDark: boolean,
) => StyleSheet.create({
  wrapper: {
    width: "100%",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    height: tokens.sizes.vehicleRowHeight,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.vehicleRow,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: isDark ? tokens.colors.background : tokens.colors.white,
    overflow: "hidden",
  },
  rowSelected: {
    borderWidth: 1.5,
    borderColor: tokens.colors.blue,
  },
  artContainer: {
    width: tokens.sizes.vehicleArtWidth,
    height: tokens.sizes.vehicleArtHeight,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.photo,
    backgroundColor: "transparent",
  },
  art: {
    width: 52,
    height: 52,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  vehicleName: {
    ...tokens.typography.vehicleName,
    color: tokens.colors.text,
  },
  vehicleSubtitle: {
    ...tokens.typography.vehicleSubtitle,
    color: tokens.colors.muted,
  },
  priceWrap: {
    alignItems: "flex-end",
    minWidth: 0,
  },
  vehiclePrice: {
    ...tokens.typography.vehiclePrice,
    color: tokens.colors.text,
  },
  disabled: {
    opacity: 0.6,
    borderColor: tokens.colors.disabled,
  },
});
