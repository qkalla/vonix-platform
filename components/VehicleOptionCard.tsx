import { AppText as Text } from "@/components/ui";
import { Skeleton } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState, type ReactNode } from "react";
import { Image, StyleSheet, TouchableOpacity, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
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
import { selectionHaptic } from "@/services/haptics";
import { TapScale } from "@/components/ui/VonixMotion";
import { useAppTheme } from "@/services/theme";

const formatAmd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

function SelectedScale({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.value = withSpring(active ? 1.025 : 1, {
      damping: 17,
      stiffness: 220,
    });
  }, [active, scale]);

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return <Animated.View style={scaleStyle}>{children}</Animated.View>;
}

export function VehicleOptionCard({
  option,
  service,
  rideFilter,
  selected,
  disabled,
  onSelect,
  forceDark = false,
  compact = false,
  cachedEstimate = false,
  refreshing = false,
}: {
  option: AvailableVehicleOption;
  service: ServiceType;
  rideFilter?: ServiceFilter;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  forceDark?: boolean;
  compact?: boolean;
  /** True when the fare/ETA came from a cached quote while offline. */
  cachedEstimate?: boolean;
  /** True while a fresh quote is loading (resume refresh) — shimmer the price. */
  refreshing?: boolean;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const isDark = forceDark || darkMode;
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const foreground = tokens.colors.text;
  const muted = tokens.colors.muted;
  const surface = tokens.colors.surface;
  const softSurface = tokens.colors.soft;
  const [photoUnavailable, setPhotoUnavailable] = useState(false);
  const [vehiclePhotoUnavailable, setVehiclePhotoUnavailable] = useState(false);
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

  if (compact) {
    return (
      <SelectedScale active={selected}>
        <TapScale
          disabled={disabled}
          accessibilityLabel={vehicleLabel}
          accessibilityState={{ selected, disabled }}
          onPress={onSelect}
          scaleTo={0.98}
        >
        <View
          style={[
            styles.card,
            styles.compactCard,
            forceDark && {
              backgroundColor: "transparent",
              borderColor: "transparent",
            },
            selected && styles.compactCardSelected,
            selected &&
              forceDark && {
                borderColor: "transparent",
                backgroundColor: "rgba(37,99,235,0.08)",
              },
            disabled && styles.disabled,
          ]}
        >
          <View style={styles.compactTopRow}>
            <View style={styles.compactArtwork}>
              {rideVehicleType ? (
                <RideVehicleArtwork
                  type={rideVehicleType}
                  style={styles.compactVehicleImage}
                />
              ) : (
                <MobilityArtwork type={service} size={40} />
              )}
            </View>
            <View style={styles.compactDetails}>
              <Text
                numberOfLines={1}
                style={[styles.compactName, { color: foreground }]}
              >
                {vehicleLabel}
              </Text>
              <View style={styles.compactMetaRow}>
                <Ionicons name="time-outline" size={11} color={muted} />
                <Text style={[styles.compactEta, { color: muted }]} numberOfLines={1}>
                  {option.etaMinutes} {t("vehicle.minutesAway")}
                </Text>
                {cachedEstimate ? (
                  <Text style={[styles.compactEta, { color: muted }]}>(cached)</Text>
                ) : null}
              </View>
            </View>
            <View style={styles.compactFareWrap}>
              {refreshing ? (
                <Skeleton width={64} height={14} />
              ) : (
                <Text style={[styles.compactFare, { color: foreground }]}>
                  {formatAmd(option.fareAmd)}
                </Text>
              )}
            </View>
          </View>
        </View>
        </TapScale>
      </SelectedScale>
    );
  }

  return (
    <SelectedScale active={selected}>
      <View
        style={[
          styles.card,
          forceDark && {
            backgroundColor: surface,
            borderColor: "transparent",
          },
          selected && styles.cardSelected,
          selected &&
            forceDark && {
              borderColor: "transparent",
            },
        ]}
      >
      {rideVehicleType ? (
        <RideVehicleArtwork
          type={rideVehicleType}
          photorealistic
          imageScale={1.12}
          style={styles.vehiclePhoto}
        />
      ) : option.vehiclePhotoUrl && !vehiclePhotoUnavailable ? (
        <Image
          accessibilityLabel={`${option.vehicle} vehicle photo`}
          onError={() => setVehiclePhotoUnavailable(true)}
          resizeMode="cover"
          source={{ uri: option.vehiclePhotoUrl }}
          style={[
            styles.vehiclePhoto,
            forceDark && { backgroundColor: softSurface },
          ]}
        />
      ) : (
        <View
          style={[
            styles.vehicleVisual,
            forceDark && { backgroundColor: softSurface },
          ]}
        >
          <MobilityArtwork type={service} size={78} style={styles.vehicleIllustration} />
          <Text
            numberOfLines={1}
            style={[
              styles.vehicleVisualLabel,
              isDark && { color: foreground },
            ]}
          >
            {vehicleLabel}
          </Text>
        </View>
      )}
      <View style={styles.header}>
        {!photoUnavailable ? (
          <Image
            accessibilityLabel={`${option.driverName} profile photo`}
            onError={() => setPhotoUnavailable(true)}
            source={{ uri: option.driverPhotoUrl }}
            style={[
              styles.photo,
              forceDark && { backgroundColor: softSurface },
            ]}
          />
        ) : (
          <View
            style={[
              styles.photoFallback,
              forceDark && { backgroundColor: softSurface },
            ]}
          >
            <Ionicons name="person" size={20} color={muted} />
          </View>
        )}
        <View style={styles.driver}>
          <Text
            numberOfLines={1}
            style={[styles.name, isDark && { color: foreground }]}
          >
            {option.driverName}
          </Text>
          <View style={styles.ratingLine}>
            <Ionicons name="star" size={12} color={tokens.colors.blue} />
            <Text style={[styles.rating, isDark && { color: muted }]}>
              {option.smoothRidePercent}% {t("vehicle.smoothRide")}
            </Text>
          </View>
        </View>
        <View
          style={[
            styles.farePill,
            forceDark && { backgroundColor: softSurface },
          ]}
        >
          <Text
            style={[
              styles.fare,
              isDark && { color: foreground },
            ]}
          >
            {formatAmd(option.fareAmd)}
          </Text>
        </View>
      </View>

      <View style={styles.details}>
        <View style={styles.vehicle}>
          <Ionicons name="car-outline" size={16} color={foreground} />
          <Text
            numberOfLines={1}
            style={[styles.vehicleName, isDark && { color: foreground }]}
          >
            {vehicleLabel}
          </Text>
        </View>
        <View style={styles.eta}>
          <Ionicons name="time-outline" size={15} color={muted} />
          <Text style={[styles.etaText, isDark && { color: muted }]}>
            {option.etaMinutes} {t("vehicle.minutesAway")}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected, disabled }}
        disabled={disabled}
        onPress={() => {
          selectionHaptic();
          onSelect();
        }}
        style={[
          styles.bookButton,
          isDark && { backgroundColor: tokens.colors.blue },
          selected && styles.selectedButton,
          disabled && styles.disabled,
        ]}
      >
        <Text style={[styles.bookText, isDark && { color: tokens.colors.onPrimary }]}>
          {selected ? t("vehicle.selected") : t("vehicle.select")}
        </Text>
      </TouchableOpacity>
      </View>
    </SelectedScale>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    width: 236,
    padding: 12,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  compactCard: {
    position: "relative",
    width: 232,
    minHeight: 72,
    paddingHorizontal: 10,
    paddingVertical: 8,
    justifyContent: "center",
    // Flat Uber-style card: border + surface only, no shadow.
    shadowOpacity: 0,
    elevation: 0,
  },
  compactCardSelected: {
    borderColor: tokens.colors.blue,
    borderWidth: 1.5,
    backgroundColor: tokens.colors.blueSoft,
  },
  compactSelectedGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
  },
  cardSelected: {
    borderColor: tokens.colors.blue,
    borderWidth: 1.5,
    shadowColor: tokens.colors.blue,
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 5,
  },
  selectedGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
  },
  compactTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  compactArtwork: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    // Bare icon/artwork on a neutral surface — never a tinted tile.
    backgroundColor: "transparent",
  },
  compactVehicleImage: { width: 40, height: 38 },
  compactDetails: { flex: 1, minWidth: 0, gap: 1 },
  compactMetaRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  compactName: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  compactFareWrap: { alignItems: "flex-end", gap: 2 },
  compactDriver: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  compactEtaBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: tokens.spacing.xs,
    paddingVertical: 3,
    borderRadius: tokens.radii.small,
    backgroundColor: tokens.colors.blueSoft,
  },
  compactEta: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "500" },
  compactFare: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    maxWidth: 72,
  },
  compactFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  compactRating: { flexDirection: "row", alignItems: "center", gap: 4 },
  compactRatingText: { color: tokens.colors.muted, fontSize: 9 },
  compactSelect: {
    color: tokens.colors.blue,
    fontSize: 10,
    fontWeight: "700",
  },
  compactSelectActive: { color: tokens.colors.text },
  vehiclePhoto: {
    width: "100%",
    height: 124,
    marginBottom: tokens.spacing.sm,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.soft,
  },
  compactVehiclePhoto: { height: 104, marginBottom: 8 },
  vehicleVisual: {
    height: 78,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderRadius: 14,
    backgroundColor: tokens.colors.soft,
  },
  compactVehicleVisual: { height: 66, marginBottom: 8 },
  vehicleVisualLabel: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  vehicleIllustration: { width: 78, height: 72 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  photo: { width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.colors.soft },
  photoFallback: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: tokens.colors.soft,
  },
  driver: { flex: 1 },
  name: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  ratingLine: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  rating: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "500" },
  farePill: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.soft,
  },
  fare: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  details: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 13,
    marginBottom: 12,
  },
  vehicle: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  vehicleName: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "500" },
  eta: { flexDirection: "row", alignItems: "center", gap: 5 },
  etaText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  bookButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  selectedButton: { backgroundColor: tokens.colors.blue },
  disabled: { opacity: 0.55 },
  bookText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
});
