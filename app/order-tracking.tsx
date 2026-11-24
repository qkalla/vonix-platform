import { AppText as Text } from "@/components/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { OrderTrackingCard } from "@/components/OrderTrackingCard";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import {
  getFoodOrder,
  type FoodOrder,
} from "@/services/foodOrders";
import {
  subscribeToDriverLocation,
  type TrackingConnectionState,
} from "@/services/trackingSocket";
import { bearingBetween } from "@/services/vehicleMotion";

const terminalStatuses = new Set<FoodOrder["status"]>([
  "delivered",
  "cancelled",
  "failed",
]);

export default function OrderTrackingScreen() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  const router = useRouter();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  const [order, setOrder] = useState<FoodOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [trackingConnection, setTrackingConnection] =
    useState<TrackingConnectionState>("disconnected");
  const [courierLastSeenAt, setCourierLastSeenAt] = useState(0);
  const [courierStale, setCourierStale] = useState(false);
  const previousLocationRef = useRef<{
    lat: number;
    lng: number;
    recordedAt: string;
  } | null>(null);

  const refresh = useCallback(async () => {
    if (!orderId) return;
    try {
      const next = await getFoodOrder(orderId);
      setOrder(next);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load this order.",
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!orderId) return;
    return subscribeToDriverLocation(
      orderId,
      (event) => {
        const previous = previousLocationRef.current;
        if (
          previous &&
          Date.parse(event.recordedAt) <= Date.parse(previous.recordedAt)
        ) {
          return;
        }
        previousLocationRef.current = {
          lat: event.lat,
          lng: event.lng,
          recordedAt: event.recordedAt,
        };
        setCourierLastSeenAt(Date.now());
        setOrder((current) =>
          current && current.id === orderId
            ? {
                ...current,
                courierLocation: { lat: event.lat, lng: event.lng },
                ...(event.headingDeg === undefined
                  ? previous
                    ? {
                        courierHeadingDeg: bearingBetween(previous, event),
                      }
                    : {}
                  : { courierHeadingDeg: event.headingDeg }),
                ...(event.etaAt ? { etaAt: event.etaAt } : {}),
                ...(event.routeProgress === undefined
                  ? {}
                  : { routeProgress: event.routeProgress }),
              }
            : current,
        );
      },
      setTrackingConnection,
      undefined,
      () => void refresh(),
    );
  }, [orderId, refresh]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCourierStale(
        courierLastSeenAt > 0 && Date.now() - courierLastSeenAt > 45_000,
      );
    }, 15_000);
    return () => clearInterval(timer);
  }, [courierLastSeenAt]);

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, [router]);

  if (loading && !order) {
    return (
      <SafeAreaView style={styles.center} edges={["top", "bottom"]}>
        <ActivityIndicator color={colors.blue} size="large" />
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.center} edges={["top", "bottom"]}>
        <Ionicons
          name="receipt-outline"
          size={40}
          color={colors.muted}
        />
        <Text style={styles.errorText}>
          {error ?? t("food.orderTracking")}
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={close}
          style={styles.backButton}
        >
          <Text style={styles.backButtonText}>{t("food.closeOrders")}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      <OrderTrackingCard
        order={order}
        courierStale={courierStale}
        trackingConnection={
          terminalStatuses.has(order.status) ? "disconnected" : trackingConnection
        }
        onClose={close}
        onOrderUpdated={(updated) => {
          previousLocationRef.current = null;
          setOrder(updated);
        }}
      />
    </View>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.xl,
    backgroundColor: colors.background,
  },
  errorText: {
    color: colors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    textAlign: "center",
  },
  backButton: {
    minHeight: 52,
    marginTop: Theme.spacing.xs,
    paddingHorizontal: Theme.spacing.lg,
    paddingVertical: Theme.spacing.sm,
    borderRadius: Theme.radii.pill,
    backgroundColor: colors.blue,
  },
  backButtonText: {
    color: Theme.brand.white,
    fontWeight: "600",
    fontSize: Theme.typography.bodySmall.fontSize,
  },
});
