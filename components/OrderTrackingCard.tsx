import {
  AppText as Text,
  DangerButton,
  Dialog,
  PrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Image, Linking, PanResponder, ScrollView, StyleSheet, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { VonixMap } from "@/components/map/VonixMap";
import { VonixRoute } from "@/components/map/VonixRoute";
import { DriverStaleBadge } from "@/components/DriverStaleBadge";
import { OrderStatusIcon, isCompletedStatus } from "@/components/OrderStatusIcon";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import {
  canCancelFoodOrder,
  cancelFoodOrder,
  FOOD_ORDER_CANCELLATION_WINDOW_MS,
  getFoodOrderCancellationPreview,
  foodOrderStatusTranslationKey,
  foodOrderTimelineTranslationKey,
  type FoodOrder,
} from "@/services/foodOrders";
import type { TrackingConnectionState } from "@/services/trackingSocket";
import type { Coordinate } from "@/type";
import {
  distanceToRouteMeters,
  requestOSRMRoute,
  type OSRMRoute,
} from "@/services/mapRouting";
import {
  resolveOrderProgressVisual,
  type OrderProgressStatus,
  type OrderServiceType,
} from "@/services/orderProgressState";
import { bearingAlongRoute } from "@/services/vehicleMotion";

const PREP_ESTIMATE_MINUTES = 15;
const TRACKING_STAGES = [
  "food.timeline.placed",
  "food.timeline.preparing",
  "food.timeline.toStore",
  "food.timeline.collecting",
  "food.timeline.enRoute",
  "food.timeline.delivered",
] as const;
const DIRECT_TRACKING_STAGES = [
  "food.timeline.placed",
  "food.timeline.driverAssigned",
  "food.timeline.toPickup",
  "food.timeline.collecting",
  "food.timeline.enRoute",
  "food.timeline.delivered",
] as const;
const RIDE_TRACKING_STAGES = [
  "food.timeline.ridePlaced",
  "food.timeline.rideAssigned",
  "food.timeline.rideToPickup",
  "food.timeline.rideArrived",
  "food.timeline.rideStarted",
  "food.timeline.rideCompleted",
] as const;
const receiptLabelKeys: Record<string, string> = {
  Items: "food.itemsSubtotal",
  Delivery: "food.deliveryFee",
  "Service fee": "food.serviceFee",
  Waiting: "food.waitingFee",
  "Delivery fare": "food.deliveryFare",
  Rounding: "food.roundingAdjustment",
};
const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

function timelineIcon(
  serviceType: FoodOrder["serviceType"],
  stage: number,
  storeCategory: FoodOrder["storeCategory"],
): React.ComponentProps<typeof Ionicons>["name"] {
  const mappedService: OrderServiceType =
    serviceType === "taxi"
      ? "ride"
      : serviceType === "moped"
        ? "moped"
        : serviceType === "cargo"
          ? "cargo"
          : storeCategory === "pharmacy"
            ? "pharmacy"
            : storeCategory === "grocery"
              ? "grocery"
              : storeCategory === "shop" || storeCategory === "beauty"
                ? "retail"
                : "restaurant";

  const mappedStatus: OrderProgressStatus =
    stage === 0
      ? "searching"
      : stage === 1
        ? "preparing"
        : stage === 2
          ? "picking"
          : stage === 3
            ? "packed"
            : stage === 4
              ? "on_the_way"
              : "arrived";

  return resolveOrderProgressVisual(mappedService, mappedStatus).icon;
}

export function OrderTrackingCard({
  order,
  trackingConnection,
  courierStale = false,
  onClose,
  onOrderUpdated,
}: {
  order: FoodOrder;
  trackingConnection: TrackingConnectionState;
  /** True when courier telemetry has been quiet >45s — the pin keeps showing
   *  the last known position until the backend's 5-minute re-dispatch. */
  courierStale?: boolean;
  onClose: () => void;
  onOrderUpdated: (order: FoodOrder) => void;
}) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const router = useRouter();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const palette = {
    surface: tokens.colors.background,
    card: tokens.colors.surface,
    text: tokens.colors.text,
    muted: tokens.colors.muted,
    border: tokens.colors.border,
    blue: tokens.colors.blue,
    blueText: tokens.colors.blue,
    blueSoft: tokens.colors.primarySoft,
    control: tokens.colors.surface,
  };
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const cameraRef = useRef<CameraRef>(null);
  const autoFollowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const courierLocationRef = useRef(order.courierLocation);
  const rerouteInFlightRef = useRef(false);
  const rerouteControllerRef = useRef<AbortController | null>(null);
  const collapsedHeight = Math.min(
    windowHeight * 0.42,
    Math.max(windowHeight * 0.34, 300),
  );
  const summaryRows = (order.items?.length ?? 0) +
    (order.receiptLines?.length ?? 0);
  const desiredExpandedHeight =
    470 +
    summaryRows * 34 +
    (order.courierProfile ? 76 : 0) +
    (order.trackingMessage ? 24 : 0);
  const expandedHeight = Math.max(
    collapsedHeight,
    Math.min(
      desiredExpandedHeight,
      windowHeight * 0.78,
      windowHeight - insets.top - 96,
    ),
  );
  const [sheetHeight] = useState(() => new Animated.Value(collapsedHeight));
  const [expanded, setExpanded] = useState(false);
  const [clock, setClock] = useState(0);
  const [prepStartedAt, setPrepStartedAt] = useState<number | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [dialog, setDialog] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm?: () => void;
  } | null>(null);
  const cancelActionInFlight = useRef(false);
  const [autoFollow, setAutoFollow] = useState(true);
  const [mapZoom, setMapZoom] = useState(16);
  const [courierRoute, setCourierRoute] = useState<{
    orderId: string;
    destination: Coordinate;
    route: OSRMRoute;
  } | null>(null);
  const locations = useMemo(
    () =>
      [order.pickupLocation, order.courierLocation, order.dropoffLocation].filter(
        (point): point is Coordinate => !!point,
      ),
    [order.courierLocation, order.dropoffLocation, order.pickupLocation],
  );
  const stage = Math.max(
    0,
    Math.min(5, order.trackingStage ?? fallbackStage(order.status)),
  );
  const [timelineProgress] = useState(() => new Animated.Value(stage));
  const timelineStages =
    order.serviceType === "taxi"
      ? RIDE_TRACKING_STAGES
      : order.serviceType
        ? DIRECT_TRACKING_STAGES
        : TRACKING_STAGES;
  const timelineWidth = Math.max(windowWidth - 72, timelineStages.length * 78);
  const timelineInset = 8 + (timelineWidth - 16) / timelineStages.length / 2;
  const trackingLabel =
    order.status === "cancelled" || order.status === "failed"
      ? t(foodOrderStatusTranslationKey(order.status, order.storeCategory))
      : t(
          (!order.serviceType
            ? foodOrderTimelineTranslationKey(stage, order.storeCategory)
            : undefined) ?? timelineStages[stage],
        );
  const hasMerchant =
    order.storeCategory !== undefined ||
    order.merchantPhone !== undefined ||
    order.merchantImageUrl !== undefined;

  useEffect(() => {
    const animation = Animated.timing(timelineProgress, {
      toValue: stage,
      duration: 650,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [stage, timelineProgress]);
  const etaMinutes = order.status === "delivering" && order.etaAt
    ? Math.max(0, Math.ceil((Date.parse(order.etaAt) - clock) / 60_000))
    : null;
  /** Courier is moving but the server has not issued an etaAt yet — show a
   * truthful "ETA updating" label instead of inventing a number. */
  const etaUpdating =
    etaMinutes === null && order.status === "delivering";
  const canCancel = clock > 0 && canCancelFoodOrder(order, clock);
  const routeDestination =
    stage >= 3 ? order.dropoffLocation : order.pickupLocation;
  const courierLatitude = order.courierLocation?.lat;
  const courierLongitude = order.courierLocation?.lng;
  const destinationLatitude = routeDestination?.lat;
  const destinationLongitude = routeDestination?.lng;
  const pickupLatitude = order.pickupLocation?.lat;
  const pickupLongitude = order.pickupLocation?.lng;
  const isCourierEnRoute =
    stage >= 2 &&
    stage < 5 &&
    courierLatitude !== undefined &&
    courierLongitude !== undefined;

  useEffect(() => {
    if (stage === 1) {
      setPrepStartedAt((current) => current ?? Date.now());
    } else {
      setPrepStartedAt(null);
    }
  }, [stage]);

  const prepElapsedMinutes =
    prepStartedAt === null || clock === 0
      ? null
      : Math.max(
          0,
          Math.floor((clock - prepStartedAt) / 60_000),
        );
  const prepProgress =
    prepElapsedMinutes === null
      ? 0
      : Math.min(1, prepElapsedMinutes / PREP_ESTIMATE_MINUTES);

  useEffect(() => {
    courierLocationRef.current = order.courierLocation;
  }, [courierLatitude, courierLongitude, order.courierLocation]);

  const pauseAutoFollow = () => {
    setAutoFollow(false);
    if (autoFollowTimerRef.current) clearTimeout(autoFollowTimerRef.current);
    autoFollowTimerRef.current = setTimeout(() => {
      setAutoFollow(true);
      setMapZoom(16);
    }, 10_000);
  };

  useEffect(() => {
    if (destinationLatitude === undefined || destinationLongitude === undefined) {
      return;
    }
    const origin =
      courierLocationRef.current ??
      (pickupLatitude !== undefined && pickupLongitude !== undefined
        ? { lat: pickupLatitude, lng: pickupLongitude }
        : undefined);
    if (!origin) return;
    rerouteControllerRef.current?.abort();
    rerouteControllerRef.current = null;
    rerouteInFlightRef.current = false;
    const destination = { lat: destinationLatitude, lng: destinationLongitude };
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void requestOSRMRoute(
        order.serviceType === "taxi"
          ? "taxi"
          : order.serviceType === "cargo"
            ? "cargo"
            : "moped",
        origin,
        destination,
        controller.signal,
      )
        .then((route) => {
          if (route) {
            const next = { orderId: order.id, destination, route };
            setCourierRoute(next);
          }
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.warn("Could not refresh courier route on the customer tracking map.", cause);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    order.id,
    order.status,
    order.serviceType,
    pickupLatitude,
    pickupLongitude,
    destinationLatitude,
    destinationLongitude,
  ]);
  useEffect(() => {
    if (
      !courierRoute ||
      courierRoute.orderId !== order.id ||
      courierRoute.destination.lat !== destinationLatitude ||
      courierRoute.destination.lng !== destinationLongitude ||
      courierLatitude === undefined ||
      courierLongitude === undefined ||
      distanceToRouteMeters(courierRoute.route.coordinates, {
        lat: courierLatitude,
        lng: courierLongitude,
      }) <= 50 ||
      rerouteInFlightRef.current
    ) {
      return;
    }

    const origin = { lat: courierLatitude, lng: courierLongitude };
    const destination = courierRoute.destination;
    const controller = new AbortController();
    rerouteControllerRef.current = controller;
    rerouteInFlightRef.current = true;
    void requestOSRMRoute(
      order.serviceType === "taxi"
        ? "taxi"
        : order.serviceType === "cargo"
          ? "cargo"
          : "moped",
      origin,
      destination,
      controller.signal,
    )
      .then((route) => {
        if (route && !controller.signal.aborted) {
          setCourierRoute({ orderId: order.id, destination, route });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          console.warn("Could not reroute the courier on the customer tracking map.", cause);
        }
      })
      .finally(() => {
        if (rerouteControllerRef.current === controller) {
          rerouteControllerRef.current = null;
          rerouteInFlightRef.current = false;
        }
      });
  }, [
    courierLatitude,
    courierLongitude,
    courierRoute,
    destinationLatitude,
    destinationLongitude,
    order.id,
    order.serviceType,
  ]);
  useEffect(
    () => () => {
      rerouteControllerRef.current?.abort();
      rerouteControllerRef.current = null;
      rerouteInFlightRef.current = false;
    },
    [],
  );
  const activeCourierRoute =
    courierRoute &&
    courierRoute.orderId === order.id &&
    courierRoute.destination.lat === destinationLatitude &&
    courierRoute.destination.lng === destinationLongitude
      ? courierRoute.route
      : null;

  // Prefer the OSRM polyline bearing over raw GPS heading: road-aligned
  // headings stay forward-locked and ignore off-road jitter.
  const courierHeadingDeg = useMemo(
    () =>
      bearingAlongRoute(
        order.courierLocation ?? null,
        activeCourierRoute?.coordinates ?? [],
      ) ??
      order.courierHeadingDeg ??
      0,
    [
      activeCourierRoute,
      order.courierHeadingDeg,
      order.courierLocation,
    ],
  );

  const confirmCancel = () => {
    if (cancelActionInFlight.current) return;
    cancelActionInFlight.current = true;
    setCanceling(true);
    void getFoodOrderCancellationPreview(order.id)
      .then(({ cancellationFeeAmd }) => {
        const message = cancellationFeeAmd > 0
          ? t("food.cancelOrderFeeConfirm").replace(
              "{amount}",
              new Intl.NumberFormat("hy-AM", {
                style: "currency",
                currency: "AMD",
                maximumFractionDigits: 0,
              }).format(cancellationFeeAmd),
            )
          : t("food.cancelOrderConfirm");
        setDialog({
          title: t("food.cancelOrder"),
          description: message,
          confirmLabel: t("food.cancelOrder"),
          onConfirm: () => {
            if (cancelActionInFlight.current) return;
            cancelActionInFlight.current = true;
            setDialog(null);
            setCanceling(true);
            void cancelFoodOrder(order.id)
              .then(onOrderUpdated)
              .catch((cause: unknown) => {
                console.error("Could not cancel the food order.", cause);
                setDialog({
                  title: t("food.cancelOrder"),
                  description: t("food.cancelOrderFailed"),
                });
              })
              .finally(() => {
                cancelActionInFlight.current = false;
                setCanceling(false);
              });
          },
        });
      })
      .catch((cause: unknown) => {
        console.error("Could not calculate the food-order cancellation fee.", cause);
        setDialog({
          title: t("food.cancelOrder"),
          description: t("food.cancelOrderFailed"),
        });
      })
      .finally(() => {
        cancelActionInFlight.current = false;
        setCanceling(false);
      });
  };

  useEffect(() => {
    const initialTick = setTimeout(() => setClock(Date.now()), 0);
    const timer = setInterval(
      () => setClock(Date.now()),
      canCancel ? Math.min(1_000, FOOD_ORDER_CANCELLATION_WINDOW_MS) : 30_000,
    );
    return () => {
      clearTimeout(initialTick);
      clearInterval(timer);
    };
  }, [canCancel]);

  useEffect(() => {
    if (!mapReady || locations.length < 2 || isCourierEnRoute) return;
    const west = Math.min(...locations.map(({ lng }) => lng));
    const south = Math.min(...locations.map(({ lat }) => lat));
    const east = Math.max(...locations.map(({ lng }) => lng));
    const north = Math.max(...locations.map(({ lat }) => lat));
    const minSpan = 0.0002;
    cameraRef.current?.fitBounds(
      [
        east - west < minSpan ? west - minSpan / 2 : west,
        north - south < minSpan ? south - minSpan / 2 : south,
        east - west < minSpan ? east + minSpan / 2 : east,
        north - south < minSpan ? north + minSpan / 2 : north,
      ],
      {
        padding: {
          top: insets.top + 84,
          right: 70,
          bottom: (expanded ? expandedHeight : collapsedHeight) + 28,
          left: 70,
        },
        duration: 650,
        easing: "ease",
      },
    );
  }, [
    collapsedHeight,
    expanded,
    expandedHeight,
    insets.top,
    locations,
    mapReady,
    isCourierEnRoute,
    order.status,
  ]);

  useEffect(() => {
    if (
      !mapReady ||
      !autoFollow ||
      !isCourierEnRoute ||
      courierLongitude === undefined ||
      courierLatitude === undefined
    ) return;
    cameraRef.current?.easeTo({
      center: [courierLongitude, courierLatitude],
      zoom: mapZoom,
      bearing: courierHeadingDeg,
      pitch: 52,
      padding: {
        top: insets.top + 84,
        right: 48,
        bottom: (expanded ? expandedHeight : collapsedHeight) + 52,
        left: 48,
      },
      duration: 750,
      easing: "ease",
    });
  }, [
    autoFollow,
    collapsedHeight,
    courierLatitude,
    courierLongitude,
    expanded,
    expandedHeight,
    insets.top,
    isCourierEnRoute,
    mapReady,
    mapZoom,
    courierHeadingDeg,
  ]);

  useEffect(
    () => () => {
      if (autoFollowTimerRef.current) clearTimeout(autoFollowTimerRef.current);
    },
    [],
  );

  const contactCourier = async (method: "call" | "text") => {
    if (!order.courierPhone) {
      setDialog({
        title: t("food.contactCourier"),
        description: t("food.courierContactUnavailable"),
      });
      return;
    }
    try {
      await Linking.openURL(
        `${method === "call" ? "tel" : "sms"}:${order.courierPhone}`,
      );
    } catch (cause) {
      console.error(`Could not ${method} the food courier.`, cause);
      setDialog({
        title: t("food.contactCourier"),
        description: t("food.courierContactFailed"),
      });
    }
  };

  const contactMerchant = async () => {
    if (!order.merchantPhone) {
      setDialog({
        title: t("food.callMerchant"),
        description: t("food.merchantContactUnavailable"),
      });
      return;
    }
    try {
      await Linking.openURL(`tel:${order.merchantPhone}`);
    } catch (cause) {
      console.error("Could not call the order merchant.", cause);
      setDialog({
        title: t("food.callMerchant"),
        description: t("food.courierContactFailed"),
      });
    }
  };

  const contactSupport = () => {
    router.push({
      pathname: "/support",
      params: { orderId: order.id },
    });
  };

  useEffect(() => {
    const nextHeight = expanded ? expandedHeight : collapsedHeight;
    sheetHeight.setValue(nextHeight);
  }, [collapsedHeight, expanded, expandedHeight, sheetHeight]);

  const panResponder = useMemo(
    () => {
      const startHeight = expanded ? expandedHeight : collapsedHeight;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          sheetHeight.setValue(
            Math.min(
              expandedHeight,
              Math.max(collapsedHeight, startHeight - gesture.dy),
            ),
          );
        },
        onPanResponderRelease: (_event, gesture) => {
          const midpoint = (collapsedHeight + expandedHeight) / 2;
          const nextExpanded =
            gesture.vy < -0.45 ||
            (Math.abs(gesture.vy) <= 0.45 &&
              startHeight - gesture.dy > midpoint);
          setExpanded(nextExpanded);
        },
        onPanResponderTerminate: () => setExpanded(false),
      });
    },
    [collapsedHeight, expanded, expandedHeight, sheetHeight],
  );

  const recenter = () => {
    if (isCourierEnRoute && order.courierLocation) {
      if (autoFollowTimerRef.current) clearTimeout(autoFollowTimerRef.current);
      setAutoFollow(true);
      setMapZoom(16);
      cameraRef.current?.easeTo({
        center: [order.courierLocation.lng, order.courierLocation.lat],
        zoom: 16,
        bearing: courierHeadingDeg,
        pitch: 52,
        padding: {
          top: insets.top + 84,
          right: 48,
          bottom: (expanded ? expandedHeight : collapsedHeight) + 52,
          left: 48,
        },
        duration: 500,
        easing: "ease",
      });
      return;
    }
    if (!locations.length) return;
    const points = locations;
    if (points.length === 1) {
      cameraRef.current?.easeTo({
        center: [points[0].lng, points[0].lat],
        zoom: 16.5,
        duration: 450,
        easing: "ease",
      });
      return;
    }
    const west = Math.min(...points.map(({ lng }) => lng));
    const south = Math.min(...points.map(({ lat }) => lat));
    const east = Math.max(...points.map(({ lng }) => lng));
    const north = Math.max(...points.map(({ lat }) => lat));
    cameraRef.current?.fitBounds(
      [west, south, east, north],
      {
        padding: {
          top: insets.top + 80,
          right: 70,
          bottom: (expanded ? expandedHeight : collapsedHeight) + 28,
          left: 70,
        },
        duration: 550,
        easing: "ease",
      },
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.surface }]}>
      <VonixMap
        cameraRef={cameraRef}
        darkMode={darkMode}
        initialCenter={order.courierLocation ?? order.pickupLocation ?? undefined}
        initialZoom={isCourierEnRoute ? 16 : 14.5}
        initialPitch={isCourierEnRoute ? 52 : 0}
        onRegionIsChanging={(event) => {
          if (event.nativeEvent.userInteraction) pauseAutoFollow();
        }}
        onDidFinishRenderingMapFully={() => setMapReady(true)}
        style={StyleSheet.absoluteFill}
      >
        {order.pickupLocation ? (
          <Smooth3DVehicleMarker
            category={
              order.serviceType
                ? order.serviceType === "taxi"
                  ? "home"
                  : "package"
                : "restaurant"
            }
            coordinate={order.pickupLocation}
            title={t(
              order.serviceType
                ? "food.timeline.pickupPin"
                : "food.timeline.storePin",
            )}
            description={order.restaurantName}
            deadReckoning={false}
          />
        ) : null}
        {activeCourierRoute ? (
          <VonixRoute
            id={`customer-courier-${order.id}`}
            coordinates={activeCourierRoute.coordinates}
            color={tokens.colors.blue}
          />
        ) : null}
        {order.courierLocation ? (
          <Smooth3DVehicleMarker
            category={
              order.serviceType === "taxi"
                ? "car"
                : order.serviceType === "cargo"
                  ? "cargo"
                  : "moped"
            }
            coordinate={order.courierLocation}
            title={t("food.timeline.courierPin")}
            description={t(
              foodOrderStatusTranslationKey(order.status, order.storeCategory),
            )}
            heading={courierHeadingDeg}
            interpolationMs={2_500}
            deadReckoning={false}
          />
        ) : null}
        {order.dropoffLocation ? (
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={order.dropoffLocation}
            title={t("food.timeline.dropoffPin")}
            description={order.deliveryAddress}
            deadReckoning={false}
          />
        ) : null}
      </VonixMap>
      {courierStale ? (
        <View style={styles.staleBadgeWrap} pointerEvents="none">
          <DriverStaleBadge dark={darkMode} />
        </View>
      ) : null}
      <TouchableOpacity
        accessibilityLabel={t("food.closeOrders")}
        accessibilityRole="button"
        onPress={onClose}
        style={[
          styles.mapCloseButton,
          {
            top: insets.top + 8,
            backgroundColor: palette.control,
            borderColor: palette.border,
          },
        ]}
      >
        <Ionicons name="close" size={21} color={palette.text} />
      </TouchableOpacity>
      <View style={[styles.mapControls, { top: insets.top + 64 }]}>
        <TouchableOpacity
          accessibilityLabel={t("food.zoomIn")}
          accessibilityRole="button"
          onPress={() => {
            pauseAutoFollow();
            setMapZoom((zoom) => Math.min(19, zoom + 1));
            cameraRef.current?.zoomTo(Math.min(19, mapZoom + 1), { duration: 250 });
          }}
          style={[
            styles.controlButton,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Ionicons name="add" size={20} color={palette.text} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityLabel={t("food.zoomOut")}
          accessibilityRole="button"
          onPress={() => {
            pauseAutoFollow();
            setMapZoom((zoom) => Math.max(12, zoom - 1));
            cameraRef.current?.zoomTo(Math.max(12, mapZoom - 1), { duration: 250 });
          }}
          style={[
            styles.controlButton,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Ionicons name="remove" size={20} color={palette.text} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityLabel={t("food.recenterMap")}
          accessibilityRole="button"
          onPress={recenter}
          style={[
            styles.controlButton,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <Ionicons name="locate" size={18} color={palette.blue} />
        </TouchableOpacity>
      </View>

      <Animated.View
        style={[
          styles.sheet,
          {
            height: sheetHeight,
            paddingBottom: insets.bottom + 12,
            backgroundColor: palette.surface,
            borderColor: palette.border,
          },
        ]}
      >
        <View {...panResponder.panHandlers} style={styles.dragHandleArea}>
          <View style={styles.dragHandle} />
        </View>
        {hasMerchant ? <View
          style={[
            styles.merchantHeader,
            { backgroundColor: palette.card, borderColor: palette.border },
          ]}
        >
          <View
            style={[
              styles.merchantLogo,
              { backgroundColor: palette.blueSoft, borderColor: palette.border },
            ]}
          >
            {order.merchantImageUrl ? (
              <Image
                source={{ uri: order.merchantImageUrl }}
                style={styles.merchantLogoImage}
                resizeMode="cover"
              />
            ) : (
              <Ionicons
                name={
                  order.storeCategory === "pharmacy"
                    ? "medkit-outline"
                    : order.storeCategory === "grocery"
                      ? "basket-outline"
                      : order.storeCategory === "beauty"
                        ? "sparkles-outline"
                        : order.storeCategory === "shop"
                          ? "bag-outline"
                          : "restaurant-outline"
                }
                size={22}
                color={palette.blue}
              />
            )}
          </View>
          <View style={styles.merchantHeaderCopy}>
            <Text numberOfLines={2} style={[styles.merchantName, { color: palette.text }]}>
              {order.restaurantName}
            </Text>
            {trackingConnection === "connected" ? (
              <View style={styles.liveIndicator}>
                <View style={styles.liveDot} />
                <Text style={styles.liveLabel}>LIVE</Text>
              </View>
            ) : null}
          </View>
        </View> : null}
        <View style={styles.sheetTitleRow}>
          <View style={styles.sheetTitleCopy}>
            <View style={styles.sheetStatusRow}>
              <OrderStatusIcon
                orderType={order.serviceType ? `ride_` : order.storeCategory ?? "food_delivery"}
                status={order.status}
                color={palette.blue}
                active={!isCompletedStatus(order.status)}
                size={17}
              />
              <Text numberOfLines={2} style={[styles.sheetTitle, { color: palette.text }]}>
                {trackingLabel}
              </Text>
            </View>
            <Text style={[styles.sheetSubtitle, { color: palette.muted }]}>
              {order.deliveryAddress}
            </Text>
            <Text style={[styles.orderReference, { color: palette.muted }]}>
              {t("food.orderId")} #{order.orderNumber ?? order.id.replace(/[^0-9]/g, "").slice(-8)}
            </Text>
          </View>
          {etaMinutes !== null ? (
            <View style={[styles.etaBadge, { backgroundColor: palette.blueSoft }]}>
              <Ionicons name="time-outline" size={15} color={palette.blue} />
              <Text style={[styles.etaText, { color: palette.blueText }]}>
                {etaMinutes} min
              </Text>
            </View>
          ) : etaUpdating ? (
            <View style={[styles.etaBadge, { backgroundColor: palette.blueSoft }]}>
              <ActivityIndicator size="small" color={palette.blue} />
              <Text style={[styles.etaText, { color: palette.blueText }]}>
                {t("food.etaUpdating")}
              </Text>
            </View>
          ) : null}
          <TouchableOpacity
            accessibilityLabel={t("food.yourOrder")}
            accessibilityRole="button"
            onPress={() => setExpanded((value) => !value)}
            style={[
              styles.expandButton,
              { backgroundColor: palette.blueSoft, borderColor: palette.border },
            ]}
          >
            <Ionicons
              name={expanded ? "chevron-down" : "chevron-up"}
              size={18}
              color={palette.blue}
            />
          </TouchableOpacity>
        </View>
        {stage === 1 && prepElapsedMinutes !== null ? (
          <View style={styles.prepRow}>
            <View
              style={[
                styles.prepTrack,
                { backgroundColor: palette.border },
              ]}
            >
              <View
                style={[
                  styles.prepFill,
                  {
                    backgroundColor: palette.blue,
                    width: `${Math.round(prepProgress * 100)}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.prepText, { color: palette.muted }]}>
              {t("food.prepElapsed").replace(
                "{minutes}",
                String(prepElapsedMinutes),
              )}
            </Text>
          </View>
        ) : null}
        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.sheetContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {order.trackingMessage ? (
            <Text style={[styles.trackingMessage, { color: palette.blueText }]}>
              {order.trackingMessage}
            </Text>
          ) : null}
          {order.isOnHold && !["cancelled", "delivered", "failed"].includes(order.status) ? (
            <View style={[styles.holdNotice, { backgroundColor: palette.blueSoft, borderColor: palette.border }]}>
              <Ionicons name="pause-circle-outline" size={18} color={palette.blue} />
              <Text style={[styles.holdNoticeText, { color: palette.blue }]}>
                {t("food.orderOnHold")}
              </Text>
            </View>
          ) : null}
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            style={styles.timelineScroller}
          >
            <View style={[styles.timeline, { width: timelineWidth, backgroundColor: palette.card, borderColor: palette.border }]}>
              <View
                pointerEvents="none"
                style={[
                  styles.timelineTrack,
                  { left: timelineInset, right: timelineInset, backgroundColor: palette.border },
                ]}
              >
                <Animated.View
                  style={[
                    styles.timelineProgress,
                    {
                      backgroundColor: palette.blue,
                      width: timelineProgress.interpolate({
                        inputRange: [0, timelineStages.length - 1],
                        outputRange: ["0%", "100%"],
                      }),
                    },
                  ]}
                />
              </View>
              {timelineStages.map((label, index) => {
                const complete = index < stage;
                const current = index === stage;
                return (
                  <View key={label} style={styles.timelineStep}>
                    <View
                      style={[
                        styles.timelineDot,
                        { backgroundColor: palette.card, borderColor: palette.border },
                        (complete || current) && styles.timelineDotActive,
                      ]}
                    >
                      <Ionicons
                        name={complete
                          ? "checkmark"
                          : timelineIcon(order.serviceType, index, order.storeCategory)}
                        size={11}
                        color={complete || current ? tokens.colors.onPrimary : palette.muted}
                      />
                    </View>
                    <Text
                      style={[
                        styles.timelineLabel,
                        { color: palette.muted },
                        (complete || current) && { color: palette.text, fontWeight: "700" },
                      ]}
                      numberOfLines={2}
                    >
                      {t(
                        !order.serviceType
                          ? foodOrderTimelineTranslationKey(index, order.storeCategory) ?? label
                          : label,
                      )}
                    </Text>
                    {current && etaMinutes !== null ? (
                      <Text style={[styles.timelineEta, { color: palette.blueText }]}>
                        {t("food.etaMinutes").replace("{minutes}", String(etaMinutes))}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </ScrollView>

          {order.courierProfile ? (
            <View
              style={[
                styles.courierCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              <View style={[styles.courierAvatar, { backgroundColor: palette.blueSoft }]}>
                <Ionicons name="person" size={20} color={palette.blue} />
              </View>
              <View style={styles.courierDetails}>
                <Text style={[styles.courierName, { color: palette.text }]}>
                  {order.courierProfile.fullName}
                </Text>
                <View style={styles.courierMeta}>
                  {Number.isFinite(order.courierProfile.rating) &&
                  order.courierProfile.rating > 0 ? (
                    <>
                      <Ionicons name="star" size={13} color={tokens.colors.warning} />
                      <Text style={[styles.courierMetaText, { color: palette.muted }]}>
                        {order.courierProfile.rating.toFixed(1)}
                      </Text>
                    </>
                  ) : null}
                  {order.courierProfile.vehicleType ? (
                    <Text style={[styles.courierMetaText, { color: palette.muted }]}>
                      {order.courierProfile.vehicleType.replaceAll("_", " ")}
                    </Text>
                  ) : null}
                </View>
                {order.courierProfile.vehicleRegistration ? (
                  <Text style={[styles.courierRegistration, { color: palette.muted }]}>
                    {order.courierProfile.vehicleRegistration}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          {order.items?.length || order.receiptLines?.length || order.serviceType ? (
            <View
              style={[
                styles.receiptCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              <View
                style={[
                  styles.receiptHeading,
                  { borderBottomColor: palette.border },
                ]}
              >
                <Text style={[styles.receiptTitle, { color: palette.text }]}>
                  {t("food.yourOrder")}
                </Text>
                <Text style={[styles.receiptTitle, { color: palette.text }]}>
                  {formatAmd(order.totalAmd)}
                </Text>
              </View>
              {order.items?.map((item, index) => {
                return (
                <View key={`${item.name}-${index}`} style={styles.receiptRow}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={[
                        styles.receiptItem,
                        {
                          color:
                            item.availability === "OUT_OF_STOCK"
                              ? palette.muted
                              : palette.text,
                          textDecorationLine:
                            item.availability === "OUT_OF_STOCK"
                              ? "line-through"
                              : "none",
                        },
                      ]}
                    >
                      {item.quantity} × {item.name}
                    </Text>
                    {item.availability === "OUT_OF_STOCK" ? (
                      <Text style={[styles.receiptItem, { color: tokens.colors.danger }]}>
                        {t("food.itemOutOfStock")}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.receiptPrice, { color: palette.text }]}>
                    {formatAmd(item.quantity * item.unitPriceAmd)}
                  </Text>
                </View>
                );
              })}
              {order.receiptLines?.map((line, index) => (
                <View key={`${line.label}-${index}`} style={styles.receiptRow}>
                  <Text style={[styles.receiptItem, { color: palette.muted }]}>
                    {receiptLabelKeys[line.label]
                      ? t(receiptLabelKeys[line.label])
                      : line.label}
                  </Text>
                  <Text style={[styles.receiptPrice, { color: palette.text }]}>
                    {formatAmd(line.amountAmd)}
                  </Text>
                </View>
              ))}
              {order.pendingRefundAmd ? (
                <Text style={[styles.receiptItem, { color: palette.muted }]}>
                  Card refund pending with payment provider · {formatAmd(order.pendingRefundAmd)}
                </Text>
              ) : null}
              {!order.receiptLines?.length && !order.items?.length && order.serviceType ? (
                <View style={styles.receiptRow}>
                  <Text style={[styles.receiptItem, { color: palette.muted }]}>
                    {t(
                      order.serviceType === "cargo"
                        ? "service.cargo"
                        : "service.moped",
                    )}
                  </Text>
                  <Text style={[styles.receiptPrice, { color: palette.text }]}>
                    {formatAmd(order.totalAmd)}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {order.fiscalReceipt ? (
            <View
              style={[
                styles.receiptCard,
                { backgroundColor: palette.card, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.receiptTitle, { color: palette.text }]}>
                {t("fiscal.internalSummary")}
              </Text>
              <Text style={[styles.receiptItem, { color: palette.muted }]}>
                {order.fiscalReceipt.receiptReference}
              </Text>
              <Text style={[styles.receiptItem, { color: palette.muted }]}>
                {t("fiscal.dutyOnCommission")}: {formatAmd(order.fiscalReceipt.stateDutyFeeAmd)}
              </Text>
              {order.fiscalReceipt.kind === "CASH_SUMMARY" ? (
                <Text style={[styles.receiptItem, { color: palette.muted }]}>
                  {t("fiscal.cashDriverNotice")}
                </Text>
              ) : null}
            </View>
          ) : null}

          {hasMerchant ? (
            order.merchantPhone ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => void contactMerchant()}
                style={[styles.merchantCallButton, { backgroundColor: palette.blue }]}
              >
                <Ionicons name="call-outline" size={17} color={tokens.colors.onPrimary} />
                <Text style={styles.contactButtonText}>{t("food.callMerchant")}</Text>
              </TouchableOpacity>
            ) : (
              <Text style={[styles.contactUnavailable, { color: palette.muted }]}>
                {t("food.merchantContactUnavailable")}
              </Text>
            )
          ) : null}
          {!["delivered", "cancelled", "failed"].includes(order.status) &&
          (order.courierPhone || order.courierProfile) ? (
            <View style={styles.contactRow}>
              {order.courierPhone ? (
                <>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void contactCourier("call")}
                    style={[styles.contactButton, { backgroundColor: palette.blue }]}
                  >
                    <Ionicons name="call-outline" size={17} color={tokens.colors.onPrimary} />
                    <Text style={styles.contactButtonText}>{t("food.callCourier")}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void contactCourier("text")}
                    style={[
                      styles.contactButton,
                      { backgroundColor: palette.blueSoft, borderColor: palette.border },
                    ]}
                  >
                    <Ionicons name="chatbubble-outline" size={17} color={palette.blue} />
                    <Text style={[styles.contactButtonText, { color: palette.blue }]}>
                      {t("food.textCourier")}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={[styles.contactUnavailable, { color: palette.muted }]}>
                  {t("food.courierContactUnavailable")}
                </Text>
              )}
            </View>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              router.push(
                `/trip-chat?orderId=${encodeURIComponent(order.id)}` as never,
              );
            }}
            style={[
              styles.supportButton,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={palette.blue} />
            <Text style={[styles.supportButtonText, { color: palette.blue }]}>
              {t("tripChat.title")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => void contactSupport()}
            style={[
              styles.supportButton,
              { backgroundColor: palette.card, borderColor: palette.border },
            ]}
          >
            <Ionicons name="help-circle-outline" size={17} color={palette.blue} />
            <Text style={[styles.supportButtonText, { color: palette.blue }]}>
              {t("account.contact")}
            </Text>
          </TouchableOpacity>
        </ScrollView>
        {canCancel ? (
          <View style={[styles.orderActions, { borderTopColor: palette.border, backgroundColor: palette.surface }]}>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={canceling}
              onPress={confirmCancel}
              style={[styles.orderActionButton, styles.cancelActionButton]}
            >
              {canceling
                ? <ActivityIndicator color={tokens.colors.danger} size="small" />
                : <Text style={[styles.orderActionText, { color: tokens.colors.danger }]}>{t("food.cancelOrder")}</Text>}
            </TouchableOpacity>
          </View>
        ) : null}
      </Animated.View>
      <Dialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        onClose={() => {
          setDialog(null);
          if (!dialog?.onConfirm) setCanceling(false);
        }}
      >
        <View style={{ flexDirection: "row", gap: tokens.spacing.sm, marginTop: tokens.spacing.md }}>
          {dialog?.onConfirm ? (
            <>
              <SecondaryButton
                label={t("food.keepOrder")}
                onPress={() => {
                  setDialog(null);
                  setCanceling(false);
                }}
                style={{ flex: 1 }}
              />
              <DangerButton
                label={dialog.confirmLabel ?? t("food.cancelOrder")}
                onPress={dialog.onConfirm}
                style={{ flex: 1 }}
              />
            </>
          ) : (
            <PrimaryButton label={t("nav.close")} onPress={() => setDialog(null)} />
          )}
        </View>
      </Dialog>
    </View>
  );
}

function fallbackStage(status: FoodOrder["status"]): number {
  switch (status) {
    case "placed": return 0;
    case "confirmed":
    case "preparing": return 1;
    case "picked_up": return 3;
    case "delivering": return 4;
    case "delivered": return 5;
    case "cancelled":
    case "failed": return 0;
  }
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  staleBadgeWrap: {
    position: "absolute",
    top: 120,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  mapCloseButton: {
    position: "absolute",
    right: 12,
    zIndex: 21,
    elevation: 21,
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
  },
  liveIndicator: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: tokens.colors.success },
  liveLabel: { color: tokens.colors.success, fontSize: 8, fontWeight: "700", letterSpacing: 0.6 },
  mapControls: { position: "absolute", right: 13, zIndex: 3, gap: 8 },
  controlButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  contactRow: {
    flexDirection: "row",
    gap: 9,
  },
  contactButton: {
    flex: 1,
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: "transparent",
  },
  merchantCallButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
  },
  contactButtonText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  contactUnavailable: {
    fontSize: 11,
    lineHeight: 16,
  },
  supportButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
  },
  supportButtonText: { fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  sheet: {
    position: "absolute",
    zIndex: 2,
    right: 0,
    bottom: 0,
    left: 0,
    gap: tokens.spacing.sm,
    overflow: "hidden",
    paddingHorizontal: tokens.spacing.lg,
    paddingBottom: tokens.spacing.lg,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  sheetScroll: { flex: 1 },
  dragHandleArea: {
    minHeight: 27,
    alignItems: "center",
    justifyContent: "center",
    marginHorizontal: -17,
  },
  dragHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: tokens.colors.muted,
    opacity: 0.55,
  },
  merchantHeader: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
  },
  merchantLogo: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderRadius: tokens.radii.inner,
    borderWidth: 1,
  },
  merchantLogoImage: { width: "100%", height: "100%" },
  merchantHeaderCopy: { flex: 1, minWidth: 0 },
  merchantName: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  sheetTitleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  sheetTitleCopy: { flex: 1, gap: 4, minWidth: 0 },
  sheetStatusRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  expandButton: {
    width: 35,
    height: 35,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
  },
  sheetTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    fontWeight: "700",
    flexShrink: 1,
  },
  sheetSubtitle: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  orderReference: { fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight, fontWeight: "600" },
  prepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.xl,
    paddingBottom: tokens.spacing.sm,
  },
  prepTrack: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    overflow: "hidden",
  },
  prepFill: { height: "100%", borderRadius: 999 },
  prepText: { fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  etaBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blueSoft,
  },
  etaText: { color: tokens.colors.blue, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  trackingMessage: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
  },
  cancelButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.surface,
  },
  cancelButtonDisabled: { opacity: 0.65 },
  cancelButtonText: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  sheetContent: { flexGrow: 1, gap: tokens.spacing.md, paddingBottom: tokens.spacing.lg },
  timelineScroller: { flexGrow: 0 },
  timeline: {
    position: "relative",
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  timelineStep: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: 1,
  },
  timelineDot: {
    zIndex: 1,
    width: 22,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    borderWidth: 2,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  timelineDotActive: { borderColor: tokens.colors.blue, backgroundColor: tokens.colors.blue },
  timelineTrack: {
    position: "absolute",
    top: 24,
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
  },
  timelineProgress: {
    height: 3,
    borderRadius: 2,
  },
  timelineLabel: {
    minHeight: 26,
    alignSelf: "stretch",
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
    textAlign: "center",
  },
  timelineLabelActive: { color: tokens.colors.text, fontWeight: "700" },
  timelineEta: { color: tokens.colors.blue, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  holdNotice: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.button, borderWidth: 1 },
  holdNoticeText: { flex: 1, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  orderActions: { flexDirection: "row", gap: tokens.spacing.xs, paddingTop: tokens.spacing.sm, borderTopWidth: 1 },
  orderActionButton: { flex: 1, minHeight: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", paddingHorizontal: tokens.spacing.xs, borderWidth: 1, borderRadius: tokens.radii.button },
  orderActionText: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", textAlign: "center" },
  cancelActionButton: {
    backgroundColor: tokens.colors.dangerSoft,
    borderColor: tokens.colors.danger,
  },
  editItemRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7 },
  quantityButton: { width: tokens.sizes.touchTarget, height: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: tokens.radii.button },
  notesInput: { minHeight: 72, borderWidth: 1, borderRadius: tokens.radii.button, padding: tokens.spacing.md, textAlignVertical: "top", fontSize: tokens.typography.caption.fontSize },
  courierCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
  },
  courierAvatar: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
  },
  courierDetails: { flex: 1, gap: 4 },
  courierName: { fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  courierMeta: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  courierMetaText: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", textTransform: "capitalize" },
  courierRegistration: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  receiptCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  receiptHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 7,
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.border,
  },
  receiptTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  receiptItem: { flex: 1, color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  receiptPrice: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
