import { useEffect, useMemo, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  quoteFailed,
  quoteStarted,
  quoteSucceeded,
  selectDestination,
  selectOrigin,
  selectQuoteEpoch,
  selectRouteStops,
  selectService,
} from "@/store/vonixSlices";
import { requestRouteQuote } from "@/services/vonixApi";
import { ApiError } from "@/services/api";
import type {
  CargoQuoteDetails,
  MopedCapacityDetails,
  RideFareClass,
} from "@/services/vonixApi";

export function useRouteEstimate(
  scheduledPickupAt?: string,
  retryCount = 0,
  rideClass: RideFareClass = "start",
  deliveryCapacity?: MopedCapacityDetails,
  promoCode?: string,
  cargoDetails?: CargoQuoteDetails,
  enabled = true,
): void {
  const dispatch = useDispatch<AppDispatch>();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const service = useSelector(selectService);
  const quoteEpoch = useSelector(selectQuoteEpoch);
  const originLat = origin?.location.lat;
  const originLng = origin?.location.lng;
  const originDescription = origin?.description;
  const destinationLat = destination?.location.lat;
  const destinationLng = destination?.location.lng;
  const destinationDescription = destination?.description;
  const routeStops = useMemo(
    () => stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
    [stops],
  );
  const packageType = deliveryCapacity?.packageType;
  const packageWeightKg = deliveryCapacity?.packageWeightKg;
  const packageDimensions = deliveryCapacity?.packageDimensionsCm;
  const packageLength = packageDimensions?.length;
  const packageWidth = packageDimensions?.width;
  const packageHeight = packageDimensions?.height;
  const capacityDetails = useMemo(
    () =>
      packageType
        ? {
            packageType,
            ...(packageWeightKg === undefined
                ? {}
                : { packageWeightKg }),
            ...(packageLength !== undefined &&
            packageWidth !== undefined &&
            packageHeight !== undefined
                ? {
                  packageDimensionsCm: {
                    length: packageLength,
                    width: packageWidth,
                    height: packageHeight,
                  },
                }
                : {}),
          }
        : undefined,
    [
      packageType,
      packageWeightKg,
      packageLength,
      packageWidth,
      packageHeight,
    ],
  );
  const hasIncompleteStop = stops.some((stop) => stop === null);
  const activeRequest = useRef<{
    key: string;
    controller: AbortController;
  } | null>(null);

  useEffect(() => {
    try {
      if (
        !enabled ||
        originLat === undefined ||
        originLng === undefined ||
        destinationLat === undefined ||
        destinationLng === undefined ||
        hasIncompleteStop ||
        routeStops.length !== stops.length
      ) {
        return;
      }
      const waypoints = [
        { lat: originLat, lng: originLng },
        ...routeStops.map((stop) => stop.location),
        { lat: destinationLat, lng: destinationLng },
      ];
      if (
        waypoints.some((point, index) =>
          index > 0 &&
          point.lat === waypoints[index - 1]?.lat &&
          point.lng === waypoints[index - 1]?.lng
        )
      ) {
        dispatch(quoteFailed("Route waypoints must be different locations."));
        return;
      }
      const key = [
        service,
        originLat,
        originLng,
        destinationLat,
        destinationLng,
        ...routeStops.flatMap((stop) => [
          stop.location.lat,
          stop.location.lng,
          stop.description,
        ]),
        scheduledPickupAt ?? "",
        rideClass,
        JSON.stringify(capacityDetails ?? {}),
        JSON.stringify(cargoDetails ?? {}),
        promoCode?.trim().toUpperCase() ?? "",
        retryCount,
        quoteEpoch,
      ].join(":");
      if (
        activeRequest.current?.key === key &&
        !activeRequest.current.controller.signal.aborted
      ) {
        return;
      }
      const controller = new AbortController();
      activeRequest.current = { key, controller };
      dispatch(quoteStarted());
      void requestRouteQuote(
        service,
        {
          location: { lat: originLat, lng: originLng },
          description: originDescription ?? "",
        },
        {
          location: { lat: destinationLat, lng: destinationLng },
          description: destinationDescription ?? "",
        },
        controller.signal,
        scheduledPickupAt,
        rideClass,
        routeStops,
        capacityDetails,
        promoCode,
        cargoDetails,
      )
        .then((quote) => {
          if (!controller.signal.aborted) {
            dispatch(quoteSucceeded(quote));
          }
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          dispatch(
            quoteFailed(
              cause instanceof ApiError && cause.code === "OUT_OF_SERVICE_AREA"
                ? "OUT_OF_SERVICE_AREA"
                : cause instanceof Error
                  ? cause.message
                  : "Unable to calculate a route."
            )
          );
        });
      return () => controller.abort();
    } catch (cause) {
      console.error("[useRouteEstimate] quote effect failed.", cause);
      dispatch(
        quoteFailed(
          cause instanceof Error ? cause.message : "Unable to calculate a route.",
        )
      );
    }
  }, [
    destinationDescription,
    destinationLat,
    destinationLng,
    hasIncompleteStop,
    dispatch,
    capacityDetails,
    cargoDetails,
    originDescription,
    originLat,
    originLng,
    retryCount,
    rideClass,
    scheduledPickupAt,
    promoCode,
    enabled,
    service,
    stops,
    routeStops,
    quoteEpoch,
  ]);
}
