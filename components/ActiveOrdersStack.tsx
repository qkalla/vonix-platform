import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { Animated, LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from "react-native";
import { useDispatch } from "react-redux";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  getBookingStatus,
  type CustomerOrderSummary,
} from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import type { AppDispatch } from "@/store/store";
import { driverAssigned, restoreActiveTrip } from "@/store/vonixSlices";
import { OrderStatusIcon, isCompletedStatus } from "@/components/OrderStatusIcon";

import {
  resolveOrderProgressVisual,
  type OrderProgressStatus,
  type OrderServiceType,
  type CourierVehicleType,
} from "@/services/orderProgressState";

function mapCustomerOrderToVisual(order: CustomerOrderSummary) {
  const serviceType: OrderServiceType =
    order.type === "FOOD_DELIVERY"
      ? "restaurant"
      : order.type === "GROCERY_PICKUP"
        ? "grocery"
        : order.type === "PHARMA_PRESCRIPTION"
          ? "pharmacy"
          : order.type === "EXPRESS_MOPED"
            ? "moped"
            : order.type === "CARGO"
              ? "cargo"
              : "ride";

  const status: OrderProgressStatus =
    order.status === "REQUESTED"
      ? "searching"
      : order.status === "ACCEPTED"
        ? "confirmed"
        : order.status === "PREPARING"
          ? "preparing"
          : order.status === "READY_FOR_PICKUP"
            ? "packed"
            : order.status === "READY_FOR_DELIVERY" || order.status === "DRIVER_EN_ROUTE"
              ? "on_the_way"
              : order.status === "PICKED_UP" || order.status === "IN_TRANSIT"
                ? "in_ride"
                : "arrived";

  const vehicleType: CourierVehicleType =
    order.type === "EXPRESS_MOPED"
      ? "moped"
      : order.type === "CARGO"
        ? "van"
        : "car";

  return resolveOrderProgressVisual(serviceType, status, vehicleType);
}

const MERCHANT_ORDER_TYPES = new Set([
  "FOOD_DELIVERY",
  "GROCERY_PICKUP",
  "PHARMA_PRESCRIPTION",
]);

function isMerchantOrder(order: CustomerOrderSummary): boolean {
  return MERCHANT_ORDER_TYPES.has(order.type);
}

function orderService(order: CustomerOrderSummary): "taxi" | "moped" | "cargo" {
  if (order.type === "EXPRESS_MOPED") return "moped";
  if (order.type === "CARGO") return "cargo";
  return "taxi";
}

function statusLabel(
  status: string,
  t: (key: string) => string,
): string {
  switch (status) {
    case "REQUESTED":
      return t("status.matching");
    case "ACCEPTED":
      return t("status.assigned");
    case "DRIVER_EN_ROUTE":
    case "ARRIVED_AT_PICKUP":
      return t("status.arriving");
    case "PICKED_UP":
    case "IN_TRANSIT":
      return t("status.pickedUp");
    case "PREPARING":
    case "READY_FOR_PICKUP":
      return t("food.status.preparing");
    case "READY_FOR_DELIVERY":
      return t("food.status.picked_up");
    default:
      return t("status.progress");
  }
}

function OrderGlyph({ order, size }: { order: CustomerOrderSummary; size: number }) {
  const tokens = useTokens();
  const visual = mapCustomerOrderToVisual(order);
  return (
    <Ionicons name={visual.icon} size={Math.round(size * 0.62)} color={tokens.colors.blue} />
  );
}

