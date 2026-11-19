import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, type ReactNode } from "react";
import {
  Image,
  ScrollView,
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
import type { ServiceType } from "@/type";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { RideVehicleArtwork } from "@/components/RideVehicleArtwork";
import type { RideVehicleType } from "@/components/RideVehicleArtwork";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { MetallicFrame } from "@/components/MetallicFrame";
import { useAppTheme } from "@/services/theme";

function SelectedScale({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.value = withSpring(active ? 1.035 : 1, {
      damping: 16,
      stiffness: 220,
    });
  }, [active, scale]);

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={scaleStyle}>{children}</Animated.View>
  );
}

export type ServiceFilter =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "multi_place"
  | "business"
  | "select"
  | "moped"
  | "cargo"
  | "airport";

export function serviceTypeForFilter(filter: ServiceFilter): ServiceType {
  if (filter === "moped" || filter === "cargo") return filter;
  return "taxi";
}

export function filterForServiceType(service: ServiceType): ServiceFilter {
  return service === "moped" || service === "cargo" ? service : "start";
}

const services: {
  id: ServiceFilter;
  title: string;
  image?: number;
}[] = [
  {
    id: "start",
    title: "Vonix Start",
  },
  {
    id: "comfort",
    title: "Vonix Comfort",
  },
  {
    id: "comfort_plus",
    title: "Vonix Comfort+",
  },
  {
    id: "select",
    title: "Vonix Electro",
  },
  {
    id: "multi_place",
    title: "Vonix Multi-place",
  },
  {
    id: "business",
    title: "Vonix Business",
  },
  {
    id: "moped",
    title: "Moped Express",
  },
  {
    id: "cargo",
    title: "Vonix Cargo",
  },
  {
    id: "airport",
    title: "Airport transfer",
    image: require("@/assets/mobility/airplane_3d.png"),
  },
];

const RIDE_TARIFF_IDS = new Set([
  "start",
  "comfort",
  "comfort_plus",
  "multi_place",
  "business",
  "select",
]);

const amd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

