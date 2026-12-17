import { AppText as Text, Dialog, PrimaryButton } from "@/components/ui";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  UserLocation,
  type CameraRef,
} from "@maplibre/maplibre-react-native";
import { Animated as MapLibreAnimated } from "@maplibre/maplibre-react-native";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  selectBooking,
  bookingEtaUpdated,
  selectCargoVehicleClass,
  selectDestination,
  selectOrigin,
  selectRouteStops,
  selectQuote,
  selectService,
  setOrigin,
  setDestination,
} from "@/store/vonixSlices";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useMapLocation } from "@/hooks/useMapLocation";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { VonixMap } from "@/components/map/VonixMap";
import { VonixRoute } from "@/components/map/VonixRoute";
import { useOSRMRoute } from "@/hooks/useOSRMRoute";
import { useDriverLocation } from "@/hooks/useDriverLocation";
import { DriverStaleBadge } from "@/components/DriverStaleBadge";
import {
  cargoClassForVehicle,
  serviceTypeForOrder,
} from "@/services/orderVehicle";
import {
  finishTrackingActivity,
  formatLiveActivityPrice,
  liveActivityEtaMinutes,
  liveActivityOrderStatusForRequestStatus,
  liveActivityVehicleModel,
  requestStatusProgress,
} from "@/services/liveActivity";
import { useOrderLiveActivity } from "@/hooks/useOrderLiveActivity";
import { snapToOSRMRoad } from "@/services/mapRouting";
import { reverseGeocode } from "@/services/locationSearch";
import type { Coordinate } from "@/type";
import { getApproachZoomLevel } from "@/services/vehicleMotion";



