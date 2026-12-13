import { AppText, ErrorState, Skeleton } from "@/components/ui";
import QRCode from "react-native-qrcode-svg";
import { CommerceOfflineBanner } from "@/components/commerce/Skeletons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { OrderTrackingCard } from "@/components/OrderTrackingCard";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useConnectivity } from "@/services/connectivity";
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
  const { orderId: rawOrderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const candidateOrderId =
    typeof rawOrderId === "string"
      ? rawOrderId.trim()
      : Array.isArray(rawOrderId) && typeof rawOrderId[0] === "string"
        ? rawOrderId[0].trim()
        : "";
  const orderId =
    candidateOrderId && /^[a-zA-Z0-9_-]{1,128}$/.test(candidateOrderId)
      ? candidateOrderId
      : "";
  const router = useRouter();
  const { t } = useLanguage();
  const { state: connectionState } = useConnectivity();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [appIsActive, setAppIsActive] = useState(
    AppState.currentState === "active",
  );
  const [order, setOrder] = useState<FoodOrder | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState<string | null>(
    orderId ? null : "Order details are unavailable.",
  );
  const [trackingConnection, setTrackingConnection] =
    useState<TrackingConnectionState>("disconnected");
  const [courierLastSeenAt, setCourierLastSeenAt] = useState(0);
  const [courierStale, setCourierStale] = useState(false);
  const previousLocationRef = useRef<{
    lat: number;
    lng: number;
    recordedAt: string;
  } | null>(null);
  const httpPollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      setAppIsActive(nextState === "active");
    });
    return () => subscription.remove();
  }, []);

  const refresh = useCallback(async () => {
    if (!orderId) return;
    try {
      const next = await getFoodOrder(orderId);
      setOrder(next);
      setError(null);
    } catch {
      setError("Could not load this order. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  const startHttpPolling = useCallback(() => {
    if (httpPollRef.current) return;
    httpPollRef.current = setInterval(() => {
      void refresh();
    }, 15_000);
  }, [refresh]);

  const stopHttpPolling = useCallback(() => {
    if (httpPollRef.current) {
      clearInterval(httpPollRef.current);
      httpPollRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!orderId) return;
    void (async () => {
      await refresh();
    })();
  }, [orderId, refresh]);

  // WebSocket-first tracking: when the WS socket is connected we do NOT poll
  // over HTTP. When disconnected we fall back to 15s HTTP poll.
  useEffect(() => {
    if (!orderId || !appIsActive) return;

    const start = async () => {
      await refresh();
      if (connectionState === "online" || connectionState === "checking") {
        // WebSocket is the source of truth; no HTTP polling needed.
        stopHttpPolling();
      } else {
        // Offline or disconnected: fall back to 15s HTTP polling.
        startHttpPolling();
      }
    };
    void start();

    return () => {
      stopHttpPolling();
    };
  }, [appIsActive, connectionState, orderId, refresh, startHttpPolling, stopHttpPolling]);

  useEffect(() => {
    if (!orderId || !appIsActive) return;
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
  }, [appIsActive, orderId, refresh]);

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
      <SafeAreaView style={styles.skeletonScreen} edges={["top", "bottom"]}>
        <Skeleton width="100%" height={360} radius={0} />
        <View style={styles.skeletonSheet}>
          <Skeleton width="50%" height={22} radius={8} />
          <Skeleton width="80%" height={14} radius={6} />
          <Skeleton width="100%" height={56} radius={12} />
          <Skeleton width="100%" height={56} radius={12} />
        </View>
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.center} edges={["top", "bottom"]}>
        <CommerceOfflineBanner />
        <ErrorState
          title={t("food.orderTracking")}
          description={error ?? "Order details are unavailable."}
          retryLabel={t("connectivity.retry")}
          onRetry={orderId ? () => void refresh() : close}
        />
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.screen}>
      <CommerceOfflineBanner />
      <OrderTrackingCard
        order={order}
        courierStale={courierStale}
        trackingConnection={
          terminalStatuses.has(order.status) ||
          !appIsActive ||
          connectionState === "offline"
            ? "disconnected"
            : trackingConnection
        }
        onClose={close}
        onOrderUpdated={(updated) => {
          previousLocationRef.current = null;
          setOrder(updated);
        }}
      />
      {terminalStatuses.has(order.status) && order.fiscalReceipt && (
        <View style={styles.fiscalCard}>
          <AppText variant="caption" tone="muted" style={styles.fiscalLabel}>
            {t("fiscal.receipt")}
          </AppText>
          <View style={styles.fiscalRow}>
            <AppText variant="caption" tone="muted">{t("fiscal.receiptNumber")}</AppText>
            <AppText variant="body">{order.fiscalReceipt.receiptReference}</AppText>
          </View>
          <View style={styles.fiscalRow}>
            <AppText variant="caption" tone="muted">{t("fiscal.transactionId")}</AppText>
            <AppText variant="body">{order.fiscalReceipt.receiptReference}</AppText>
          </View>
          <View style={styles.fiscalRow}>
            <AppText variant="caption" tone="muted">{t("fiscal.stateDuty")}</AppText>
            <AppText variant="body">
              {order.fiscalReceipt.stateDutyFeeAmd} ֏
              {order.fiscalReceipt.ehdmIssued ? ` · ${t("fiscal.cardDuty")}` : ""}
            </AppText>
          </View>
          {order.fiscalReceipt.qrData ? (
            <View style={styles.fiscalQr}>
              <QRCode value={order.fiscalReceipt.qrData} size={180} />
              <AppText variant="caption" tone="muted" style={styles.fiscalQrLabel}>
                {t("fiscal.qrCode")}
              </AppText>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  skeletonScreen: { flex: 1, backgroundColor: tokens.colors.background },
  skeletonSheet: { padding: 20, gap: 14 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.xl,
    backgroundColor: tokens.colors.background,
  },
  errorText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.label.fontSize,
    textAlign: "center",
  },
  backButton: {
    minHeight: 52,
    marginTop: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.lg,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blue,
  },
  backButtonText: {
    color: tokens.colors.onPrimary,
    fontWeight: "600",
    fontSize: tokens.typography.label.fontSize,
  },
  fiscalCard: {
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.divider,
    borderRadius: tokens.radii.card,
    padding: tokens.spacing.md,
    margin: tokens.spacing.screen,
    marginTop: tokens.spacing.lg,
    gap: tokens.spacing.sm,
  },
  fiscalLabel: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  fiscalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: tokens.spacing.md,
  },
  fiscalQr: {
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  fiscalQrLabel: {
    fontSize: 11,
    textAlign: "center",
  },
});
