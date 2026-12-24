import { AppText as Text, Dialog, PrimaryButton } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type NativeSyntheticEvent,
  Keyboard,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  type CameraRef,
  UserLocation,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import { useSelector } from "react-redux";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useMapLocation } from "@/hooks/useMapLocation";
import { useAppTheme } from "@/services/theme";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { VonixMap } from "@/components/map/VonixMap";
import { VonixRoute, type RouteSegment } from "@/components/map/VonixRoute";
import { RidePlacePin } from "@/components/map/RidePlacePin";
import { formatRecentAddress } from "@/services/formatRecentAddress";
import { DriverStaleBadge } from "@/components/DriverStaleBadge";
import { useOSRMRoute } from "@/hooks/useOSRMRoute";
import { useDriverLocation } from "@/hooks/useDriverLocation";
import {
  getNavigationProgress,
  snapToOSRMRoad,
} from "@/services/mapRouting";
import { bearingAlongRoute, distanceMetersBetween } from "@/services/vehicleMotion";
import {
  selectBooking,
  selectCargoVehicleClass,
  selectDestination,
  selectOrigin,
  selectRouteStops,
  selectQuote,
  selectService,
  selectBookingService,
} from "@/store/vonixSlices";
import type { Coordinate, TrafficSegment } from "@/type";
import { api } from "@/services/api";
import { toCoordinates, toRouteSegments } from "@/services/trafficSegments";

type Props = {
  onMapPress?: (coordinate: Coordinate) => void;
  showsUserLocation?: boolean;
  showMetrics?: boolean;
  pickupEtaMinutes?: number;
  deliveryPins?: boolean;
  bottomPadding?: number;
  onMapInteractionChange?: (interacting: boolean) => void;
  mapInteracting?: boolean;
  forceDarkMap?: boolean;
  pinpoint?: { focus?: Coordinate } | null;
  onMapCenterChange?: (coordinate: Coordinate) => void;
  cameraFocus?: { location: Coordinate; key: string } | null;
  /** Pin press: the parent resolves the real address and shows the place card. */
  onPinPress?: (pin: "A" | "B") => void;
  /** Hide the arrival-time pill on the destination pin (parent screen shows its own header). */
  hideEtaPill?: boolean;
  /** Requested service of the screen ("taxi" | "cargo" | "moped"). The live
   *  driver marker, tracking route, and ETA pill are suppressed unless the
   *  active order belongs to the same service. */
  service?: string;
};

