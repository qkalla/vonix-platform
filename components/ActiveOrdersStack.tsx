import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { Animated, LayoutChangeEvent, StyleSheet, TouchableOpacity, View } from "react-native";
import { useDispatch } from "react-redux";
import { MobilityArtwork, type MobilityArtworkType } from "@/components/MobilityArtwork";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import {
  getBookingStatus,
  type CustomerOrderSummary,
} from "@/services/vonixApi";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import type { AppDispatch } from "@/store/store";
import { driverAssigned, restoreActiveTrip } from "@/store/vonixSlices";

const STORE_ORDER_ICONS: Record<string, React.ComponentProps<typeof Ionicons>["name"]> = {
  FOOD_DELIVERY: "restaurant-outline",
  GROCERY_PICKUP: "basket-outline",
  PHARMA_PRESCRIPTION: "medkit-outline",
};

function orderArtwork(order: CustomerOrderSummary): {
  kind: "mobility" | "icon";
  type?: MobilityArtworkType;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
} {
  const storeIcon = STORE_ORDER_ICONS[order.type];
  if (storeIcon) return { kind: "icon", icon: storeIcon };
  if (order.type === "EXPRESS_MOPED") return { kind: "mobility", type: "moped" };
  if (order.type === "CARGO") return { kind: "mobility", type: "cargo" };
  return { kind: "mobility", type: "taxi" };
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
  const { themeColors } = useActiveOrdersTheme();
  const artwork = orderArtwork(order);
  if (artwork.kind === "icon" && artwork.icon) {
    return (
      <Ionicons name={artwork.icon} size={Math.round(size * 0.62)} color={themeColors.blue} />
    );
  }
  return <MobilityArtwork type={artwork.type ?? "taxi"} size={size} />;
}

export function ActiveOrdersStack({ orders }: { orders: CustomerOrderSummary[] }) {
  const router = useRouter();
  const { themeColors, styles } = useActiveOrdersTheme();
  const dispatch = useDispatch<AppDispatch>();
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;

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
          color={themeColors.blue}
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
                <Text numberOfLines={1} style={styles.cardStatus}>
                  {statusLabel(order.status, t)}
                </Text>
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
              <Ionicons
                name="chevron-forward"
                size={17}
                color={themeColors.muted}
              />
            </TouchableOpacity>
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

function useActiveOrdersTheme() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  return { themeColors, styles: createStyles(themeColors) };
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  wrapper: {
    marginHorizontal: Theme.spacing.lg,
    marginBottom: Theme.spacing.md,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    alignSelf: "flex-start",
    maxWidth: "100%",
    paddingLeft: 8,
    paddingRight: 14,
    minHeight: Theme.touchTarget,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    backgroundColor: themeColors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    ...Theme.card,
  },
  pillIcons: {
    flexDirection: "row",
    alignItems: "center",
  },
  pillIcon: {
    width: 36,
    height: 36,
    borderRadius: Theme.radii.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: themeColors.soft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
  },
  pillText: {
    color: themeColors.blue,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  cardsContainer: {
    overflow: "hidden",
  },
  cardsInner: {
    gap: Theme.spacing.sm,
    paddingTop: Theme.spacing.xxs,
  },
  orderCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.white,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    ...Theme.card,
  },
  cardIcon: {
    width: 44,
    height: 44,
    borderRadius: Theme.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: themeColors.soft,
  },
  cardBody: { flex: 1, gap: Theme.spacing.xxs },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardNumber: {
    color: themeColors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#22C55E",
  },
  cardStatus: {
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  cardRoute: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "500",
  },
  cardDriver: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "500",
    marginTop: 1,
  },
});
