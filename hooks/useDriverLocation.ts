import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useDispatch } from "react-redux";
import type { AppDispatch } from "@/store/store";
import { driverLocationChanged } from "@/store/vonixSlices";
import { api } from "@/services/api";
import type {
  ChainRouteMetadata,
  Coordinate,
  VehicleServiceTier,
} from "@/type";
import {
  parseChainRouteEvent,
  subscribeToDriverLocation,
  type TrackingConnectionState,
} from "@/services/trackingSocket";
import {
  bearingBetween,
  destinationPoint,
} from "@/services/vehicleMotion";

type TrackingValue<T> = {
  orderId: string | null;
  value: T;
};

type OrderResponse = {
  order: {
    id: string;
    status: string;
    type: string;
    serviceTier: VehicleServiceTier | null;
    driverProfileId: string | null;
    driver: null | {
      latitude: number | null;
      longitude: number | null;
      vehicleType: string | null;
      serviceTier: VehicleServiceTier | null;
    };
    chainRoutes?: unknown;
  };
};

const terminalStatuses = new Set(["COMPLETED", "DELIVERED", "CANCELLED", "FAILED"]);

export function useDriverLocation(orderId: string | null | undefined): {
  location: Coordinate | null;
  routeLocation: Coordinate | null;
  chainRoutes: ChainRouteMetadata | null;
  heading: number | undefined;
  orderType: string | null;
  serviceTier: VehicleServiceTier | null;
  driverVehicleType: string | null;
  connectionState: TrackingConnectionState;
  error: string | null;
  /** True when no fresh driver telemetry has arrived for >45s — the marker
   *  still shows the last known online position (kept up to the backend's
   *  5-minute disconnect window before re-dispatch). */
  driverLocationStale: boolean;
} {
  const dispatch = useDispatch<AppDispatch>();
  const [locationState, setLocationState] = useState<
    TrackingValue<Coordinate | null>
  >({ orderId: null, value: null });
  const [headingState, setHeadingState] = useState<TrackingValue<number | undefined>>({
    orderId: null,
    value: undefined,
  });
  const [routeLocationState, setRouteLocationState] = useState<
    TrackingValue<Coordinate | null>
  >({ orderId: null, value: null });
  const [chainRoutesState, setChainRoutesState] = useState<
    TrackingValue<ChainRouteMetadata | null>
  >({ orderId: null, value: null });
  const [orderTypeState, setOrderTypeState] = useState<
    TrackingValue<string | null>
  >({ orderId: null, value: null });
  const [serviceTierState, setServiceTierState] = useState<
    TrackingValue<VehicleServiceTier | null>
  >({ orderId: null, value: null });
  const [driverVehicleTypeState, setDriverVehicleTypeState] = useState<
    TrackingValue<string | null>
  >({ orderId: null, value: null });
  const [connectionStateValue, setConnectionStateValue] = useState<
    TrackingValue<TrackingConnectionState>
  >({ orderId: null, value: "disconnected" });
  const [errorState, setErrorState] = useState<TrackingValue<string | null>>({
    orderId: null,
    value: null,
  });
  const [staleState, setStaleState] = useState<TrackingValue<boolean>>({
    orderId: null,
    value: false,
  });
  const target = useRef<Coordinate | null>(null);
  const current = useRef<Coordinate | null>(null);
  const motionFix = useRef<{
    coordinate: Coordinate;
    headingDeg?: number;
    speedMps?: number;
    recordedAt: number;
  } | null>(null);
  const latestRecordedAt = useRef(0);
  const lastLocationReceivedAt = useRef(0);
  const animationFrame = useRef<number | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const receivedAt = lastLocationReceivedAt.current;
      setStaleState((current) => {
        const stale =
          receivedAt > 0 && Date.now() - receivedAt > 45_000;
        return current.value === stale && current.orderId === orderId
          ? current
          : { orderId: orderId ?? null, value: stale };
      });
    }, 15_000);
    return () => clearInterval(timer);
  }, [orderId]);

  useFocusEffect(useCallback(() => {
    const activeOrderId = typeof orderId === "string" ? orderId : "";
    if (!activeOrderId) return;

    let active = true;
    let rematchStarted = false;
    let rematchStartedAt = 0;
    let assignedDriverProfileId: string | null | undefined;
    let previousFrameTime: number | null = null;
    let unsubscribe: (() => void) | undefined;
    target.current = null;
    current.current = null;
    latestRecordedAt.current = 0;
    lastLocationReceivedAt.current = 0;

    function animateFrame(frameTime: number) {
      animationFrame.current = null;
      const from = current.current;
      const fix = motionFix.current;
      let to = target.current;
      if (fix?.speedMps && fix.speedMps > 0) {
        const secondsSinceFix = Math.min(
          5,
          Math.max(0, (Date.now() - fix.recordedAt) / 1_000),
        );
        const heading =
          fix.headingDeg ??
          (from ? bearingBetween(from, fix.coordinate) : undefined);
        if (heading !== undefined) {
          to = destinationPoint(
            fix.coordinate,
            Math.min(35, fix.speedMps) * secondsSinceFix,
            heading,
          );
        }
      }
      if (!from || !to) return;
      const elapsed = Math.min(
        50,
        Math.max(1, frameTime - (previousFrameTime ?? frameTime - 16.667)),
      );
      previousFrameTime = frameTime;
      const alpha = 1 - Math.exp(-elapsed / 90);
      const next = {
        lat: from.lat + (to.lat - from.lat) * alpha,
        lng: from.lng + (to.lng - from.lng) * alpha,
      };
      const settled =
        Math.abs(to.lat - next.lat) <= 0.000001 &&
        Math.abs(to.lng - next.lng) <= 0.000001;
      current.current = settled ? to : next;
      setLocationState({
        orderId: activeOrderId,
        value: current.current,
      });
      const continueDeadReckoning =
        fix !== null &&
        fix.speedMps !== undefined &&
        fix.speedMps > 0 &&
        Date.now() - fix.recordedAt < 5_000;
      if (!settled || continueDeadReckoning) {
        animationFrame.current = requestAnimationFrame(animateFrame);
      }
    }

    const applyDriverLocation = (point: Coordinate) => {
      lastLocationReceivedAt.current = Date.now();
      target.current = point;
      current.current = point;
      motionFix.current = null;
      latestRecordedAt.current = 0;
      setRouteLocationState({ orderId: activeOrderId, value: point });
      setLocationState({ orderId: activeOrderId, value: point });
      dispatch(driverLocationChanged({ requestId: activeOrderId, location: point }));
    };

    const loadAssignedDriverLocation = async (
      expectedDriverProfileId: string,
    ): Promise<void> => {
      const response = await api.get<OrderResponse>(
        `/orders/${encodeURIComponent(activeOrderId)}`,
      );
      if (!active) return;
      if (
        response.order?.id !== activeOrderId ||
        response.order.driverProfileId !== expectedDriverProfileId
      ) {
        return;
      }
      const driver = response.order.driver;
      setDriverVehicleTypeState({
        orderId: activeOrderId,
        value: driver?.vehicleType ?? null,
      });
      setServiceTierState({
        orderId: activeOrderId,
        value: driver?.serviceTier ?? response.order.serviceTier,
      });
      if (!driver || driver.latitude === null || driver.longitude === null) return;
      if (
        !Number.isFinite(driver.latitude) ||
        driver.latitude < -90 ||
        driver.latitude > 90 ||
        !Number.isFinite(driver.longitude) ||
        driver.longitude < -180 ||
        driver.longitude > 180
      ) {
        throw new Error("Order API returned an invalid assigned driver location.");
      }
      rematchStarted = false;
      applyDriverLocation({ lat: driver.latitude, lng: driver.longitude });
    };

    void api
      .get<OrderResponse>(`/orders/${encodeURIComponent(activeOrderId)}`)
      .then((response) => {
        if (!active) return;
        if (
          response.order?.id !== activeOrderId ||
          typeof response.order.status !== "string" ||
          (response.order.driverProfileId !== null &&
            typeof response.order.driverProfileId !== "string")
        ) {
          throw new Error("Order API returned an invalid tracking response.");
        }
        assignedDriverProfileId = response.order.driverProfileId;
        setOrderTypeState({
          orderId: activeOrderId,
          value: response.order.type,
        });
        setServiceTierState({
          orderId: activeOrderId,
          value:
            response.order.driver?.serviceTier ?? response.order.serviceTier,
        });
        setDriverVehicleTypeState({
          orderId: activeOrderId,
          value: response.order.driver?.vehicleType ?? null,
        });
        rematchStarted = response.order.status === "REQUESTED";
        rematchStartedAt = rematchStarted ? Date.now() : 0;
        setErrorState({ orderId: activeOrderId, value: null });
        if (response.order.chainRoutes) {
          const chain = parseChainRouteEvent({
            type: "chain.routes",
            orderId: activeOrderId,
            routes: response.order.chainRoutes,
          });
          setChainRoutesState({ orderId: activeOrderId, value: chain.routes });
        } else {
          setChainRoutesState({ orderId: activeOrderId, value: null });
        }
        if (
          response.order.driverProfileId &&
          response.order.driver?.latitude !== null &&
          response.order.driver?.latitude !== undefined &&
          response.order.driver.longitude !== null &&
          response.order.driver.longitude !== undefined
        ) {
          applyDriverLocation({
            lat: response.order.driver.latitude,
            lng: response.order.driver.longitude,
          });
        }
        if (terminalStatuses.has(response.order.status)) return;
        if (!response.order.driverProfileId) {
          void api
            .get<{
              points: {
                latitude: number;
                longitude: number;
                headingDeg?: number | null;
                recordedAt: string;
              }[];
            }>(`/tracking/${encodeURIComponent(activeOrderId)}`)
            .then((tracking) => {
              if (
                !active ||
                rematchStarted ||
                !Array.isArray(tracking.points)
              ) return;
              const latest = tracking.points.at(-1);
              if (
                !latest ||
                !Number.isFinite(latest.latitude) ||
                !Number.isFinite(latest.longitude) ||
                !Number.isFinite(Date.parse(latest.recordedAt))
              ) {
                return;
              }
              const recordedAt = Date.parse(latest.recordedAt);
              if (recordedAt < latestRecordedAt.current) return;
              latestRecordedAt.current = recordedAt;
              const point = { lat: latest.latitude, lng: latest.longitude };
              lastLocationReceivedAt.current = Date.now();
              target.current = point;
              current.current = point;
              setRouteLocationState({ orderId: activeOrderId, value: point });
              setLocationState({ orderId: activeOrderId, value: point });
              setHeadingState({
                orderId: activeOrderId,
                value: latest.headingDeg ?? undefined,
              });
              dispatch(
                driverLocationChanged({
                  requestId: activeOrderId,
                  location: point,
                }),
              );
            })
            .catch((cause: unknown) => {
              if (!active) return;
              console.warn("Could not load the latest saved driver location.", cause);
            });
        }
        unsubscribe = subscribeToDriverLocation(
          activeOrderId,
          (event) => {
            if (!active) return;
            const recordedAt = Date.parse(event.recordedAt);
            if (
              assignedDriverProfileId &&
              event.driverId !== assignedDriverProfileId
            ) {
              return;
            }
            if (rematchStarted && recordedAt < rematchStartedAt) return;
            rematchStarted = false;
            if (recordedAt < latestRecordedAt.current) return;
            latestRecordedAt.current = recordedAt;
            const point = { lat: event.lat, lng: event.lng };
            lastLocationReceivedAt.current = Date.now();
            target.current = point;
            motionFix.current = {
              coordinate: point,
              ...(event.headingDeg === undefined
                ? {}
                : { headingDeg: event.headingDeg }),
              ...(event.speedMps === undefined
                ? {}
                : { speedMps: event.speedMps }),
              recordedAt,
            };
            setRouteLocationState({
              orderId: activeOrderId,
              value: point,
            });
            dispatch(
              driverLocationChanged({
                requestId: activeOrderId,
                location: point,
              }),
            );
            setHeadingState({
              orderId: activeOrderId,
              value: event.headingDeg,
            });
            if (!current.current) {
              current.current = point;
              setLocationState({
                orderId: activeOrderId,
                value: point,
              });
            }
            if (animationFrame.current === null) {
              animationFrame.current = requestAnimationFrame(animateFrame);
            }
          },
          (state) => {
            if (active) {
              setConnectionStateValue({ orderId: activeOrderId, value: state });
              if (state === "connected") {
                setErrorState({ orderId: activeOrderId, value: null });
              } else if (state === "unauthenticated") {
                setErrorState({
                  orderId: activeOrderId,
                  value: "Sign in to view live order tracking.",
                });
              } else if (state === "error") {
                setErrorState({
                  orderId: activeOrderId,
                  value: "Live order tracking connection failed.",
                });
              }
            }
          },
          (event) => {
            if (active) {
              setChainRoutesState({
                orderId: activeOrderId,
                value: event.routes,
              });
            }
          },
          (event) => {
            if (!active) return;
            const isSearching =
              event.status === "REQUESTED" ||
              event.status === "SEARCHING_DRIVER";
            const isTerminal = terminalStatuses.has(event.status);
            const assignmentChanged =
              event.type === "ORDER_STATE_CHANGED" &&
              event.driverProfileId !== assignedDriverProfileId;
            if (!isSearching && !isTerminal && !assignmentChanged) return;
            assignedDriverProfileId = isSearching || isTerminal
              ? null
              : event.driverProfileId;
            rematchStarted = true;
            const eventTime = Date.parse(event.recordedAt);
            rematchStartedAt = Number.isFinite(eventTime)
              ? eventTime
              : Date.now();
            target.current = null;
            current.current = null;
            motionFix.current = null;
            latestRecordedAt.current = 0;
            previousFrameTime = null;
            if (animationFrame.current !== null) {
              cancelAnimationFrame(animationFrame.current);
              animationFrame.current = null;
            }
            setLocationState({ orderId: activeOrderId, value: null });
            setRouteLocationState({ orderId: activeOrderId, value: null });
            setChainRoutesState({ orderId: activeOrderId, value: null });
            setHeadingState({ orderId: activeOrderId, value: undefined });
            setDriverVehicleTypeState({ orderId: activeOrderId, value: null });
            setErrorState({ orderId: activeOrderId, value: null });
            if (assignmentChanged && event.driverProfileId) {
              void loadAssignedDriverLocation(event.driverProfileId).catch(
                (cause: unknown) => {
                  if (!active) return;
                  setErrorState({
                    orderId: activeOrderId,
                    value:
                      cause instanceof Error
                        ? cause.message
                        : "Could not load the assigned driver's location.",
                  });
                },
              );
            }
          },
        );
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setErrorState({
          orderId: activeOrderId,
          value:
            cause instanceof Error
              ? cause.message
              : "Could not load the active order for tracking.",
        });
      });

    return () => {
      active = false;
      unsubscribe?.();
      if (animationFrame.current !== null) {
        cancelAnimationFrame(animationFrame.current);
        animationFrame.current = null;
      }
    };
  }, [dispatch, orderId]));

  return {
    location: locationState.orderId === orderId ? locationState.value : null,
    routeLocation:
      routeLocationState.orderId === orderId ? routeLocationState.value : null,
    chainRoutes:
      chainRoutesState.orderId === orderId ? chainRoutesState.value : null,
    heading:
      headingState.orderId === orderId ? headingState.value : undefined,
    orderType:
      orderTypeState.orderId === orderId ? orderTypeState.value : null,
    serviceTier:
      serviceTierState.orderId === orderId ? serviceTierState.value : null,
    driverVehicleType:
      driverVehicleTypeState.orderId === orderId
        ? driverVehicleTypeState.value
        : null,
    connectionState:
      connectionStateValue.orderId === orderId
        ? connectionStateValue.value
        : "disconnected",
    error: errorState.orderId === orderId ? errorState.value : null,
    driverLocationStale:
      staleState.orderId === orderId ? staleState.value : false,
  };
}