export function RideMap({
  onMapPress,
  showsUserLocation = false,
  showMetrics = true,
  pickupEtaMinutes,
  deliveryPins = false,
  bottomPadding = 90,
  onMapInteractionChange,
  mapInteracting = false,
  forceDarkMap = false,
  pinpoint = null,
  onMapCenterChange,
  cameraFocus = null,
  onPinPress,
  hideEtaPill = false,
  service: screenService,
}: Props) {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const isDarkMap = forceDarkMap || darkMode;
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const topMapPadding = insets.top + (showMetrics ? 170 : 130);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [mapRetryNonce, setMapRetryNonce] = useState(0);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  const handleMapLoadError = useCallback((reason: string) => {
    setMapLoadError(reason);
  }, []);

  const retryMap = useCallback(() => {
    Keyboard.dismiss();
    setMapRetryNonce((n) => n + 1);
    setMapLoadError(null);
  }, []);

  const dismissKeyboardAndFocus = useCallback(() => {
    Keyboard.dismiss();
  }, []);
  const [mapDims, setMapDims] = useState({ width: 0, height: 0 });
  const [locationNoticeVisible, setLocationNoticeVisible] = useState(false);
  const [inspectedPin, setInspectedPin] = useState<"A" | "B" | null>(null);
  const bottomMapPadding = bottomPadding + 24;
  const safeBottomPadding = useMemo(() => {
    if (!mapDims.height) return bottomMapPadding;
    return Math.min(bottomMapPadding, Math.max(120, mapDims.height * 0.6));
  }, [bottomMapPadding, mapDims.height]);
  const safeTopPadding = useMemo(() => {
    if (!mapDims.height) return topMapPadding;
    return Math.min(topMapPadding, Math.max(80, mapDims.height * 0.4));
  }, [topMapPadding, mapDims.height]);
  const { location, locate } = useMapLocation();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const bookingService = useSelector(selectBookingService);
  const stops = useSelector(selectRouteStops);
  const quote = useSelector(selectQuote);
  const service = useSelector(selectService);
  const booking = useSelector(selectBooking);
  const cargoVehicleClass = useSelector(selectCargoVehicleClass);

  const amd = (amount: number | undefined | null) => {
    if (!Number.isFinite(amount)) return "0֏";
    return new Intl.NumberFormat("hy-AM", {
      style: "currency",
      currency: "AMD",
      maximumFractionDigits: 0,
    }).format(amount as number);
  };

  function formatMetricDistance(meters: number): string {
    return meters >= 1_000
      ? `${(meters / 1_000).toFixed(1)} km`
      : `${Math.round(meters)} m`;
  }

  function routeBearingAt(
    location: Coordinate | null,
    coordinates: Coordinate[],
  ): number | undefined {
    return bearingAlongRoute(location, coordinates);
  }

  const activeInspectedData = inspectedPin === "A" && origin
    ? {
        type: "A" as const,
        title: origin.description?.split(",")[0] || "Departure point",
        subtitle: origin.description || "Your area",
        coord: origin.location,
      }
    : inspectedPin === "B" && destination
      ? {
          type: "B" as const,
          title: destination.description?.split(",")[0]?.trim() || t("map.destination"),
          subtitle: destination.description ?? "",
          coord: destination.location,
        }
      : null;

  const liveTracking = useDriverLocation(booking.requestId);
  const assignedServiceTier = booking.driver?.serviceTier;
  const liveTrackingService = assignedServiceTier
    ? assignedServiceTier === "CARGO"
      ? "cargo"
      : ["MOPED_EXPRESS", "FOOD_DELIVERY", "GROCERY", "PHARMACY"].includes(
            assignedServiceTier,
          )
        ? "moped"
        : "taxi"
    : service;

  const cameraRef = useRef<CameraRef>(null);
  const lastViewportKey = useRef("");
  const centeredOnDevice = useRef(false);
  const [routeOriginState, setRouteOriginState] = React.useState<{
    requestId: string | null;
    location: Coordinate | null;
    rematchGeneration: number;
  }>({ requestId: null, location: null, rematchGeneration: 0 });
  const [orderRoute, setOrderRoute] = useState<{
    orderId: string;
    coordinates: Coordinate[];
    segments: RouteSegment[];
  } | null>(null);
  const activeOrderRoute =
    orderRoute?.orderId === booking.requestId ? orderRoute : null;
  const quoteSegments = useMemo(
    () => toRouteSegments(quote?.trafficSegments),
    [quote?.trafficSegments],
  );
  const routeSegments = useMemo<RouteSegment[] | undefined>(() => {
    if (booking.requestId) {
      return activeOrderRoute?.segments.length
        ? activeOrderRoute.segments
        : undefined;
    }
    return quoteSegments.length ? quoteSegments : undefined;
  }, [booking.requestId, activeOrderRoute, quoteSegments]);
  const routeOrigin =
    routeOriginState.requestId === booking.requestId &&
    routeOriginState.rematchGeneration === booking.rematchGeneration
      ? routeOriginState.location
      : null;
  const liveTrip = Boolean(
    booking.requestId &&
      booking.driver &&
      booking.requestStatus &&
      booking.requestStatus !== "matching" &&
      (!screenService || bookingService === screenService),
  );
  const routeDestination =
    booking.requestStatus === "in_progress" ? destination?.location : origin?.location;
  const driverRoute = useOSRMRoute(
    liveTrackingService,
    routeOrigin,
    liveTrip ? routeDestination ?? null : null,
  );
  const driverRouteProgress = useMemo(
    () =>
      driverRoute && liveTracking.routeLocation
        ? getNavigationProgress(driverRoute, liveTracking.routeLocation)
        : null,
    [driverRoute, liveTracking.routeLocation],
  );
  const pinpointActive = pinpoint !== null;
  const interactionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mapGestureActive = useRef(false);
  const userCameraLocked = useRef(false);
  const snapSequence = useRef(0);
  const pinpointCameraApplied = useRef(false);

  const isValidCoord = (c: Coordinate | null | undefined): c is Coordinate =>
    c != null &&
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lng) &&
    !(c.lat === 0 && c.lng === 0);
  const appliedCameraFocus = useRef("");
  const mapStops = useMemo(
    () => stops.flatMap((stop) => stop ? [stop.location] : []),
    [stops],
  );
  const hasIncompleteStop = stops.some((stop) => stop === null);
  useEffect(() => {
    if (!liveTracking.routeLocation || !booking.requestId) return;
    const requestId = booking.requestId;
    if (
      routeOriginState.requestId === requestId &&
      routeOriginState.rematchGeneration === booking.rematchGeneration &&
      routeOriginState.location
    ) {
      return;
    }
    const location = liveTracking.routeLocation;
    const timer = setTimeout(() => {
      setRouteOriginState((current) =>
        current.requestId === requestId &&
        current.rematchGeneration === booking.rematchGeneration &&
        current.location
          ? current
          : {
              requestId,
              location,
              rematchGeneration: booking.rematchGeneration,
            },
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [
    booking.requestId,
    booking.rematchGeneration,
    liveTracking.routeLocation,
    routeOriginState.location,
    routeOriginState.requestId,
    routeOriginState.rematchGeneration,
  ]);
  const trackingRequestId = booking.requestId;
  useEffect(() => {
    if (!trackingRequestId) {
      setOrderRoute(null);
      return;
    }
    let active = true;
    void api
      .get<{
        routeCoordinates?: unknown;
        trafficSegments?: TrafficSegment[] | null;
      }>(`/tracking/${encodeURIComponent(trackingRequestId)}`)
      .then((payload) => {
        if (!active) return;
        const coordinates = toCoordinates(payload?.routeCoordinates);
        const segments = toRouteSegments(payload?.trafficSegments);
        if (coordinates.length || segments.length) {
          setOrderRoute({
            orderId: trackingRequestId,
            coordinates,
            segments,
          });
        }
      })
      .catch(() => {
        // Traffic overlay is best-effort; the flat route still renders.
      });
    return () => {
      active = false;
    };
  }, [trackingRequestId]);
  const osrmRoute = useOSRMRoute(
    service,
    hasIncompleteStop ? null : origin?.location ?? null,
    hasIncompleteStop ? null : destination?.location ?? null,
    mapStops,
  );

  const selectSnappedPoint = async (coordinate: Coordinate) => {
    if (!onMapPress) return;
    const sequence = ++snapSequence.current;
    let point = coordinate;
    try {
      point = await snapToOSRMRoad(service, coordinate);
    } catch (cause) {
      console.error("Could not snap the selected map point to a road.", cause);
    }
    if (sequence === snapSequence.current) onMapPress(point);
  };

  useEffect(
    () => () => {
      if (interactionTimer.current) clearTimeout(interactionTimer.current);
    },
    [],
  );

  const beginMapInteraction = () => {
    userCameraLocked.current = true;
    snapSequence.current += 1;
    mapGestureActive.current = true;
    if (interactionTimer.current) {
      clearTimeout(interactionTimer.current);
      interactionTimer.current = null;
    }
    onMapInteractionChange?.(true);
  };

  const endMapInteraction = (delayMs = 140) => {
    mapGestureActive.current = false;
    if (interactionTimer.current) clearTimeout(interactionTimer.current);
    interactionTimer.current = setTimeout(() => {
      interactionTimer.current = null;
      if (!mapGestureActive.current) {
        onMapInteractionChange?.(false);
      }
    }, delayMs);
  };

  useEffect(() => {
    if (mapInteracting || userCameraLocked.current) return;
    const camera = cameraRef.current;
    if (!camera || !mapLoaded) return;
    if (pinpointActive) {
      lastViewportKey.current = "";
      return;
    }
    // Pre-order: fit only origin/destination/stops, never OSRM/quote route
    // coordinates (which can span the Caucasus and zoom the map out). Drop
    // missing/invalid/[0,0] coordinates so a bad fix never skews the bounds.
    const points: Coordinate[] = [
      ...(origin ? [origin.location] : []),
      ...stops.flatMap((stop) => (stop ? [stop.location] : [])),
      ...(destination ? [destination.location] : []),
    ].filter(isValidCoord);
    const viewportKey =
      points
        .map(({ lat, lng }) => `${lat},${lng}`)
        .join("|") +
      `|top:${Math.round(safeTopPadding)}|bottom:${Math.round(safeBottomPadding)}`;
    if (viewportKey && viewportKey === lastViewportKey.current) return;
    if (points.length > 1) {
      camera.fitBounds(
        [
          Math.min(...points.map((point) => point.lng)),
          Math.min(...points.map((point) => point.lat)),
          Math.max(...points.map((point) => point.lng)),
          Math.max(...points.map((point) => point.lat)),
        ],
        {
          padding: {
            top: safeTopPadding,
            right: 48,
            bottom: safeBottomPadding,
            left: 48,
          },
          duration: 800,
          easing: "ease",
        },
      );
      lastViewportKey.current = viewportKey;
    } else if (points.length === 1) {
      const coveredHeight = Math.max(0, safeBottomPadding - 90);
      camera.easeTo({
        center: [
          points[0].lng,
          points[0].lat - (0.014 * coveredHeight) / Math.max(1, windowHeight * 2),
        ],
        zoom: 16.5,
        duration: 550,
        easing: "ease",
      });
      lastViewportKey.current = viewportKey;
    } else if (location && !centeredOnDevice.current) {
      camera.easeTo({
        center: [location.lng, location.lat],
        zoom: 14,
        duration: 600,
        easing: "ease",
      });
      centeredOnDevice.current = true;
    }
  }, [
    booking.requestId,
    bottomMapPadding,
    destination,
    location,
    mapDims.height,
    mapInteracting,
    mapLoaded,
    origin,
    safeBottomPadding,
    safeTopPadding,
    stops,
    topMapPadding,
    windowHeight,
    pinpointActive,
  ]);

  useEffect(() => {
    if (!pinpoint) {
      pinpointCameraApplied.current = false;
      return;
    }
    if (pinpointCameraApplied.current || !mapLoaded) return;
    const point = pinpoint.focus ?? location;
    if (!point) return;
    pinpointCameraApplied.current = true;
    cameraRef.current?.easeTo({
      center: [point.lng, point.lat],
      zoom: 17,
      pitch: 0,
      duration: 650,
      easing: "ease",
    });
  }, [location, mapLoaded, pinpoint]);

  useEffect(() => {
    if (!cameraFocus || !mapLoaded || mapInteracting) return;
    if (cameraFocus.key === appliedCameraFocus.current) return;
    appliedCameraFocus.current = cameraFocus.key;
    cameraRef.current?.easeTo({
      center: [cameraFocus.location.lng, cameraFocus.location.lat],
      zoom: 16.6,
      duration: 700,
      easing: "ease",
    });
  }, [cameraFocus, mapInteracting, mapLoaded]);

  const routeIdentity = `${booking.requestId ?? ""}|${origin?.location.lat ?? ""},${origin?.location.lng ?? ""}|${destination?.location.lat ?? ""},${destination?.location.lng ?? ""}`;
  const lastRouteIdentity = useRef("");
  useEffect(() => {
    if (lastRouteIdentity.current !== routeIdentity) {
      lastRouteIdentity.current = routeIdentity;
      userCameraLocked.current = false;
      lastViewportKey.current = "";
    }
  }, [routeIdentity]);

  const isSearchingForDriver = Boolean(
    booking.requestId && booking.requestStatus === "matching",
  );
  const routeCoordinates = booking.requestId
    ? liveTrip && !isSearchingForDriver
      ? activeOrderRoute?.coordinates.length
        ? activeOrderRoute.coordinates
        : driverRoute?.coordinates ?? []
      : []
    : stops.length > 0
      ? quote?.route ?? osrmRoute?.coordinates ?? []
      : osrmRoute?.coordinates ?? quote?.route ?? [];
  const liveDriverCoordinate =
    booking.requestId &&
    (!screenService || bookingService === screenService)
      ? liveTracking.location ?? booking.driverLocation
      : null;
  const liveDriverHeading = useMemo(
    () =>
      liveTracking.heading ??
      routeBearingAt(
        liveTracking.routeLocation ?? booking.driverLocation ?? null,
        driverRoute?.coordinates ?? [],
      ) ??
      0,
    [
      booking.driverLocation,
      driverRoute,
      liveTracking.heading,
      liveTracking.routeLocation,
    ],
  );
  const fitPoints = useMemo(
    () => [
      ...(origin ? [origin.location] : []),
      ...stops.flatMap((stop) => (stop ? [stop.location] : [])),
      ...(destination ? [destination.location] : []),
    ].filter(isValidCoord),
    [destination, origin, stops],
  );
  const driverDistanceLabel = useMemo(() => {
    if (!liveDriverCoordinate || !booking.driver) return undefined;
    const targetCoord =
      booking.requestStatus === "driver_assigned" ||
      booking.requestStatus === "en_route"
        ? origin?.location
        : destination?.location;
    if (!targetCoord) return undefined;
    const dist = distanceMetersBetween(liveDriverCoordinate, targetCoord);
    if (dist <= 30) return t("map.arriving");
    if (dist <= 1000) {
      const rounded = dist < 100 ? Math.round(dist / 10) * 10 : Math.round(dist / 50) * 50;
      return `~${rounded} m`;
    }
    return `~${(dist / 1000).toFixed(1)} km`;
  }, [liveDriverCoordinate, booking.driver, booking.requestStatus, origin?.location, destination?.location, t]);
  const fitEntireRoute = () => {
    const boundsPoints = [...fitPoints, ...routeCoordinates.filter(isValidCoord)];
    if (boundsPoints.length < 2) return;
    let west = Math.min(...boundsPoints.map((point) => point.lng));
    let south = Math.min(...boundsPoints.map((point) => point.lat));
    let east = Math.max(...boundsPoints.map((point) => point.lng));
    let north = Math.max(...boundsPoints.map((point) => point.lat));
    if (east - west < 0.0001) {
      west -= 0.0001;
      east += 0.0001;
    }
    if (north - south < 0.0001) {
      south -= 0.0001;
      north += 0.0001;
    }
    cameraRef.current?.fitBounds([west, south, east, north], {
      padding: {
        top: safeTopPadding,
        right: 48,
        bottom: safeBottomPadding,
        left: 48,
      },
      duration: 800,
      easing: "ease",
    });
  };
  const durationMinutes = quote
    ? Math.max(1, Math.ceil(quote.durationSeconds / 60))
    : null;
  const trafficDelayMinutes =
    quote?.trafficDelaySeconds === undefined
      ? null
      : Math.max(0, Math.ceil(quote.trafficDelaySeconds / 60));

  return (
    <View
      style={styles.container}
      onLayout={({ nativeEvent }) => {
        const { width, height } = nativeEvent.layout;
        setMapDims((d) => (d.width === width && d.height === height ? d : { width, height }));
      }}
      onTouchStart={() => beginMapInteraction()}
      onTouchEnd={() => endMapInteraction()}
      onTouchCancel={() => endMapInteraction()}
    >
      <VonixMap
        cameraRef={cameraRef}
        darkMode={forceDarkMap || darkMode}
        initialCenter={{ lat: 40.1792, lng: 44.4991 }}
        mapRetryNonce={mapRetryNonce}
        onDidFailLoadingMap={handleMapLoadError}
        onPress={(coordinate) => {
          Keyboard.dismiss();
          if (pinpointActive || !onMapPress || booking.requestId) return;
          selectionHaptic();
          void selectSnappedPoint(coordinate);
        }}
        onLongPress={(coordinate) => {
          Keyboard.dismiss();
          if (pinpointActive || !onMapPress || booking.requestId) return;
          selectionHaptic();
          void selectSnappedPoint(coordinate);
        }}
        onRegionIsChanging={(event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
          if (pinpointActive && event.nativeEvent.userInteraction) {
            const [lng, lat] = event.nativeEvent.center;
            onMapCenterChange?.({ lat, lng });
          }
          if (event.nativeEvent.userInteraction) beginMapInteraction();
        }}
        onRegionDidChange={(event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
          if (pinpointActive) {
            const [lng, lat] = event.nativeEvent.center;
            onMapCenterChange?.({ lat, lng });
          }
          // Always schedule restore on region settle (even when the settle
          // event reports no userInteraction, e.g. after pinch/zoom glide):
          // the sheet must deterministically spring back on finger release.
          endMapInteraction(160);
        }}
        onDidFinishRenderingMapFully={() => {
          setMapLoaded(true);
          if (origin || destination || !location || centeredOnDevice.current) return;
          cameraRef.current?.easeTo({
            center: [location.lng, location.lat],
            zoom: 14,
            duration: 600,
            easing: "ease",
          });
          centeredOnDevice.current = true;
        }}
        style={StyleSheet.absoluteFill}
      >
        {showsUserLocation && location ? <UserLocation /> : null}
        {!pinpointActive && origin ? (
          <RidePlacePin
            coordinate={origin.location}
            letter="A"
            kind="origin"
            monochrome={(screenService ?? service) === "moped" || (screenService ?? service) === "cargo"}
            pillText={
              pickupEtaMinutes !== undefined &&
              (!screenService || bookingService === screenService)
                ? `~${pickupEtaMinutes} min`
                : undefined
            }
            label={formatRecentAddress(origin.description).title}
            onPress={() => {
              selectionHaptic();
              onPinPress?.("A");
            }}
          />
        ) : null}
        {stops.map((stop, index) => stop ? (
          <Smooth3DVehicleMarker
            key={`ride-stop-${index}`}
            category="stop"
            coordinate={stop.location}
            title={`${t("booking.stop")} ${index + 1}`}
            description={stop.description}
            deadReckoning={false}
          />
        ) : null)}
        {!pinpointActive && destination ? (
          <RidePlacePin
            coordinate={destination.location}
            letter="B"
            kind="destination"
            monochrome={(screenService ?? service) === "moped" || (screenService ?? service) === "cargo"}
            pillText={
              hideEtaPill
                ? undefined
                : durationMinutes !== null
                  ? `${t("booking.arriveBy")} ${new Intl.DateTimeFormat(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    }).format(new Date(Date.now() + durationMinutes * 60000))}`
                  : undefined
            }
            label={formatRecentAddress(destination.description).title}
            onPress={() => {
              selectionHaptic();
              onPinPress?.("B");
            }}
          />
        ) : null}
        {routeCoordinates.length > 1 ? (
          <VonixRoute
            coordinates={routeCoordinates}
            segments={routeSegments}
          />
        ) : null}
        {liveDriverCoordinate && booking.requestId && booking.driver !== null && booking.requestStatus !== "matching" && booking.driver ? (
          <Smooth3DVehicleMarker
            coordinate={liveDriverCoordinate}
            service={liveTrackingService}
            serviceTier={booking.driver?.serviceTier}
            cargoVehicleClass={cargoVehicleClass}
            title={booking.driver?.name ?? t("map.driver")}
            description={booking.driver?.vehicle}
            heading={liveDriverHeading}
            etaLabel={driverDistanceLabel}
          />
        ) : null}
      </VonixMap>
      {mapLoadError && (
        <View style={styles.mapErrorBanner}>
          <Text style={styles.mapErrorText}>{mapLoadError}</Text>
          <TouchableOpacity
            accessibilityLabel="Retry map"
            accessibilityRole="button"
            onPress={retryMap}
            style={styles.mapErrorRetry}
          >
            <Text style={styles.mapErrorRetryText}>Retry map</Text>
          </TouchableOpacity>
        </View>
      )}
      <View
        style={[
          styles.mapActions,
          {
            bottom: bottomPadding + 16,
          },
        ]}
      >
        {fitPoints.length > 1 ? (
          <TouchableOpacity
            accessibilityLabel={t("map.fitRoute")}
            accessibilityRole="button"
            onPress={() => {
              selectionHaptic();
              fitEntireRoute();
            }}
            style={[
              styles.fitButton,
              isDarkMap && {
                backgroundColor: tokens.colors.surface,
                borderColor: tokens.colors.border,
              },
            ]}
          >
            <Ionicons
              name="map-outline"
              size={19}
              color={tokens.colors.text}
            />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          accessibilityLabel={t("map.recenter")}
          accessibilityRole="button"
          onPress={() => {
            selectionHaptic();
            const tripFocus =
              liveTracking.location ??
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
                  zoom: 15.5,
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
            isDarkMap && {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <Ionicons
            name="locate-outline"
            size={20}
            color={tokens.colors.text}
          />
        </TouchableOpacity>
      </View>
      {liveTrip && liveTracking.driverLocationStale ? (
        <View style={[styles.staleBadgeWrap, { top: insets.top }]} pointerEvents="none">
          <DriverStaleBadge dark={forceDarkMap} />
        </View>
      ) : null}
      {activeInspectedData ? (
        <View
          style={[
            styles.placeGradeCard,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.divider },
          ]}
        >
          <View style={styles.placeGradeHeader}>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View
                  style={[
                    styles.placeLetterTag,
                    { backgroundColor: tokens.colors.ink },
                  ]}
                >
                  <Text style={[styles.placeLetterTagText, { color: tokens.colors.onPrimary }]}>
                    {activeInspectedData.type}
                  </Text>
                </View>
                <Text numberOfLines={1} style={[styles.placeGradeTitle, { color: tokens.colors.text }]}>
                  {activeInspectedData.title}
                </Text>
              </View>
              <Text numberOfLines={2} style={[styles.placeGradeSubtitle, { color: tokens.colors.textMuted }]}>
                {activeInspectedData.subtitle}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityLabel="Close place card"
              onPress={() => setInspectedPin(null)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close-circle" size={20} color={tokens.colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={styles.placeGradeButtons}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                if (activeInspectedData.type === "A") {
                  onMapPress?.(activeInspectedData.coord);
                }
                setInspectedPin(null);
              }}
              style={[styles.placeQuickBtn, { backgroundColor: tokens.colors.monochrome }]}
            >
              <Text style={[styles.placeQuickBtnText, { color: tokens.colors.onPrimary }]}>
                {activeInspectedData.type === "A" ? "Set Pickup" : "Set Drop-off"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                setInspectedPin(null);
              }}
              style={[styles.placeOutlineBtn, { borderColor: tokens.colors.divider }]}
            >
              <Ionicons name="navigate-outline" size={14} color={tokens.colors.monochrome} />
              <Text style={[styles.placeOutlineBtnText, { color: tokens.colors.text }]}>
                {activeInspectedData.type === "A" ? "Entrance note" : "Door note"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      {!pinpointActive && showMetrics &&
      (liveTrip ? Boolean(driverRoute) : Boolean(quote)) &&
      (liveTrip ? Boolean(driverRoute) : durationMinutes !== null) ? (
        <View
          accessibilityLabel={`${t("map.routeTime")}: ${
            liveTrip && driverRoute
              ? `~${Math.max(
                  1,
                  Math.ceil(
                    (driverRouteProgress?.remainingDurationSeconds ??
                      driverRoute.durationSeconds) / 60,
                  ),
                )}`
              : `~${durationMinutes}`
          } min`}
          style={[
            styles.routeEtaPill,
            { top: insets.top + 10 },
            isDarkMap && {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <Ionicons name="time-outline" size={16} color={tokens.colors.monochrome} />
          <Text
            style={[
              styles.routeEtaText,
              isDarkMap && { color: tokens.colors.text },
            ]}
            numberOfLines={1}
          >
            {liveTrip && driverRoute
              ? `~${Math.max(
                  1,
                  Math.ceil(
                    (driverRouteProgress?.remainingDurationSeconds ??
                      driverRoute.durationSeconds) / 60,
                  ),
                )} min`
              : `~${durationMinutes} min`}
          </Text>
          <View style={styles.routeEtaDivider} />
          <Text style={styles.routeEtaDistance} numberOfLines={1}>
            {formatMetricDistance(
              liveTrip && driverRoute
                ? driverRouteProgress?.remainingDistanceMeters ??
                    driverRoute.distanceMeters
                : quote?.distanceMeters ?? 0,
            )}
          </Text>
        </View>
      ) : null}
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
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  container: { flex: 1, overflow: "hidden" },
  centerButton: {
    position: "relative",
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  mapActions: {
    position: "absolute",
    right: tokens.spacing.md,
    flexDirection: "column",
    gap: tokens.spacing.sm,
  },
  fitButton: {
    position: "relative",
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  pinGroup: { alignItems: "center", gap: tokens.spacing.xxs },
  pin: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    borderWidth: 2,
    borderColor: tokens.colors.border,
    shadowColor: tokens.colors.text,
    shadowOpacity: 0.2,
    shadowRadius: 5,
    elevation: 4,
  },
  pickupPin: { backgroundColor: tokens.colors.ink },
  destinationPin: { backgroundColor: tokens.colors.ink },
  callout: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.small,
    backgroundColor: tokens.colors.white,
    shadowColor: tokens.colors.text,
    shadowOpacity: 0.14,
    shadowRadius: 5,
    elevation: 3,
  },
  calloutText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  calloutDetail: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  staleBadgeWrap: {
    position: "absolute",
    top: 80,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  routeEtaPill: {
    position: "absolute",
    top: 110,
    right: tokens.spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  routeEtaText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  routeEtaDistance: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  routeEtaDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    backgroundColor: tokens.colors.border,
  },
  mapErrorBanner: {
    position: "absolute",
    bottom: 120,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    zIndex: 20,
  },
  mapErrorText: {
    flex: 1,
    fontSize: 12,
    color: "#B91C1C",
  },
  mapErrorRetry: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#111827",
  },
  mapErrorRetryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  placeGradeCard: {
    position: "absolute",
    top: 55,
    left: tokens.spacing.md,
    right: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    zIndex: 99,
  },
  placeGradeHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: tokens.spacing.sm,
  },
  placeLetterTag: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  placeLetterTagText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
  },
  placeGradeTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: tokens.colors.text,
    flexShrink: 1,
  },
  placeGradeSubtitle: {
    fontSize: 12,
    color: tokens.colors.muted,
    marginTop: 2,
  },
  gradeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(245, 158, 11, 0.15)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  gradeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#D97706",
  },
  placeGradeButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  placeQuickBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  placeQuickBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  placeOutlineBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: "transparent",
  },
  placeOutlineBtnText: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "600",
  },
});
