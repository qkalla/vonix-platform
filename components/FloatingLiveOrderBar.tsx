import { AppText as Text } from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { useTokens } from "@/components/ui/useTokens";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import {
  isActiveCustomerOrder,
  type CustomerOrderSummary,
} from "@/services/vonixApi";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

function statusLabelForOrder(status: string | null | undefined, t: (key: string) => string): string {
  const s = String(status ?? "").toLowerCase();
  if (s === "preparing" || s === "confirmed" || s === "placed") {
    return s === "preparing" ? "Preparing your food" : "Order confirmed";
  }
  if (s === "picked_up" || s === "delivering" || s === "en_route" || s === "in_progress") {
    return "On the way to you";
  }
  if (s === "driver_assigned" || s === "accepted" || s === "assigned") {
    return "Courier on the way to store";
  }
  return t("home.orderInProgress");
}

function rideCargoStatus(
  type: string | undefined | null,
  status: string | undefined | null,
  order: CustomerOrderSummary,
  t: (key: string) => string,
): string {
  const normalized = String(type ?? "").toUpperCase();
  const isRide = normalized === "RIDE" || normalized === "TAXI";
  const isCargo = normalized === "CARGO";
  const s = String(status ?? "").toLowerCase();

  if (isRide) {
    if (s === "placed" || s === "requested" || s === "matching") {
      return `${t("status.matching")} · Vonix Start`;
    }
    if (s === "driver_assigned" || s === "accepted" || s === "assigned") {
      return t("status.assigned");
    }
    if (s === "en_route" || s === "arriving") {
      return t("status.arriving");
    }
    if (s === "picked_up" || s === "in_progress") {
      return t("status.progress");
    }
    return t("home.orderInProgress");
  }
  if (isCargo) {
    if (s === "placed" || s === "requested" || s === "matching") {
      return t("tracking.assigningVehicle");
    }
    if (s === "driver_assigned" || s === "accepted" || s === "assigned") {
      return t("status.assigned");
    }
    if (s === "en_route" || s === "picked_up" || s === "in_progress") {
      return t("status.progress");
    }
    return t("home.orderInProgress");
  }
  return statusLabelForOrder(status, t);
}

function rideCargoSubtitle(order: CustomerOrderSummary, t: (key: string) => string): string {
  const normalized = String(order.type ?? "").toUpperCase();
  const isRide = normalized === "RIDE" || normalized === "TAXI";
  const isCargo = normalized === "CARGO";
  if (!isRide && !isCargo) return "";

  if (order.driverName) {
    return order.vehicleLabel
      ? `${order.driverName} · ${order.vehicleLabel}`
      : order.driverName;
  }
  return order.dropoffLabel || order.pickupLabel || "";
}

function iconForService(type: string): keyof typeof Ionicons.glyphMap {
  const normalized = String(type ?? "").toLowerCase().replace(/_/g, " ");
  if (normalized.includes("cargo") || normalized.includes("truck") || normalized.includes("van")) {
    return "cube-outline";
  }
  if (normalized.includes("moped") || normalized.includes("scooter") || normalized.includes("express")) {
    return "bicycle-outline";
  }
  if (normalized.includes("taxi") || normalized.includes("ride") || normalized.includes("car")) {
    return "car-outline";
  }
  if (normalized.includes("food") || normalized.includes("restaurant")) {
    return "restaurant-outline";
  }
  if (normalized.includes("market") || normalized.includes("shop")) {
    return "basket-outline";
  }
  if (normalized.includes("pharma") || normalized.includes("pharmacy")) {
    return "medkit-outline";
  }
  if (normalized.includes("beauty")) {
    return "sparkles-outline";
  }
  return "locate-outline";
}

export function FloatingLiveOrderBar({
  order,
}: {
  order: CustomerOrderSummary | null;
}) {
  const tokens = useTokens();
  const router = useRouter();
  const { t } = useLanguage();
  const [wsOverride, setWsOverride] = useState<{
    orderId: string;
    status: string;
  } | null>(null);

  useEffect(() => {
    if (!order?.id) return;
    const orderId = order.id;
    return subscribeToOrderStatus(orderId, (event) => {
      setWsOverride({ orderId, status: event.status });
    });
  }, [order?.id]);

  const liveStatus =
    (wsOverride && wsOverride.orderId === order?.id ? wsOverride.status : null) ??
    order?.status ??
    null;

  if (!order || !liveStatus || !isActiveCustomerOrder(liveStatus)) {
    return null;
  }

  const normalizedType = String(order.type ?? "").toUpperCase();
  const isRideOrCargo =
    normalizedType === "RIDE" || normalizedType === "TAXI" || normalizedType === "CARGO";

  const label = isRideOrCargo
    ? rideCargoStatus(order.type, liveStatus, order, t)
    : statusLabelForOrder(liveStatus, t);
  const subtitle = isRideOrCargo
    ? rideCargoSubtitle(order, t)
    : order.driverName
      ? `${order.driverName}${order.vehicleLabel ? ` · ${order.vehicleLabel}` : ""}`
      : order.dropoffLabel || order.pickupLabel;

  return (
    <TapScale
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${subtitle}`}
      onPress={() => {
        selectionHaptic();
        const normalized = String(order.type ?? "").toUpperCase();
        if (normalized === "RIDE" || normalized === "TAXI") {
          router.push({ pathname: "/ride-selection", params: { orderId: order.id } } as never);
        } else if (normalized === "CARGO") {
          router.push({ pathname: "/services/cargo", params: { orderId: order.id } } as never);
        } else {
          router.push(`/order-tracking?orderId=${encodeURIComponent(order.id)}` as never);
        }
      }}
      style={[
        styles.pill,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: tokens.colors.surfaceMuted },
        ]}
      >
        <Ionicons
          name={iconForService(order.type)}
          size={18}
          color={tokens.colors.textMuted}
        />
      </View>
      <View style={styles.copy}>
        <Text
          variant="label"
          weight="bold"
          numberOfLines={1}
          style={{ color: tokens.colors.text }}
        >
          {label}
        </Text>
        {subtitle ? (
          <Text
            variant="captionSmall"
            numberOfLines={1}
            style={{ color: tokens.colors.textMuted }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.liveDot,
          { backgroundColor: tokens.colors.success },
        ]}
      />
      <Ionicons
        name="chevron-forward"
        size={16}
        color={tokens.colors.textMuted}
      />
    </TapScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 10,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 6,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
