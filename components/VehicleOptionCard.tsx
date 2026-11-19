import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState, type ReactNode } from "react";
import {
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import type { AvailableVehicleOption } from "@/services/vonixApi";
import { Theme } from "@/constants/Theme";
import type { ServiceType } from "@/type";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import {
  RideVehicleArtwork,
  type RideVehicleType,
} from "@/components/RideVehicleArtwork";
import type { ServiceFilter } from "@/components/ServicePicker";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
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
}: {
  option: AvailableVehicleOption;
  service: ServiceType;
  rideFilter?: ServiceFilter;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  forceDark?: boolean;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const foreground = forceDark ? Theme.search.text : Theme.colors.text;
  const muted = forceDark ? Theme.search.muted : Theme.colors.muted;
  const surface = forceDark ? Theme.search.surface : Theme.colors.white;
  const softSurface = forceDark ? Theme.search.border : Theme.colors.soft;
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
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ selected, disabled }}
          disabled={disabled}
          onPress={() => {
            selectionHaptic();
            onSelect();
          }}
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
          {selected ? (
            <LinearGradient
              colors={
                darkMode || forceDark
                  ? ["rgba(37,99,235,0.28)", "rgba(30,64,175,0.10)"]
                  : ["rgba(37,99,235,0.12)", "rgba(96,165,250,0.03)"]
              }
              pointerEvents="none"
              style={styles.compactSelectedGradient}
            />
          ) : null}
          <View style={styles.compactTopRow}>
          <View
            style={[
              styles.compactArtwork,
              forceDark && { backgroundColor: "transparent" },
            ]}
          >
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
              style={[styles.compactName, forceDark && { color: foreground }]}
            >
              {vehicleLabel}
            </Text>
            <Text style={[styles.compactEta, forceDark && { color: muted }]}>
              {option.etaMinutes} {t("vehicle.minutesAway")}
            </Text>
          </View>
          <Text style={[styles.compactFare, forceDark && { color: foreground }]}>
            {formatAmd(option.fareAmd)}
          </Text>
          {selected ? (
            <Ionicons
              name="checkmark-circle"
              size={15}
              color={forceDark ? Theme.search.accent : Theme.colors.blue}
            />
          ) : null}
          </View>
        </TouchableOpacity>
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
      {selected ? (
        <LinearGradient
          colors={
            darkMode || forceDark
              ? ["rgba(37,99,235,0.28)", "rgba(30,64,175,0.10)"]
              : ["rgba(37,99,235,0.12)", "rgba(96,165,250,0.03)"]
          }
          pointerEvents="none"
          style={styles.selectedGradient}
        />
      ) : null}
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
              forceDark && { color: foreground },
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
            style={[styles.name, forceDark && { color: foreground }]}
          >
            {option.driverName}
          </Text>
          <View style={styles.ratingLine}>
            <Ionicons name="star" size={12} color={Theme.colors.amber} />
            <Text style={[styles.rating, forceDark && { color: muted }]}>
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
              forceDark && { color: foreground },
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
            style={[styles.vehicleName, forceDark && { color: foreground }]}
          >
            {vehicleLabel}
          </Text>
        </View>
        <View style={styles.eta}>
          <Ionicons name="time-outline" size={15} color={muted} />
          <Text style={[styles.etaText, forceDark && { color: muted }]}>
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
          forceDark && { backgroundColor: Theme.search.accent },
          selected && styles.selectedButton,
          disabled && styles.disabled,
        ]}
      >
        <Text style={[styles.bookText, forceDark && { color: "#FFFFFF" }]}>
          {selected ? t("vehicle.selected") : t("vehicle.select")}
        </Text>
      </TouchableOpacity>
      </View>
    </SelectedScale>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 236,
    padding: 12,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  compactCard: {
    position: "relative",
    overflow: "hidden",
    width: 164,
    minHeight: 48,
    height: 48,
    paddingHorizontal: 6,
    paddingVertical: 4,
    justifyContent: "center",
    gap: 0,
  },
  compactCardSelected: {
    borderColor: Theme.colors.blue,
    borderWidth: 1.5,
    backgroundColor: Theme.colors.blueSoft,
  },
  compactSelectedGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
  },
  cardSelected: {
    borderColor: Theme.colors.blue,
    borderWidth: 1.5,
    shadowColor: Theme.colors.blue,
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
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: Theme.colors.soft,
  },
  compactVehicleImage: { width: 32, height: 30 },
  compactDetails: { flex: 1, minWidth: 0, gap: 1 },
  compactName: { color: Theme.colors.text, fontSize: 9, fontWeight: "800" },
  compactDriver: { color: Theme.colors.muted, fontSize: 9 },
  compactEtaBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: Theme.colors.blueSoft,
  },
  compactEta: { color: Theme.colors.blue, fontSize: 7, fontWeight: "700" },
  compactFare: {
    color: Theme.colors.text,
    fontSize: 9,
    fontWeight: "900",
    maxWidth: 52,
  },
  compactFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  compactRating: { flexDirection: "row", alignItems: "center", gap: 4 },
  compactRatingText: { color: Theme.colors.muted, fontSize: 9 },
  compactSelect: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "900",
  },
  compactSelectActive: { color: Theme.colors.text },
  vehiclePhoto: {
    width: "100%",
    height: 116,
    marginBottom: 10,
    borderRadius: 14,
    backgroundColor: Theme.colors.soft,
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
    backgroundColor: Theme.colors.soft,
  },
  compactVehicleVisual: { height: 66, marginBottom: 8 },
  vehicleVisualLabel: {
    flex: 1,
    color: Theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  vehicleIllustration: { width: 78, height: 72 },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  photo: { width: 44, height: 44, borderRadius: 22, backgroundColor: Theme.colors.soft },
  photoFallback: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: Theme.colors.soft,
  },
  driver: { flex: 1 },
  name: { color: Theme.colors.text, fontSize: 13, fontWeight: "800" },
  ratingLine: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 4 },
  rating: { color: Theme.colors.muted, fontSize: 10, fontWeight: "600" },
  farePill: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: Theme.colors.soft,
  },
  fare: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  details: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 13,
    marginBottom: 12,
  },
  vehicle: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6 },
  vehicleName: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  eta: { flexDirection: "row", alignItems: "center", gap: 5 },
  etaText: { color: Theme.colors.muted, fontSize: 10 },
  bookButton: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: Theme.colors.amberLight,
  },
  selectedButton: { backgroundColor: Theme.colors.amber },
  disabled: { opacity: 0.55 },
  bookText: { color: Theme.colors.text, fontSize: 12, fontWeight: "900" },
});