function RideTariffCard({
  service,
  active,
  disabled,
  isDark,
  fareAmd,
  fareDiscountAmd,
  etaMinutes,
  onSelect,
}: {
  service: (typeof services)[number];
  active: boolean;
  disabled: boolean;
  isDark: boolean;
  fareAmd: number | undefined;
  fareDiscountAmd: number;
  etaMinutes: number | undefined;
  onSelect: () => void;
}) {
  const { t } = useLanguage();
  const vehicleType: RideVehicleType =
    service.id === "select"
      ? "electro"
      : (service.id as RideVehicleType);
  return (
    <SelectedScale active={active}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={() => {
          selectionHaptic();
          onSelect();
        }}
        style={[
          styles.tariffCard,
          isDark && { backgroundColor: "transparent" },
          active && styles.tariffCardActive,
          active && isDark && { borderColor: "transparent" },
        ]}
      >
        {active ? (
          <LinearGradient
            colors={
              isDark
                ? ["rgba(37,99,235,0.26)", "rgba(30,64,175,0.08)"]
                : ["rgba(37,99,235,0.12)", "rgba(96,165,250,0.03)"]
            }
            pointerEvents="none"
            style={styles.tariffGradient}
          />
        ) : null}
        <View style={styles.tariffArtwork}>
          <RideVehicleArtwork
            type={vehicleType}
            photorealistic
            transparent
            style={styles.tariffImage}
          />
          {etaMinutes !== undefined ? (
            <View style={styles.tariffEtaBadge}>
              <Text style={styles.tariffEtaText}>
                {etaMinutes} {t("vehicle.minutesAway")}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.tariffName,
            isDark && { color: Theme.search.text },
          ]}
        >
          {t(`service.${service.id === "select" ? "electro" : service.id}`)}
        </Text>
        <View style={styles.tariffPriceRow}>
          {fareAmd !== undefined && fareDiscountAmd > 0 ? (
            <Text
              numberOfLines={1}
              style={[
                styles.tariffRegularFare,
                isDark && { color: Theme.search.muted },
              ]}
            >
              {amd(fareAmd + fareDiscountAmd)}
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.tariffFare,
              active && { color: Theme.colors.blue },
              isDark && active && { color: Theme.search.accent },
              isDark && !active && { color: Theme.search.text },
            ]}
          >
            {fareAmd === undefined ? "—" : amd(fareAmd)}
          </Text>
          {fareDiscountAmd > 0 ? (
            <View
              accessibilityLabel={t("booking.welcomeDiscount").replace(
                "{amount}",
                amd(fareDiscountAmd),
              )}
              accessible
              style={styles.tariffDiscount}
            >
              <Ionicons
                name="pricetag-outline"
                size={9}
                color={isDark ? Theme.search.muted : Theme.colors.muted}
              />
              <Text
                style={[
                  styles.tariffDiscountText,
                  isDark && { color: Theme.search.muted },
                ]}
              >
                −{amd(fareDiscountAmd)}
              </Text>
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    </SelectedScale>
  );
}

export function ServicePicker({
  selected,
  onSelect,
  disabled = false,
  category = "ride",
  forceDark = false,
  availableFilters,
  fareByFilter,
  fareDiscountByFilter,
  etaMinutes,
}: {
  selected: ServiceFilter;
  onSelect: (service: ServiceFilter) => void;
  disabled?: boolean;
  category?: "ride" | "express" | "cargo";
  forceDark?: boolean;
  availableFilters?: readonly ServiceFilter[];
  fareByFilter?: Partial<Record<ServiceFilter, number>>;
  fareDiscountByFilter?: Partial<Record<ServiceFilter, number>>;
  etaMinutes?: number;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const availableServices =
    category === "ride"
      ? services.filter((service) =>
          [
            "start",
            "comfort",
            "multi_place",
            "select",
            "business",
            "airport",
          ].includes(
            service.id,
          ) &&
          (!availableFilters || availableFilters.includes(service.id)),
        )
      : services.filter((service) =>
          category === "express"
            ? service.id === "moped"
            : service.id === "cargo",
        );

  return (
    <ScrollView
      horizontal
      contentContainerStyle={styles.row}
      showsHorizontalScrollIndicator={false}
    >
      {availableServices.map((service) => {
        const active = service.id === selected;
        const fareAmd = fareByFilter?.[service.id];
        const fareDiscountAmd = fareDiscountByFilter?.[service.id] ?? 0;
        const isDark = forceDark || darkMode;
        if (category === "ride" && RIDE_TARIFF_IDS.has(service.id)) {
          return (
            <RideTariffCard
              key={service.id}
              service={service}
              active={active}
              disabled={disabled}
              isDark={isDark}
              fareAmd={fareAmd}
              fareDiscountAmd={fareDiscountAmd}
              etaMinutes={etaMinutes}
              onSelect={() => onSelect(service.id)}
            />
          );
        }
        return (
          <SelectedScale key={service.id} active={active}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              onPress={() => {
                selectionHaptic();
                onSelect(service.id);
              }}
              style={[
                styles.pill,
                category === "ride" ? styles.ridePill : undefined,
                isDark && {
                  backgroundColor: "transparent",
                  borderColor: "transparent",
                  borderWidth: 0,
                  shadowColor: "#000000",
                  shadowOpacity: 0.38,
                  shadowRadius: 12,
                  elevation: 5,
                },
                active && styles.pillActive,
                active &&
                  isDark && {
                    backgroundColor: "transparent",
                    borderColor: "transparent",
                    borderWidth: 0,
                    shadowColor: Theme.search.accent,
                    shadowOpacity: 0.2,
                  },
                active && styles.pillActiveShadow,
              ]}
            >
            {active ? (
              <LinearGradient
                colors={
                  darkMode || forceDark
                    ? ["rgba(37,99,235,0.28)", "rgba(30,64,175,0.10)"]
                    : ["rgba(37,99,235,0.12)", "rgba(96,165,250,0.03)"]
                }
                pointerEvents="none"
                style={styles.activeGradient}
              />
            ) : null}
            {!active && category !== "ride" ? <MetallicFrame radius={18} /> : null}
            <View
              style={[
                styles.iconWrap,
                category === "ride" ? styles.rideIconWrap : undefined,
                category === "ride" && styles.transparentRideIconWrap,
                isDark &&
                  category !== "ride" && { backgroundColor: "#1C1C1E" },
                active && category !== "ride" && styles.iconWrapActive,
                active && category !== "ride" && isDark && {
                  backgroundColor: "#20242D",
                },
              ]}
            >
              {service.id === "start" ||
              service.id === "comfort" ||
              service.id === "comfort_plus" ||
              service.id === "multi_place" ||
              service.id === "business" ||
              service.id === "select" ? (
                <RideVehicleArtwork
                  type={
                    service.id === "select"
                      ? "electro"
                      : (service.id satisfies RideVehicleType)
                  }
                  photorealistic
                  transparent
                  style={
                    category === "ride" ? styles.rideIconImage : styles.iconImage
                  }
                />
              ) : service.id === "moped" || service.id === "cargo" ? (
                <DeliveryVehicleArtwork
                  type={service.id}
                  photorealistic
                  transparent
                  style={
                    category === "ride" ? styles.rideIconImage : styles.iconImage
                  }
                />
              ) : (
                service.image ? (
                  <Image
                    accessible={false}
                    resizeMode="contain"
                    source={service.image}
                    style={
                      category === "ride"
                        ? styles.rideIconImage
                        : styles.iconImage
                    }
                  />
                ) : null
              )}
            </View>
            <View style={styles.copy}>
              <Text
                numberOfLines={1}
                style={[
                  styles.title,
                  isDark && { color: Theme.search.text },
                  active && styles.titleActive,
                ]}
              >
                {t(`service.${service.id === "select" ? "electro" : service.id}`)}
              </Text>
              {category === "ride" && fareByFilter ? (
                <View style={styles.rideEtaBadge}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rideEta,
                        isDark && { color: Theme.search.text },
                      ]}
                    >
                      {etaMinutes === undefined
                        ? "—"
                        : `${etaMinutes} ${t("vehicle.minutesAway")}`}
                    </Text>
                </View>
              ) : null}
            </View>
            {category === "ride" ? (
              <View style={styles.ridePrice}>
                {fareAmd !== undefined && fareDiscountAmd > 0 ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.rideRegularFare, isDark && { color: Theme.search.muted }]}
                  >
                    {new Intl.NumberFormat("hy-AM", {
                      style: "currency",
                      currency: "AMD",
                      maximumFractionDigits: 0,
                    }).format(fareAmd + fareDiscountAmd)}
                  </Text>
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[styles.rideFare, isDark && { color: Theme.search.text }]}
                >
                  {fareAmd === undefined
                    ? "—"
                    : new Intl.NumberFormat("hy-AM", {
                        style: "currency",
                        currency: "AMD",
                        maximumFractionDigits: 0,
                      }).format(fareAmd)}
                </Text>
                {fareDiscountAmd > 0 ? (
                  <View
                    accessibilityLabel={t("booking.welcomeDiscount").replace(
                      "{amount}",
                      new Intl.NumberFormat("hy-AM", {
                        style: "currency",
                        currency: "AMD",
                        maximumFractionDigits: 0,
                      }).format(fareDiscountAmd),
                    )}
                    accessible
                    style={styles.rideDiscount}
                  >
                    <Ionicons
                      name="pricetag-outline"
                      size={9}
                      color={isDark ? Theme.search.muted : Theme.colors.muted}
                    />
                    <Text style={[styles.rideDiscountText, isDark && { color: Theme.search.muted }]}>
                      −{new Intl.NumberFormat("hy-AM", {
                        style: "currency",
                        currency: "AMD",
                        maximumFractionDigits: 0,
                      }).format(fareDiscountAmd)}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            </TouchableOpacity>
          </SelectedScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tariffCard: {
    position: "relative",
    overflow: "visible",
    width: 112,
    height: 94,
    paddingHorizontal: 7,
    paddingTop: 6,
    paddingBottom: 7,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
    shadowOpacity: 0.05,
    elevation: 1,
  },
  tariffCardActive: {
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.blueSoft,
    shadowColor: Theme.colors.blue,
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 3,
  },
  tariffGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
  },
  tariffArtwork: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tariffImage: {
    position: "relative",
    overflow: "visible",
    width: 92,
    height: 56,
  },
  tariffEtaBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 7,
    backgroundColor: Theme.colors.blue,
  },
  tariffEtaText: {
    color: "#FFFFFF",
    fontSize: 8,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  tariffName: {
    color: Theme.colors.text,
    fontSize: 10,
    fontWeight: "800",
    textAlign: "center",
  },
  tariffPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  tariffFare: {
    color: Theme.colors.text,
    fontSize: 11,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  tariffRegularFare: {
    color: Theme.colors.muted,
    fontSize: 8,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    textDecorationLine: "line-through",
  },
  tariffDiscount: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    maxWidth: 58,
  },
  tariffDiscountText: {
    color: Theme.colors.muted,
    fontSize: 7,
    fontWeight: "700",
  },
  row: {
    gap: 7,
    paddingHorizontal: 1,
    paddingVertical: 4,
  },
  pill: {
    position: "relative",
    overflow: "hidden",
    minHeight: 78,
    minWidth: 182,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 11,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
    shadowOpacity: 0.055,
    elevation: 1,
  },
  activeGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
  },
  ridePill: {
    width: 194,
    minWidth: 194,
    maxWidth: 194,
    height: 64,
    minHeight: 64,
    maxHeight: 64,
    flexGrow: 0,
    flexShrink: 0,
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 20,
  },
  pillActive: {
    borderColor: Theme.colors.blue,
    backgroundColor: Theme.colors.blueSoft,
    borderWidth: 1.5,
  },
  pillActiveShadow: {
    shadowColor: Theme.colors.blue,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  iconWrap: {
    position: "relative",
    width: 58,
    height: 58,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: Theme.colors.soft,
  },
  rideIconWrap: { width: 38, height: 38, borderRadius: 12 },
  transparentRideIconWrap: {
    overflow: "visible",
    borderRadius: 0,
    backgroundColor: "transparent",
  },
  iconImage: {
    position: "relative",
    overflow: "hidden",
    width: 56,
    height: 56,
  },
  rideIconImage: {
    position: "relative",
    overflow: "visible",
    width: 54,
    height: 54,
  },
  iconWrapActive: { backgroundColor: Theme.colors.amberSoft },
  copy: { flex: 1, minWidth: 0 },
  title: { color: Theme.colors.text, fontSize: 10, fontWeight: "800" },
  titleActive: { color: Theme.colors.text },
  ridePrice: {
    minWidth: 48,
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 2,
  },
  rideEtaBadge: {
    alignSelf: "flex-start",
    marginTop: 2,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
  },
  rideEta: {
    color: Theme.colors.blue,
    fontSize: 9,
    fontWeight: "800",
  },
  rideFare: {
    color: Theme.colors.text,
    fontSize: 10,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  rideRegularFare: {
    color: Theme.colors.muted,
    fontSize: 8,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    textDecorationLine: "line-through",
  },
  rideDiscount: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
    maxWidth: 90,
  },
  rideDiscountText: {
    color: Theme.colors.muted,
    fontSize: 8,
    fontWeight: "700",
    textAlign: "right",
  },
});
