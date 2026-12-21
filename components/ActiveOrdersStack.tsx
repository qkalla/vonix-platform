import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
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

export function ActiveOrdersStack({ orders }: { orders: CustomerOrderSummary[] }) {
  const router = useRouter();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const dispatch = useDispatch<AppDispatch>();
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const [progress] = useState(() => new Animated.Value(0));

type MaterialIconName = "truck-outline" | "moped-outline";
type IoniconsIconName = "car-outline" | "restaurant-outline" | "bag-outline";

  function serviceIcon(order: CustomerOrderSummary): { name: string; color: string; material: boolean } {
    const type = order.type;
    if (type === "CARGO") return { name: "truck-outline", color: tokens.colors.monochrome, material: true };
    if (type === "EXPRESS_MOPED") return { name: "moped-outline", color: tokens.colors.monochrome, material: true };
    if (type === "FOOD_DELIVERY") return { name: "restaurant-outline", color: tokens.colors.monochrome, material: false };
    if (type === "GROCERY_PICKUP") return { name: "bag-outline", color: tokens.colors.monochrome, material: false };
    if (type === "PHARMA_PRESCRIPTION") return { name: "medkit-outline", color: tokens.colors.monochrome, material: false };
    if (type === "GROCERY" || type === "MARKET") return { name: "bag-outline", color: tokens.colors.monochrome, material: false };
    return { name: "car-outline", color: tokens.colors.monochrome, material: false };
  }

  function statusDotColor(status: string): string {
    if (status === "REQUESTED" || status === "ACCEPTED" || status === "DRIVER_EN_ROUTE" || status === "ARRIVED_AT_PICKUP" || status === "PICKED_UP" || status === "IN_TRANSIT" || status === "PREPARING" || status === "READY_FOR_PICKUP" || status === "READY_FOR_DELIVERY") {
      return tokens.colors.success;
    }
    if (status === "COMPLETED") return tokens.colors.monochrome;
    return tokens.colors.muted;
  }

  function OrderGlyph({ order, size }: { order: CustomerOrderSummary; size: number }) {
    const { name, color, material } = serviceIcon(order);
    if (material) {
      return <MaterialCommunityIcons name={name as MaterialIconName} size={Math.round(size * 0.62)} color={color} />;
    }
    return <Ionicons name={name as IoniconsIconName} size={Math.round(size * 0.62)} color={color} />;
  }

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
        if (!order.pickupLocation || !order.dropoffLocation) {
          console.warn(
            "Active booking cannot be resumed because its route coordinates are unavailable.",
          );
          router.push("/(tabs)/activity" as never);
          return;
        }
        dispatch(
          restoreActiveTrip({
            requestId: order.id,
            status: result.status,
            service: orderService(order),
            origin: {
              location: order.pickupLocation,
              description: order.pickupLabel,
            },
            destination: {
              location: order.dropoffLocation,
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
              <OrderGlyph order={order} size={30} />
            </View>
          ))}
        </View>
        <Text style={styles.pillText} numberOfLines={1}>
          {t("food.activeOrdersCount").replace("{count}", String(orders.length))}
        </Text>
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-down"}
          size={16}
          color={tokens.colors.muted}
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
              <View style={styles.iconWrapper}>
                <OrderGlyph order={order} size={26} />
              </View>
              <View style={styles.cardMiddle}>
                <Text numberOfLines={1} style={styles.cardStatusTitle} ellipsizeMode="tail">
                  {statusLabel(order.status, t)}
                </Text>
                <Text numberOfLines={1} style={styles.cardSubtitle} ellipsizeMode="tail">
                  {order.dropoffLabel || order.pickupLabel || ""}
                </Text>
              </View>
              <View style={styles.cardRight}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: statusDotColor(order.status) },
                  ]}
                />
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={tokens.colors.muted}
                />
              </View>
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
    backgroundColor: tokens.colors.surface,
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
    color: tokens.colors.monochrome,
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
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  iconWrapper: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.surfaceMuted,
    flexShrink: 0,
  },
  cardMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  cardStatusTitle: {
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 20,
    letterSpacing: 0,
  },
  cardSubtitle: {
    color: tokens.colors.muted,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  cardRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