const MapContent = ({
  backendOrderId,
  sheetVisibleHeight = 0,
  pinpoint = null,
  onMapCenterChange,
  onMapInteractionChange,
}: {
  backendOrderId?: string | null;
  sheetVisibleHeight?: number;
  pinpoint?: { focus?: Coordinate } | null;
  onMapCenterChange?: (coordinate: Coordinate) => void;
  onMapInteractionChange?: (interacting: boolean) => void;
}) => {
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const originLat = origin?.location.lat;
  const originLng = origin?.location.lng;
  const quote = useSelector(selectQuote);
  const service = useSelector(selectService);
  const booking = useSelector(selectBooking);
  const cargoVehicleClass = useSelector(selectCargoVehicleClass);
  const trackingOrderId = backendOrderId ?? booking.requestId;
  const backendTracking = useDriverLocation(trackingOrderId);
  const hasActiveDriver = Boolean(
    booking.driver &&
      booking.requestId === trackingOrderId &&
      ["driver_assigned", "en_route", "in_progress"].includes(
        booking.requestStatus ?? "",
      ),
  );
  const assignedServiceTier =
    booking.driver?.serviceTier ?? backendTracking.serviceTier;
  const trackingService = backendTracking.orderType
    ? serviceTypeForOrder(backendTracking.orderType, service)
    : assignedServiceTier
      ? assignedServiceTier === "CARGO"
        ? "cargo"
        : ["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"].includes(
              assignedServiceTier,
            )
          ? "moped"
          : "taxi"
      : service;
  const trackingCargoClass = cargoClassForVehicle(
    backendTracking.driverVehicleType,
    cargoVehicleClass,
  );
  const [selectionTarget, setSelectionTarget] = useState<"origin" | "destination">("origin");
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { location, locate } = useMapLocation();
  const insets = useSafeAreaInsets();
  const topOverlayOffset = insets.top + tokens.spacing.sm;
  const cameraRef = useRef<CameraRef>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [locationNoticeVisible, setLocationNoticeVisible] = useState(false);
  const [etaOriginState, setEtaOriginState] = useState<{
    orderId: string | null;
    driverId: string | null;
    location: Coordinate | null;
  }>({ orderId: null, driverId: null, location: null });
  const etaOrigin =
    etaOriginState.orderId === trackingOrderId &&
    etaOriginState.driverId === booking.driver?.id
      ? etaOriginState.location
      : hasActiveDriver
        ? backendTracking.routeLocation ?? booking.driverLocation
        : null;
  const [scanProgress] = useState(() => new Animated.Value(0));
  const latestDriverLocation = useRef<Coordinate | null>(null);
  const liveActivityEndedFor = useRef<string | null>(null);
  const trackedCameraOrder = useRef<string | null>(null);
  const lastApproachCameraAt = useRef(0);
  const lastViewportKey = useRef("");
  const lastRouteFitKey = useRef("");
  const centeredOnDevice = useRef(false);
  const snapSequence = useRef(0);
  const pinpointActive = pinpoint !== null;
  const pinpointCameraApplied = useRef(false);
  const prevSelectedPlaces = useRef<{
    origin?: typeof origin;
    destination?: typeof destination;
  } | null>(null);
  const dispatch = useDispatch<AppDispatch>();
  const etaUpdatedAt = useRef<{ orderId: string; durationSeconds: number } | null>(null);
  const completeStops = useMemo(
    () => stops.flatMap((stop) => stop ? [stop.location] : []),
    [stops],
  );
  const hasIncompleteStop = stops.some((stop) => stop === null);
  const osrmRoute = useOSRMRoute(
    service,
    hasIncompleteStop ? null : origin?.location ?? null,
    hasIncompleteStop ? null : destination?.location ?? null,
    completeStops,
  );
  const trackingDestination =
    booking.requestStatus === "in_progress" ? destination : origin;
  const isApproachingPickup =
    Boolean(trackingOrderId && booking.requestId === trackingOrderId) &&
    (booking.requestStatus === "driver_assigned" ||
      booking.requestStatus === "en_route");
  const trackingStops = useMemo(
    () =>
      booking.requestStatus === "in_progress"
        ? stops.flatMap((stop) => stop ? [stop.location] : [])
        : [],
    [booking.requestStatus, stops],
  );
  const driverEtaRoute = useOSRMRoute(
    trackingService,
    etaOrigin,
    trackingDestination?.location ?? null,
    trackingStops,
  );
  const liveActivityServiceLabel = useMemo(
    () =>
      booking.driver?.serviceTier === "BUSINESS"
        ? "Vonix Business"
        : booking.driver?.serviceTier === "COMFORT"
          ? "Vonix Comfort"
          : service === "moped"
            ? "Moped Express"
            : service === "cargo"
              ? "Vonix Cargo"
              : "Vonix",
    [booking.driver?.serviceTier, service],
  );
  const liveActivityOrderId =
    trackingOrderId && booking.requestId === trackingOrderId
      ? trackingOrderId
      : null;
  const { publish: publishLiveActivity, end: endLiveActivity } =
    useOrderLiveActivity({
      orderId: liveActivityOrderId,
      serviceLabel: liveActivityServiceLabel,
      serviceKind:
        service === "taxi"
          ? "ride"
          : service === "moped"
            ? "moped"
            : service === "cargo"
              ? "cargo"
              : undefined,
      active: Boolean(booking.requestStatus),
    });
  useEffect(() => {
    if (!hasActiveDriver) etaUpdatedAt.current = null;
  }, [booking.requestId, hasActiveDriver, trackingOrderId]);
  useEffect(() => {
    if (
      !trackingOrderId ||
      booking.requestId !== trackingOrderId ||
      !booking.requestStatus ||
      booking.requestStatus === "matching" ||
      booking.requestStatus === "completed" ||
      booking.requestStatus === "cancelled" ||
      booking.requestStatus === "failed" ||
      !driverEtaRoute ||
      driverEtaRoute.durationSeconds <= 0
    ) {
      return;
    }
    const remainingCachedSeconds = booking.etaAt
      ? Math.max(0, (Date.parse(booking.etaAt) - Date.now()) / 1_000)
      : null;
    const previousUpdate = etaUpdatedAt.current;
    const priorDuration =
      previousUpdate?.orderId === trackingOrderId
        ? previousUpdate.durationSeconds
        : remainingCachedSeconds;
    if (
      priorDuration !== null &&
      priorDuration !== undefined &&
      Math.abs(driverEtaRoute.durationSeconds - priorDuration) < 20
    ) {
      return;
    }
    etaUpdatedAt.current = {
      orderId: trackingOrderId,
      durationSeconds: driverEtaRoute.durationSeconds,
    };
    dispatch(
      bookingEtaUpdated({
        requestId: trackingOrderId,
        etaAt: new Date(
          Date.now() + driverEtaRoute.durationSeconds * 1_000,
        ).toISOString(),
        routeDurationSeconds: driverEtaRoute.durationSeconds,
      }),
    );
  }, [
    booking.etaAt,
    booking.requestId,
    booking.requestStatus,
    dispatch,
    driverEtaRoute,
    trackingOrderId,
  ]);
  const [liveActivityTick, setLiveActivityTick] = useState(0);
  useEffect(() => {
    if (
      !liveActivityOrderId ||
      !booking.requestStatus ||
      booking.requestStatus === "completed" ||
      booking.requestStatus === "cancelled" ||
      booking.requestStatus === "failed"
    ) {
      return;
    }
    const timer = setInterval(
      () => setLiveActivityTick((tick) => tick + 1),
      30_000,
    );
    return () => clearInterval(timer);
  }, [booking.requestStatus, liveActivityOrderId]);
  useEffect(() => {
    if (!liveActivityOrderId || booking.requestId !== liveActivityOrderId) {
      return;
    }
    const status = booking.requestStatus;
    if (!status) return;
    const terminal =
      status === "completed" || status === "cancelled" || status === "failed";
    const totalDistance = quote?.distanceMeters ?? 0;
    const routeProgress =
      status === "in_progress" &&
      driverEtaRoute &&
      totalDistance > 0
        ? Math.min(
            1,
            Math.max(0, 1 - driverEtaRoute.distanceMeters / totalDistance),
          )
        : undefined;
    const etaAt =
      status !== "matching" &&
      !terminal &&
      driverEtaRoute &&
      driverEtaRoute.durationSeconds > 0
        ? new Date(
            Date.now() + driverEtaRoute.durationSeconds * 1_000,
          ).toISOString()
        : booking.etaAt ?? undefined;
    const etaMinutes = liveActivityEtaMinutes(etaAt);
    const vehicleModel = liveActivityVehicleModel(
      booking.driver?.vehicle,
      booking.driver?.serviceTier,
    );
    const finalPrice = quote
      ? formatLiveActivityPrice(quote.fareAmd)
      : undefined;
    if (terminal) {
      if (liveActivityEndedFor.current !== liveActivityOrderId) {
        liveActivityEndedFor.current = liveActivityOrderId;
        endLiveActivity(
          status,
          status === "completed"
            ? {
                orderStatus: "COMPLETED",
                progressRatio: 1,
                ...(finalPrice ? { finalPrice } : {}),
              }
            : undefined,
        );
      }
      return;
    }
    const mappedStatus = liveActivityOrderStatusForRequestStatus(status);
    if (!mappedStatus) return;
    // Real "driver has arrived" detection: driver GPS within ~80 m of pickup.
    const driverPoint =
      backendTracking.routeLocation ?? booking.driverLocation ?? null;
    const arrivedAtPickup =
      (status === "driver_assigned" || status === "en_route") &&
      driverPoint !== null &&
      origin !== null &&
      distanceMeters(driverPoint, origin.location) < 80;
    const orderStatus = arrivedAtPickup ? "ARRIVED" : mappedStatus;
    publishLiveActivity({
      orderStatus,
      progressRatio: routeProgress ?? requestStatusProgress(status),
      ...(booking.driver?.name ? { driverName: booking.driver.name } : {}),
      ...(vehicleModel ? { vehicleModel } : {}),
      ...(booking.driver?.vehicleRegistration
        ? { licensePlate: booking.driver.vehicleRegistration }
        : {}),
      ...(etaMinutes !== undefined ? { etaMinutes } : {}),
      ...(finalPrice ? { finalPrice } : {}),
      ...(driverEtaRoute?.distanceMeters !== undefined
        ? { distanceLeftMeters: driverEtaRoute.distanceMeters }
        : {}),
    });
  }, [
    backendTracking.routeLocation,
    booking.driver?.name,
    booking.driver?.serviceTier,
    booking.driver?.vehicle,
    booking.driver?.vehicleRegistration,
    booking.driverLocation,
    booking.etaAt,
    booking.requestId,
    booking.requestStatus,
    driverEtaRoute,
    endLiveActivity,
    liveActivityOrderId,
    liveActivityTick,
    origin,
    publishLiveActivity,
    quote,
  ]);
  // If the tracked order disappears from local state without a terminal
  // status event (session reset, sign-out, stale-snapshot cleanup) the
  // ActivityKit activity must not linger on the lock screen.
  const prevLiveActivityOrderId = useRef<string | null>(null);
  useEffect(() => {
    const previous = prevLiveActivityOrderId.current;
    prevLiveActivityOrderId.current = liveActivityOrderId;
    if (previous && !liveActivityOrderId) {
      void finishTrackingActivity(previous, "CANCELLED").catch(() => undefined);
    }
  }, [liveActivityOrderId]);

  const isSearchingForDriver =
    Boolean(trackingOrderId && booking.requestId === trackingOrderId) &&
    booking.requestStatus === "matching" &&
    !booking.driver;
  useEffect(() => {
    if (!isSearchingForDriver) {
      scanProgress.stopAnimation();
      scanProgress.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(scanProgress, {
          toValue: 1,
          duration: 1_600,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(scanProgress, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [isSearchingForDriver, scanProgress]);

  useEffect(() => {
    latestDriverLocation.current = hasActiveDriver
      ? backendTracking.routeLocation
      : null;
    if (!hasActiveDriver || !backendTracking.routeLocation || !trackingOrderId) {
      return;
    }
    const orderId = trackingOrderId;
    const driverId = booking.driver?.id ?? null;
    const location = backendTracking.routeLocation;
    const timer = setTimeout(() => {
      setEtaOriginState((current) =>
        current.orderId === orderId &&
        current.driverId === driverId &&
        current.location
          ? current
          : { orderId, driverId, location },
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [
    booking.driver?.id,
    hasActiveDriver,
    trackingOrderId,
    backendTracking.routeLocation,
  ]);

  useEffect(() => {
    if (!trackingOrderId || !hasActiveDriver) {
      latestDriverLocation.current = null;
      return;
    }
    const orderId = trackingOrderId;
    const timer = setInterval(() => {
      const latest = latestDriverLocation.current;
      if (latest) {
        setEtaOriginState((current) =>
          current.orderId === orderId &&
          current.driverId === booking.driver?.id &&
          current.location?.lat === latest.lat &&
          current.location.lng === latest.lng
            ? current
            : {
                orderId,
                driverId: booking.driver?.id ?? null,
                location: latest,
              },
        );
      }
    }, 8_000);
    return () => clearInterval(timer);
  }, [booking.driver?.id, hasActiveDriver, trackingOrderId]);

  useEffect(() => {
    const camera = cameraRef.current;
    if (!camera || !mapLoaded) return;
    if (isApproachingPickup || pinpointActive) return;
    if (isSearchingForDriver && origin && trackingOrderId) {
      const searchKey = `search:${trackingOrderId}`;
      if (searchKey !== lastViewportKey.current) {
        camera.easeTo({
          center: [origin.location.lng, origin.location.lat],
          zoom: 16.5,
          duration: 650,
          easing: "ease",
        });
        lastViewportKey.current = searchKey;
      }
      return;
    }
    const coordinates = [
      ...(origin ? [origin.location] : []),
      ...stops.flatMap((stop) => stop ? [stop.location] : []),
      ...(destination ? [destination.location] : []),
    ];
    const viewportKey = coordinates
      .map(({ lat, lng }) => `${lat},${lng}`)
      .join("|");
    if (viewportKey && viewportKey === lastViewportKey.current) return;
    if (coordinates.length >= 2) {
      const lngs = coordinates.map((point) => point.lng);
      const lats = coordinates.map((point) => point.lat);
      const west = Math.min(...lngs);
      const east = Math.max(...lngs);
      const south = Math.min(...lats);
      const north = Math.max(...lats);
      const minSpan = 0.0001;
      camera.fitBounds(
        [
          east - west < minSpan ? west - minSpan / 2 : west,
          north - south < minSpan ? south - minSpan / 2 : south,
          east - west < minSpan ? east + minSpan / 2 : east,
          north - south < minSpan ? north + minSpan / 2 : north,
        ],
        {
          padding: {
            top: 90,
            right: 60,
            bottom: Math.max(140, sheetVisibleHeight + 40),
            left: 60,
          },
          duration: 800,
          easing: "ease",
        },
      );
      lastViewportKey.current = viewportKey;
    } else if (origin && !destination) {
      camera.easeTo({
        center: [origin.location.lng, origin.location.lat],
        zoom: 16.5,
        duration: 650,
        easing: "ease",
      });
      lastViewportKey.current = viewportKey;
    } else if (location && !centeredOnDevice.current) {
      camera.easeTo({
        center: [location.lng, location.lat],
        zoom: 16.5,
        duration: 600,
        easing: "ease",
      });
      centeredOnDevice.current = true;
    }
  }, [
    trackingOrderId,
    destination,
    isApproachingPickup,
    isSearchingForDriver,
    location,
    mapLoaded,
    origin,
    stops,
    pinpointActive,
    sheetVisibleHeight,
  ]);

  useEffect(() => {
    if (!pinpoint) {
      pinpointCameraApplied.current = false;
      return;
    }
    if (pinpointCameraApplied.current || !mapLoaded) return;
    const point = pinpoint.focus ?? origin?.location ?? location;
    if (!point) return;
    pinpointCameraApplied.current = true;
    cameraRef.current?.easeTo({
      center: [point.lng, point.lat],
      zoom: 17,
      pitch: 0,
      duration: 650,
      easing: "ease",
    });
  }, [location, mapLoaded, origin, pinpoint]);

  useEffect(() => {
    const previous = prevSelectedPlaces.current;
    prevSelectedPlaces.current = { origin, destination };
    if (
      !mapLoaded ||
      pinpointActive ||
      isApproachingPickup ||
      isSearchingForDriver ||
      !previous
    ) {
      return;
    }
    if (origin && destination) return;
    const changed =
      (origin && origin !== previous.origin ? origin : null) ??
      (destination && destination !== previous.destination ? destination : null);
    if (!changed) return;
    cameraRef.current?.easeTo({
      center: [changed.location.lng, changed.location.lat],
      zoom: 16.6,
      duration: 700,
      easing: "ease",
    });
  }, [
    destination,
    isApproachingPickup,
    isSearchingForDriver,
    mapLoaded,
    origin,
    pinpointActive,
  ]);

  const liveDriverLocation =
    backendTracking.location ?? booking.driverLocation ?? null;
  const approachDistanceMeters =
    isApproachingPickup && liveDriverLocation && origin
      ? distanceMeters(liveDriverLocation, origin.location)
      : null;
  const approachZoom =
    approachDistanceMeters === null
      ? 14.5
      : getApproachZoomLevel(approachDistanceMeters);

  useEffect(() => {
    if (
      !isApproachingPickup ||
      !trackingOrderId ||
      !liveDriverLocation ||
      !origin ||
      !mapLoaded ||
      Date.now() - lastApproachCameraAt.current < 1_500
    ) {
      return;
    }
    const west = Math.min(liveDriverLocation.lng, origin.location.lng);
    const south = Math.min(liveDriverLocation.lat, origin.location.lat);
    const east = Math.max(liveDriverLocation.lng, origin.location.lng);
    const north = Math.max(liveDriverLocation.lat, origin.location.lat);
    const minSpan = 0.0001;
    const bounds: [number, number, number, number] = [
      east - west < minSpan ? west - minSpan / 2 : west,
      north - south < minSpan ? south - minSpan / 2 : south,
      east - west < minSpan ? east + minSpan / 2 : east,
      north - south < minSpan ? north + minSpan / 2 : north,
    ];
    cameraRef.current?.fitBounds(bounds, {
      zoom: approachZoom,
      padding: {
        top: 80,
        right: 80,
        bottom: Math.max(80, sheetVisibleHeight + 24),
        left: 80,
      },
      duration: 900,
      easing: "ease",
    });
    lastApproachCameraAt.current = Date.now();
    trackedCameraOrder.current = `${trackingOrderId}:approach`;
  }, [
    approachZoom,
    isApproachingPickup,
    liveDriverLocation,
    mapLoaded,
    origin,
    sheetVisibleHeight,
    trackingOrderId,
  ]);

  const routeCoordinates = useMemo(
    () =>
      trackingOrderId
        ? hasActiveDriver
          ? driverEtaRoute?.coordinates ?? []
          : []
        : stops.length > 0
          ? quote?.route ?? osrmRoute?.coordinates ?? []
          : osrmRoute?.coordinates ?? quote?.route ?? [],
    [
      driverEtaRoute,
      hasActiveDriver,
      osrmRoute,
      quote,
      stops,
      trackingOrderId,
    ],
  );

  useEffect(() => {
    if (
      trackingOrderId ||
      pinpointActive ||
      isApproachingPickup ||
      isSearchingForDriver ||
      !mapLoaded ||
      !origin ||
      !destination
    ) {
      return;
    }
    const placePoints: Coordinate[] = [
      origin.location,
      ...stops.flatMap((stop) => (stop ? [stop.location] : [])),
      destination.location,
    ];
    const boundsPoints =
      routeCoordinates.length > 1 ? routeCoordinates : placePoints;
    const fitKey = `${origin.location.lat},${origin.location.lng}|${
      destination.location.lat
    },${destination.location.lng}|${boundsPoints.length}`;
    if (fitKey === lastRouteFitKey.current) return;
    lastRouteFitKey.current = fitKey;
    const minSpan = 0.0001;
    const west = Math.min(...boundsPoints.map((point) => point.lng));
    const south = Math.min(...boundsPoints.map((point) => point.lat));
    const east = Math.max(...boundsPoints.map((point) => point.lng));
    const north = Math.max(...boundsPoints.map((point) => point.lat));
    const bounds: [number, number, number, number] = [
      east - west < minSpan ? west - minSpan / 2 : west,
      north - south < minSpan ? south - minSpan / 2 : south,
      east - west < minSpan ? east + minSpan / 2 : east,
      north - south < minSpan ? north + minSpan / 2 : north,
    ];
    cameraRef.current?.fitBounds(bounds, {
      padding: {
        top: 72,
        right: 56,
        bottom: Math.max(120, sheetVisibleHeight + 20),
        left: 56,
      },
      duration: 800,
      easing: "ease",
    });
  }, [
    destination,
    isApproachingPickup,
    isSearchingForDriver,
    mapLoaded,
    origin,
    pinpointActive,
    routeCoordinates,
    sheetVisibleHeight,
    stops,
    trackingOrderId,
  ]);

  useEffect(() => {
    if (
      !trackingOrderId ||
      isSearchingForDriver ||
      !liveDriverLocation ||
      !trackingDestination ||
      !mapLoaded ||
      isApproachingPickup ||
      trackedCameraOrder.current === `${trackingOrderId}:trip`
    ) {
      return;
    }
    cameraRef.current?.easeTo({
      center: [
        liveDriverLocation.lng,
        liveDriverLocation.lat,
      ],
      zoom: 16.5,
      duration: 700,
      easing: "ease",
    });
    trackedCameraOrder.current = `${trackingOrderId}:trip`;
  }, [
    trackingOrderId,
    backendTracking.location,
    isSearchingForDriver,
    isApproachingPickup,
    liveDriverLocation,
    mapLoaded,
    trackingDestination,
  ]);

  const setMapPoint = async (coordinate: { lat: number; lng: number }) => {
    if (booking.requestId || trackingOrderId || pinpointActive) return;
    const sequence = ++snapSequence.current;
    let snapped = coordinate;
    try {
      snapped = await snapToOSRMRoad(service, coordinate);
    } catch (cause) {
      console.error("Could not snap the selected map point to a road.", cause);
    }
    if (sequence !== snapSequence.current) return;
    let description: string;
    try {
      description = (await reverseGeocode(snapped, language)).description;
    } catch (cause) {
      console.warn("Could not resolve a street address for the selected map point.", cause);
      description = t("search.mapPoint");
    }
    if (sequence !== snapSequence.current) return;
    const place = {
      location: snapped,
      description,
    };
    if (selectionTarget === "origin") dispatch(setOrigin(place));
    else dispatch(setDestination(place));
  };

  return (
    <View
      style={styles.container}
      onTouchStart={() => onMapInteractionChange?.(true)}
      onTouchEnd={() => onMapInteractionChange?.(false)}
      onTouchCancel={() => onMapInteractionChange?.(false)}
    >
      <VonixMap
        cameraRef={cameraRef}
        darkMode={darkMode}
        style={StyleSheet.absoluteFill}
        onDidFinishRenderingMapFully={() => {
          setMapLoaded(true);
          if (origin || destination || !location || centeredOnDevice.current) return;
          cameraRef.current?.easeTo({
            center: [location.lng, location.lat],
            zoom: 16.5,
            duration: 600,
            easing: "ease",
          });
          centeredOnDevice.current = true;
        }}
        onPress={(coordinate) => {
          selectionHaptic();
          void setMapPoint(coordinate);
        }}
        onLongPress={(coordinate) => {
          selectionHaptic();
          void setMapPoint(coordinate);
        }}
        onRegionIsChanging={(event) => {
          if (event.nativeEvent.userInteraction) onMapInteractionChange?.(true);
          if (!pinpointActive || !event.nativeEvent.userInteraction) return;
          const [lng, lat] = event.nativeEvent.center;
          onMapCenterChange?.({ lat, lng });
        }}
        onRegionDidChange={(event) => {
          // Always clear interaction on region settle (not only for
          // userInteraction events): a pan that ends with a programmatic
          // settle must still restore the sheet, or it can get stuck hidden.
          onMapInteractionChange?.(false);
          if (!pinpointActive) return;
          const [lng, lat] = event.nativeEvent.center;
          onMapCenterChange?.({ lat, lng });
        }}
      >
        {location ? <UserLocation /> : null}
        {location ? <UserPulseMarker coordinate={location} /> : null}
        {isSearchingForDriver && origin ? (
          <MapLibreAnimated.Marker
            lngLat={[origin.location.lng, origin.location.lat]}
            anchor="center"
            accessibilityLabel="Searching around pickup location"
          >
            <View pointerEvents="none" style={styles.sonarMarker}>
              {[0, 1].map((ring) => (
                <Animated.View
                  key={ring}
                  style={[
                    styles.sonarRing,
                    {
                      opacity: scanProgress.interpolate({
                        inputRange: [0, 1],
                        outputRange: ring === 0 ? [0.42, 0] : [0.28, 0],
                      }),
                      transform: [
                        {
                          scale: scanProgress.interpolate({
                            inputRange: [0, 1],
                            outputRange: ring === 0 ? [0.3, 1.8] : [0.3, 2.4],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ))}
            </View>
          </MapLibreAnimated.Marker>
        ) : null}

        {origin ? (
          <Smooth3DVehicleMarker
            category="package"
            coordinate={origin.location}
            service={service}
            title={t("map.pickup")}
            description={origin.description}
            deadReckoning={false}
          />
        ) : null}
        {destination ? (
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={destination.location}
            title={t("map.destination")}
            description={destination.description}
            deadReckoning={false}
          />
        ) : null}
        {stops.map((stop, index) => stop ? (
          <Smooth3DVehicleMarker
            key={`route-stop-${index}`}
            category="stop"
            coordinate={stop.location}
            title={`${t("booking.stop")} ${index + 1}`}
            description={stop.description}
            deadReckoning={false}
          />
        ) : null)}
        <VonixRoute
          key={`${trackingOrderId ?? "booking"}:${booking.rematchGeneration}:${hasActiveDriver ? "active" : "inactive"}`}
          coordinates={routeCoordinates}
          color={isApproachingPickup ? tokens.colors.blue : tokens.colors.blue}
        />
        {backendTracking.chainRoutes ? (
          <>
            <VonixRoute
              id="chain-current-trip"
              coordinates={backendTracking.chainRoutes.currentTrip}
              color={tokens.colors.textMuted}
            />
            <VonixRoute
              id="chain-next-pickup"
              coordinates={backendTracking.chainRoutes.approach}
              color={tokens.colors.blue}
            />
          </>
        ) : null}
        {liveDriverLocation ? (
          <Smooth3DVehicleMarker
            coordinate={liveDriverLocation}
            service={trackingService}
            serviceTier={assignedServiceTier}
            cargoVehicleClass={trackingCargoClass}
            heading={backendTracking.heading}
            interpolationMs={16}
            title={booking.driver?.name ?? t("map.driver")}
            description={
              booking.driver?.vehicle ?? backendTracking.driverVehicleType ?? undefined
            }
            etaLabel={
              booking.driver && driverEtaRoute
                ? `${Math.max(
                    1,
                    Math.ceil(driverEtaRoute.durationSeconds / 60),
                  )} min`
                : undefined
            }
          />
        ) : null}
      </VonixMap>
      {hasActiveDriver && backendTracking.driverLocationStale ? (
        <View
          style={[styles.staleBadgeWrap, { top: topOverlayOffset + 60 }]}
          pointerEvents="none"
        >
          <DriverStaleBadge dark={darkMode} />
        </View>
      ) : null}
      {!booking.requestId && !trackingOrderId ? (
        <View
          style={[styles.selectionHint, { top: topOverlayOffset }]}
          pointerEvents="none"
        >
          <Ionicons
            name="hand-left-outline"
            size={14}
            color={tokens.colors.muted}
          />
          <Text style={styles.selectionHintText}>
            {t("map.longPressToSelect")}
          </Text>
        </View>
      ) : null}
      {!booking.requestId && !trackingOrderId ? (
        <View style={[styles.selectionSwitch, { top: topOverlayOffset }]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: selectionTarget === "origin" }}
            onPress={() => setSelectionTarget("origin")}
            style={[
              styles.selectionButton,
              selectionTarget === "origin" && styles.selectionButtonActive,
            ]}
          >
            <Ionicons
              name="car-outline"
              size={15}
              color={selectionTarget === "origin" ? tokens.colors.onPrimary : tokens.colors.text}
            />
            <Text
              style={[
                styles.selectionButtonText,
                selectionTarget === "origin" && styles.selectionButtonTextActive,
              ]}
            >
              {t("booking.pickup")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: selectionTarget === "destination" }}
            onPress={() => setSelectionTarget("destination")}
            style={[
              styles.selectionButton,
              selectionTarget === "destination" && styles.selectionButtonActive,
            ]}
          >
            <Ionicons
              name="flag-outline"
              size={15}
              color={
                selectionTarget === "destination" ? tokens.colors.onPrimary : tokens.colors.text
              }
            />
            <Text
              style={[
                styles.selectionButtonText,
                selectionTarget === "destination" &&
                  styles.selectionButtonTextActive,
              ]}
            >
              {t("booking.dropoff")}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <TouchableOpacity
        accessibilityLabel={t("map.recenter")}
        accessibilityRole="button"
        onPress={() => {
          selectionHaptic();
          // Prefer framing the whole route; fall back to live trip focus or
          // the device location when no route is drawn.
          const fitPoints =
            routeCoordinates.length > 1
              ? routeCoordinates
              : [origin?.location, destination?.location].filter(
                  (point): point is Coordinate => Boolean(point),
                );
          if (fitPoints.length > 1 && cameraRef.current) {
            const lngs = fitPoints.map((point) => point.lng);
            const lats = fitPoints.map((point) => point.lat);
            const west = Math.min(...lngs);
            const east = Math.max(...lngs);
            const south = Math.min(...lats);
            const north = Math.max(...lats);
            const minSpan = 0.0001;
            cameraRef.current.fitBounds(
              [
                east - west < minSpan ? west - minSpan / 2 : west,
                north - south < minSpan ? south - minSpan / 2 : south,
                east - west < minSpan ? east + minSpan / 2 : east,
                north - south < minSpan ? north + minSpan / 2 : north,
              ],
              {
                padding: {
                  top: 90,
                  right: 60,
                  bottom: Math.max(140, sheetVisibleHeight + 40),
                  left: 60,
                },
                duration: 700,
                easing: "ease",
              },
            );
            return;
          }
          const tripFocus =
            backendTracking.location ??
            booking.driverLocation ??
            (booking.requestStatus === "in_progress"
              ? destination?.location
              : origin?.location);
          void (tripFocus ? Promise.resolve(tripFocus) : locate())
            .then((point) => {
              if (!point) {
                setLocationNoticeVisible(true);
                return;
              }
              cameraRef.current?.easeTo({
                center: [point.lng, point.lat],
                zoom: 16.5,
                duration: 500,
                easing: "ease",
              });
            })
            .catch((cause: unknown) => {
              console.error("Could not center the map on device location.", cause);
              setLocationNoticeVisible(true);
            });
        }}
        style={[
          styles.centerButton,
          { bottom: Math.max(84, sheetVisibleHeight + 12) },
        ]}
      >
        <Ionicons name="locate-outline" size={20} color={tokens.colors.text} />
      </TouchableOpacity>
      <Dialog
        visible={locationNoticeVisible}
        title={t("map.locationUnavailable")}
        description={t("map.locationPermission")}
        onClose={() => setLocationNoticeVisible(false)}
      >
        <PrimaryButton label="OK" onPress={() => setLocationNoticeVisible(false)} />
      </Dialog>
    </View>
  );
};

function distanceMeters(from: Coordinate, to: Coordinate): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (to.lat - from.lat) * radians;
  const longitudeDelta = (to.lng - from.lng) * radians;
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(from.lat * radians) *
      Math.cos(to.lat * radians) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function UserPulseMarker({ coordinate }: { coordinate: Coordinate }) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(pulse, {
        toValue: 1,
        duration: 1800,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);
  return (
    <MapLibreAnimated.Marker
      lngLat={[coordinate.lng, coordinate.lat]}
      anchor="center"
    >
      <View pointerEvents="none" style={styles.userPulseWrap}>
        <Animated.View
          style={[
            styles.userPulseRing,
            {
              opacity: pulse.interpolate({
                inputRange: [0, 1],
                outputRange: [0.55, 0],
              }),
              transform: [
                {
                  scale: pulse.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.35, 2.4],
                  }),
                },
              ],
            },
          ]}
        />
        <View style={styles.userPulseDot} />
      </View>
    </MapLibreAnimated.Marker>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  selectionSwitch: {
    position: "absolute",
    top: tokens.spacing.md,
    left: tokens.spacing.md,
    flexDirection: "row",
    gap: tokens.spacing.xs,
    padding: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  staleBadgeWrap: {
    position: "absolute",
    top: 72,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  selectionHint: {
    position: "absolute",
    top: tokens.spacing.md,
    right: tokens.spacing.md,
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  selectionHintText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  selectionButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.input,
  },
  selectionButtonActive: { backgroundColor: tokens.colors.blue },
  selectionButtonText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  selectionButtonTextActive: { color: tokens.colors.onPrimary },
  centerButton: {
    position: "absolute",
    right: tokens.spacing.md,
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  sonarMarker: {
    width: 96,
    height: 96,
    alignItems: "center",
    justifyContent: "center",
  },
  userPulseWrap: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  userPulseRing: {
    position: "absolute",
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: "rgba(0, 102, 255, 0.75)",
    backgroundColor: "rgba(0, 102, 255, 0.12)",
  },
  userPulseDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: tokens.colors.blue,
    borderWidth: 2.5,
    borderColor: tokens.colors.onPrimary,
  },
  sonarRing: {
    position: "absolute",
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1.5,
    borderColor: "rgba(0, 102, 255, 0.55)",
    backgroundColor: "rgba(0, 102, 255, 0.06)",
  },
});

export default MapContent;
