import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Animated, type StyleProp, type ViewStyle } from "react-native";
import { useTokens } from "@/components/ui/useTokens";

export type OrderStatusIconKind = "ride" | "food" | "market" | "pharmacy" | "retail" | "cargo" | "moped";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const COMPLETED_ICON: IoniconName = "checkmark-circle-outline";

function normalize(value?: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Picks the Ionicons glyph that matches the order's service and live status.
 * `vehicleHint` accepts the backend vehicle/type label when it exists so the
 * moped-vs-car courier distinction is truthful instead of guessed.
 */
export function getOrderStatusIcon(
  orderType: string | undefined,
  status: string | undefined,
  vehicleHint?: string | null,
): IoniconName {
  const type = normalize(orderType);
  const state = normalize(status);
  const vehicle = normalize(vehicleHint);

  if (state === "delivered" || state === "completed") return COMPLETED_ICON;

  if (type.includes("cargo") || type.includes("freight")) return "bus-outline";
  if (type.includes("ride") || type.includes("taxi") || type.includes("passenger")) {
    return state === "searching" || state === "requested" || state === "matching"
      ? "locate-outline"
      : "car-sport-outline";
  }
  if (type.includes("pharmacy") || type.includes("medical")) {
    return state === "preparing" ? "restaurant-outline" : "medkit-outline";
  }
  if (type.includes("grocery") || type.includes("market")) {
    return state === "preparing" ? "restaurant-outline" : "basket-outline";
  }
  if (type.includes("shop") || type.includes("beauty") || type.includes("retail")) {
    return state === "preparing" ? "restaurant-outline" : "bag-handle-outline";
  }

  const isDispatch = state === "driver_en_route" || state === "picked_up" || state === "in_transit" || state === "delivering" || state === "ready_for_delivery";
  const isMoped = vehicle.includes("moped") || vehicle.includes("bike") || vehicle.includes("bicycle") || vehicle.includes("express") || type.includes("moped") || type.includes("express");
  const isCar = vehicle.includes("car") || vehicle.includes("auto") || vehicle.includes("taxi") || vehicle.includes("sedan") || vehicle.includes("suv");

  if (isDispatch) {
    if (isMoped) return "bicycle-outline";
    if (isCar) return "car-outline";
  }
  if (isMoped) return "bicycle-outline";
  if (state === "preparing") return "restaurant-outline";
  return "restaurant-outline";
}

/**
 * Status pill glyph. Pulses gently (1.0 → 1.05 → 1.0, 1200 ms) only while the
 * order is still active, using the native driver.
 */
export function OrderStatusIcon({
  orderType,
  status,
  vehicleHint,
  size = 16,
  color,
  active,
  style,
}: {
  orderType: string | undefined;
  status: string | undefined;
  vehicleHint?: string | null;
  size?: number;
  color?: string;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const tokens = useTokens();
  const [scale] = useState(() => new Animated.Value(1));
  const resolvedColor = color ?? tokens.colors.blue;
  const isActive = active ?? true;

  useEffect(() => {
    if (!isActive) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.05, duration: 600, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 600, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [isActive, scale]);

  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <Ionicons name={getOrderStatusIcon(orderType, status, vehicleHint)} size={size} color={resolvedColor} />
    </Animated.View>
  );
}

export function isCompletedStatus(status?: string | null): boolean {
  const state = normalize(status);
  return state === "delivered" || state === "completed";
}