export function ActiveOrdersStack({ orders }: { orders: CustomerOrderSummary[] }) {
  const router = useRouter();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const dispatch = useDispatch<AppDispatch>();
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.spring(progress, {
      toValue: expanded ? 1 : 0,
      useNativeDriver: false,
      damping: 22,
      stiffness: 220,
      mass: 0.9,
    }).start();
  }, [expanded, progress]);

  const openOrder = async (order: CustomerOrderSummary) => {
    selectionHaptic();
    if (isMerchantOrder(order)) {
      router.push({
        pathname: "/order-tracking",
        params: { orderId: order.id },
      });
      return;
    }
    try {
      const result = await getBookingStatus(order.id, { fresh: true });
      if (
        result.status !== "cancelled" &&
        result.status !== "completed" &&
        result.status !== "failed"
      ) {
        dispatch(
          restoreActiveTrip({
            requestId: order.id,
            status: result.status,
            service: orderService(order),
            origin: order.pickupLocation
              ? {
                  location: order.pickupLocation,
                  description: order.pickupLabel,
                }
              : {
                  location: { lat: 40.1872, lng: 44.5152 },
                  description: order.pickupLabel,
                },
            destination: order.dropoffLocation
              ? {
                  location: order.dropoffLocation,
                  description: order.dropoffLabel,
                }
              : {
                  location: { lat: 40.1872, lng: 44.5152 },
                  description: order.dropoffLabel,
                },
            startedAt: order.createdAt ?? new Date().toISOString(),
            ...(Number.isSafeInteger(order.fareAmd) && order.fareAmd > 0
                ? { fareAmd: order.fareAmd }
                : {}),
          }),
        );
        if (result.driver) {
          dispatch(
            driverAssigned({
              requestId: order.id,
              driver: result.driver,
              location: result.location,
            }),
          );
        }
      }
    } catch {
      // Fall through to the map even if the status refresh fails.
    }
    router.push({ pathname: "/map", params: { orderId: order.id } });
  };

  const onContentLayout = (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    if (height > 0 && height !== contentHeight) setContentHeight(height);
  };

  const stackIcons = orders.slice(0, 3);

  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={t("food.activeOrdersCount").replace(
          "{count}",
          String(orders.length),
        )}
        onPress={() => {
          selectionHaptic();
          setExpanded((value) => !value);
        }}
        style={styles.pill}
        activeOpacity={0.85}
      >
        <View style={styles.pillIcons}>
          {stackIcons.map((order, index) => (
            <View
              key={order.id}
              style={[styles.pillIcon, { marginLeft: index === 0 ? 0 : -10 }]}
            >
              <OrderGlyph order={order} size={22} />
            </View>
          ))}
        </View>
        <Text style={styles.pillText} numberOfLines={1}>
          {t("food.activeOrdersCount").replace("{count}", String(orders.length))}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={tokens.colors.blue}
        />
      </TouchableOpacity>

      <Animated.View
        style={[
          styles.cardsContainer,
          {
            height: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, contentHeight],
            }),
            opacity: progress,
            marginTop: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 10],
            }),
          },
        ]}
        pointerEvents={expanded ? "auto" : "none"}
      >
        <View onLayout={onContentLayout} style={styles.cardsInner}>
          {orders.map((order) => (
            <TouchableOpacity
              key={order.id}
              accessibilityRole="button"
              onPress={() => void openOrder(order)}
              style={styles.orderCard}
              activeOpacity={0.9}
            >
              <View style={styles.cardIcon}>
                <OrderGlyph order={order} size={26} />
              </View>
              <View style={styles.cardBody}>
                <View style={styles.cardTopRow}>
                  {order.orderNumber ? (
                    <Text style={styles.cardNumber}>#{order.orderNumber}</Text>
                  ) : (
                    <View />
                  )}
                  <View style={styles.liveDot} />
                </View>
                <View style={styles.statusRow}>
                  <OrderStatusIcon
                    orderType={order.type}
                    status={order.status}
                    vehicleHint={order.vehicleLabel}
                    active={!isCompletedStatus(order.status)}
                    size={15}
                  />
                  <Text numberOfLines={1} style={styles.cardStatus}>
                    {statusLabel(order.status, t)}
                  </Text>
                </View>
                <Text numberOfLines={1} style={styles.cardRoute}>
                  {order.pickupLabel} → {order.dropoffLabel}
                </Text>
                {order.driverName ? (
                  <Text numberOfLines={1} style={styles.cardDriver}>
                    {order.driverName}
                    {order.vehicleLabel ? ` · ${order.vehicleLabel}` : ""}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("tripChat.title")}
                onPress={() => {
                  selectionHaptic();
                  router.push(
                    `/trip-chat?orderId=${encodeURIComponent(order.id)}` as never,
                  );
                }}
                style={styles.chatButton}
                hitSlop={8}
              >
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={20}
                  color={tokens.colors.blue}
                />
              </TouchableOpacity>
              <Ionicons
                name="chevron-forward"
                size={17}
                color={tokens.colors.muted}
              />
            </TouchableOpacity>
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  wrapper: {
    marginHorizontal: tokens.spacing.lg,
    marginBottom: tokens.spacing.md,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    alignSelf: "flex-start",
    maxWidth: "100%",
    paddingLeft: 8,
    paddingRight: 14,
    minHeight: tokens.sizes.touchTarget,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  pillIcons: {
    flexDirection: "row",
    alignItems: "center",
  },
  pillIcon: {
    width: 36,
    height: 36,
    borderRadius: tokens.radii.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.soft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  pillText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  cardsContainer: {
    overflow: "hidden",
  },
  cardsInner: {
    gap: tokens.spacing.sm,
    paddingTop: tokens.spacing.xs,
  },
  orderCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  chatButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.blueSoft,
  },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: tokens.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.soft,
  },
  cardBody: { flex: 1, gap: tokens.spacing.xs },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardNumber: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#22C55E",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  cardStatus: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  cardRoute: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
  },
  cardDriver: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
    marginTop: 1,
  },
});
