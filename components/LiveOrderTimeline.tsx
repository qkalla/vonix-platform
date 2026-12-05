import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useTokens } from "@/components/ui/useTokens";
import { AppText } from "@/components/ui/primitives";
import { getOrderStatusIcon } from "@/components/OrderStatusIcon";
import { resolveOrderProgressVisual } from "@/services/orderProgressState";
import type { CustomerOrderSummary } from "@/services/vonixApi";

const formatAmd = (amount?: number) =>
  typeof amount === "number" && Number.isFinite(amount) && amount > 0
    ? `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`
    : null;

const statusLabel: Record<string, string> = {
  REQUESTED: "Confirmed",
  ACCEPTED: "Confirmed",
  PREPARING: "Preparing",
  READY_FOR_PICKUP: "Picking up",
  READY_FOR_DELIVERY: "On the way",
  DRIVER_EN_ROUTE: "On the way",
  PICKED_UP: "On the way",
  IN_TRANSIT: "On the way",
  ARRIVED_AT_PICKUP: "Arrived",
  DELIVERED: "Delivered",
  COMPLETED: "Completed",
};

const STEPS = ["Confirmed", "Preparing", "On the way", "Arrived"] as const;

function stepIndex(status: string): number {
  if (status === "PREPARING" || status === "READY_FOR_PICKUP") return 1;
  if (status === "READY_FOR_DELIVERY" || status === "DRIVER_EN_ROUTE" || status === "PICKED_UP" || status === "IN_TRANSIT") return 2;
  if (status === "DELIVERED" || status === "COMPLETED" || status === "ARRIVED_AT_PICKUP") return 3;
  return 0;
}

/**
 * Live order timeline: one card, four steps, a track that fills with a native
 * spring and a vehicle icon that rides along the track.
 */
export function LiveOrderTimeline({
  order,
  onPress,
  onCancel,
  cancelLabel,
  cancelling = false,
}: {
  order: CustomerOrderSummary;
  onPress?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  cancelling?: boolean;
}) {
  const tokens = useTokens();
  const step = stepIndex(order.status);
  const [progress] = React.useState(() => new Animated.Value(step));
  const [trackWidth, setTrackWidth] = React.useState(0);
  const serviceType =
    order.type === "CARGO"
      ? "cargo"
      : order.type === "EXPRESS_MOPED"
        ? "moped"
        : ["FOOD_DELIVERY", "GROCERY_PICKUP", "PHARMA_PRESCRIPTION"].includes(order.type)
          ? "restaurant"
          : "ride";
  const visual = resolveOrderProgressVisual(serviceType, step === 0 ? "confirmed" : step === 1 ? "preparing" : step === 2 ? "on_the_way" : "arrived");
  const icon = getOrderStatusIcon(order.type, order.status, order.vehicleLabel);

  React.useEffect(() => {
    Animated.spring(progress, {
      toValue: step,
      useNativeDriver: true,
      damping: 18,
      stiffness: 140,
      mass: 0.9,
    }).start();
  }, [progress, step]);

  const fill = progress.interpolate({
    inputRange: [0, 3],
    outputRange: ["0%", "100%"],
    extrapolate: "clamp",
  });
  const translateX = progress.interpolate({
    inputRange: [0, 3],
    outputRange: [0, Math.max(0, trackWidth - 28)],
    extrapolate: "clamp",
  });

  return (
    <View
      style={[styles.card, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.divider }]}
      accessibilityRole="button"
      accessibilityLabel={`${statusLabel[order.status] ?? "In progress"} · order ${order.orderNumber ?? ""}`}
    >
      <View style={styles.header}>
        <View style={[styles.iconBubble, { backgroundColor: tokens.colors.surfaceMuted }]}>
          <Ionicons name={icon} size={20} color={tokens.colors.blue} />
        </View>
        <View style={styles.headerCopy}>
          <AppText variant="cardTitleCompact" weight="semibold" numberOfLines={1}>
            {statusLabel[order.status] ?? visual.label}
          </AppText>
          <AppText variant="captionSmall" tone="muted" numberOfLines={1}>
            {order.pickupLabel} → {order.dropoffLabel}
          </AppText>
        </View>
        {formatAmd(order.fareAmd) ? (
          <AppText variant="label" weight="semibold" tabular>
            {formatAmd(order.fareAmd)}
          </AppText>
        ) : null}
      </View>
      <View style={styles.trackWrap} onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}>
        <View style={[styles.track, { backgroundColor: tokens.colors.divider }]} />
        <Animated.View style={[styles.trackFill, { backgroundColor: tokens.colors.blue, width: fill }]} />
        {trackWidth > 0 ? (
          <Animated.View style={[styles.marker, { transform: [{ translateX }] }]}>
            <Ionicons name={icon} size={18} color={tokens.colors.blue} />
          </Animated.View>
        ) : null}
      </View>
      <View style={styles.steps}>
        {STEPS.map((label, index) => {
          const done = index <= step;
          return (
            <View key={label} style={styles.step}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: done ? tokens.colors.blue : tokens.colors.divider },
                ]}
              />
              <AppText
                variant="captionSmall"
                weight={done ? "medium" : "regular"}
                style={{ color: done ? tokens.colors.text : tokens.colors.textMuted }}
              >
                {label}
              </AppText>
            </View>
          );
        })}
      </View>
      {onCancel ? (
        <View style={styles.cancelRow}>
          <AppText
            variant="label"
            weight="medium"
            tone={cancelling ? "muted" : "danger"}
            onPress={cancelling ? undefined : onCancel}
            suppressHighlighting
          >
            {cancelling ? "…" : (cancelLabel ?? "Cancel")}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 10 },
  iconBubble: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
  },
  headerCopy: { flex: 1, gap: 1, minWidth: 0 },
  trackWrap: { height: 26, justifyContent: "center" },
  track: { height: 3, borderRadius: 2 },
  trackFill: { position: "absolute", height: 3, borderRadius: 2 },
  marker: { position: "absolute", left: 8, alignItems: "center" },
  steps: { flexDirection: "row", justifyContent: "space-between" },
  step: { alignItems: "center", gap: 4, flex: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  cancelRow: { alignItems: "flex-end", marginTop: 2 },
});
