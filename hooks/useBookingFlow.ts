import { useCallback, useEffect, useRef } from "react";
import { Alert, AppState } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  bookingCancellationFailed,
  bookingCancellationStarted,
  bookingErrorChanged,
  bookingFailed,
  bookingStarted,
  bookingSucceeded,
  clearBookingError,
  driverAssigned,
  requestStatusChanged,
  requestRematched,
  resetBooking,
  selectBooking,
  selectDestination,
  selectOrigin,
  selectRouteStops,
  selectQuote,
  selectService,
  selectBookingService,
} from "@/store/vonixSlices";
import {
  cancelBooking,
  createBooking,
  getBookingStatus,
  requestStatusForOrderStatus,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import { saveActiveTripSnapshot } from "@/services/activeTripStorage";
import { removeActiveRide, upsertActiveRide } from "@/services/activeRides";
import { finishTrackingActivity } from "@/services/liveActivity";
import { ApiError } from "@/services/api";
import { getStoredPaymentMethod } from "@/services/paymentMethod";
import { successHaptic } from "@/services/haptics";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import type { FareTier, RequestStatus, RootState, ServiceType } from "@/type";
import { AuthRequiredError } from "@/services/authGuard";
import { useLanguage } from "@/services/language";

const requestProgression: readonly RequestStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
  "completed",
];
const RIDE_SEARCH_TIMEOUT_MS = 8 * 60 * 1000;

export function useBookingFlow(serviceOverride?: ServiceType, paymentMethodOverride?: "cash" | "card" | "business") {
  const { t } = useLanguage();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const service = useSelector(selectService);
  const bookingService = useSelector(selectBookingService);
  const quote = useSelector(selectQuote);
  const booking = useSelector(selectBooking);
  const activeStartedAt = useSelector(
    (state: RootState) => state.vonix.activeStartedAt,
  );
  const bookingRequestInFlight = useRef(false);
  const cancellationInFlight = useRef(false);
  const latestRequestStatus = useRef(booking.requestStatus);
  const bookingDriverRef = useRef(booking.driver ?? null);

  useEffect(() => {
    bookingDriverRef.current = booking.driver ?? null;
  }, [booking.driver]);

  useEffect(() => {
    latestRequestStatus.current = booking.requestStatus;
  }, [booking.requestId, booking.requestStatus]);

  const persistOrderStatus = useCallback((
    requestId: string,
    status: RequestStatus,
  ) => {
    const isTerminal =
      status === "completed" ||
      status === "cancelled" ||
      status === "failed";
    if (isTerminal) {
      void finishTrackingActivity(requestId, status).catch((cause: unknown) => {
        console.error(
          `Could not dismiss the ${status} ride Live Activity.`,
          cause,
        );
      });
      // Only clear the snapshot if it belongs to the finished requestId.
      if (booking.requestId !== requestId) return;
      void saveActiveTripSnapshot(null).catch((cause: unknown) => {
        console.error("Could not clear the completed passenger trip cache.", cause);
      });
      void removeActiveRide(requestId).catch((cause: unknown) => {
        console.error("Could not remove the finished ride from the active list.", cause);
      });
      return;
    }
    // Skip redundant persistence when the status for this requestId is unchanged.
    if (
      booking.requestId !== requestId ||
      booking.requestStatus === status ||
      !activeStartedAt ||
      !origin ||
      !destination
    ) {
      return;
    }
    const snapshot = {
      requestId,
      status,
      service: bookingService ?? service,
      origin,
      destination,
      startedAt: activeStartedAt,
      ...(status === "matching" || !booking.etaAt
        ? {}
        : { etaAt: booking.etaAt }),
      ...(status === "matching" || booking.routeDurationSeconds === null
        ? {}
        : { routeDurationSeconds: booking.routeDurationSeconds }),
      ...(booking.lockedQuoteId
        ? { quoteId: booking.lockedQuoteId }
        : {}),
      ...(booking.lockedFareAmd !== null
        ? { fareAmd: booking.lockedFareAmd }
        : {}),
      ...(booking.lockedFareTier
        ? { fareTier: booking.lockedFareTier }
        : {}),
    };
    void saveActiveTripSnapshot(snapshot).catch((cause: unknown) => {
      console.error("Could not persist the passenger order state.", cause);
    });
    void upsertActiveRide(snapshot).catch((cause: unknown) => {
      console.error("Could not update the active rides collection.", cause);
    });
  }, [
    booking.etaAt,
    booking.requestId,
    booking.requestStatus,
    booking.routeDurationSeconds,
    booking.lockedQuoteId,
    booking.lockedFareAmd,
    booking.lockedFareTier,
    activeStartedAt,
    destination,
    origin,
    bookingService,
  ]);

  const applyStatus = useCallback((
    requestId: string,
    status: RequestStatus,
    occurredAt: string,
  ) => {
    const currentStatus = latestRequestStatus.current;
    if (status === "matching") {
      if (currentStatus !== "matching" || bookingDriverRef.current !== null) {
        dispatch(requestRematched({ requestId }));
      }
      latestRequestStatus.current = "matching";
      persistOrderStatus(requestId, status);
      return;
    }

    const currentIndex = currentStatus
      ? requestProgression.indexOf(currentStatus)
      : -1;
    const targetIndex = requestProgression.indexOf(status);
    if (targetIndex > currentIndex) {
      for (let index = currentIndex + 1; index <= targetIndex; index += 1) {
        const nextStatus = requestProgression[index];
        if (!nextStatus) continue;
        dispatch(
          requestStatusChanged({
            requestId,
            status: nextStatus,
            occurredAt,
          }),
        );
        latestRequestStatus.current = nextStatus;
      }
    } else if (status === "cancelled" || status === "failed") {
      dispatch(
        requestStatusChanged({
          requestId,
          status,
          occurredAt,
        }),
      );
      latestRequestStatus.current = status;
    }
    persistOrderStatus(requestId, status);
  }, [bookingDriverRef, dispatch, persistOrderStatus]);

  const book = useCallback(async (
    vehicleOptionId?: string,
    deliveryDetails?: DeliveryBookingDetails,
    scheduledPickupAt?: string,
    rideOptions?: import("@/type").RideOptions,
    contactNotes?: { pickupNote?: string; dropoffNote?: string },
    promoCode?: string,
    fareTier?: FareTier,
  ) => {
    const resolvedService = serviceOverride ?? service;
    const resolvedPaymentMethod = paymentMethodOverride ?? (await getStoredPaymentMethod());

    if (
      bookingRequestInFlight.current ||
      booking.bookingStatus === "submitting" ||
      booking.requestId
    ) {
      return;
    }
    if (!origin || !destination || !quote || stops.some((stop) => !stop)) {
      dispatch(
        bookingFailed("Choose a pickup and destination and wait for a fare quote.")
      );
      return;
    }
    if (deliveryDetails && deliveryDetails.service !== resolvedService) {
      dispatch(
        bookingFailed(
          `Delivery details service (${deliveryDetails.service}) does not match selected service (${resolvedService}).`
        )
      );
      return;
    }
    bookingRequestInFlight.current = true;
    dispatch(bookingStarted());
    try {
      const result = await createBooking({
        service: resolvedService,
        origin,
        stops: stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
        destination,
        quoteId: quote.id,
        paymentMethod: resolvedPaymentMethod,
        ...(vehicleOptionId ? { vehicleOptionId } : {}),
        ...(deliveryDetails ? { deliveryDetails } : {}),
        ...(scheduledPickupAt ? { scheduledPickupAt } : {}),
        ...(rideOptions ? { rideOptions } : {}),
        ...(contactNotes?.pickupNote?.trim()
          ? { pickupNote: contactNotes.pickupNote.trim() }
          : {}),
        ...(contactNotes?.dropoffNote?.trim()
          ? { dropoffNote: contactNotes.dropoffNote.trim() }
          : {}),
        ...(promoCode?.trim()
          ? { promoCode: promoCode.trim().toUpperCase() }
          : {}),
      });
      const startedAt = new Date().toISOString();
      dispatch(
        bookingSucceeded({
          ...result,
          startedAt,
          quoteId: quote.id,
          fareAmd: quote.fareAmd,
          service: resolvedService,
          ...(fareTier ? { fareTier } : {}),
        }),
      );
      try {
        const tripSnapshot = {
          requestId: result.requestId,
          status: result.status,
          service: resolvedService,
          origin,
          destination,
          startedAt,
          quoteId: quote.id,
          fareAmd: quote.fareAmd,
          ...(fareTier ? { fareTier } : {}),
        };
        await saveActiveTripSnapshot(tripSnapshot);
        await upsertActiveRide(tripSnapshot);
      } catch (cause) {
        console.error("Could not persist the newly created passenger trip.", cause);
      }
      successHaptic();
    } catch (cause) {
      if (cause instanceof AuthRequiredError) {
        dispatch(resetBooking());
      } else {
        const serverMessage =
          cause instanceof ApiError && cause.code === "OUT_OF_SERVICE_AREA"
            ? t("serviceArea.unavailable")
            : cause instanceof Error
              ? cause.message
              : "Unable to request a booking.";
        const isValidationOrConflict =
          cause instanceof ApiError && (cause.status === 400 || cause.status === 409);
        const message = isValidationOrConflict
          ? cause.status === 409
            ? `${serverMessage} Review your route and fare, then try booking again.`
            : `${serverMessage}`
          : serverMessage;
        dispatch(bookingFailed(message));
        if (isValidationOrConflict) {
          Alert.alert(
            cause.status === 409 ? "Booking needs an update" : "Check your trip details",
            message,
            [{ text: "OK" }],
          );
        }
      }
    } finally {
      bookingRequestInFlight.current = false;
    }
  }, [
    booking.bookingStatus,
    booking.requestId,
    destination,
    dispatch,
    origin,
    paymentMethodOverride,
    quote,
    serviceOverride,
    service,
    stops,
    t,
  ]);

  const cancelConfirmed = useCallback(async () => {
    if (!booking.requestId || cancellationInFlight.current) return;
    cancellationInFlight.current = true;
    const requestId = booking.requestId;
    dispatch(bookingCancellationStarted());
    try {
      await cancelBooking(requestId);
      void finishTrackingActivity(requestId, "cancelled").catch((cause: unknown) => {
        console.error("Could not dismiss the cancelled ride Live Activity.", cause);
      });
      dispatch(
        requestStatusChanged({
          requestId,
          status: "cancelled",
          occurredAt: new Date().toISOString(),
        })
      );
      // Only clear the snapshot if it belongs to the finished requestId.
      if (booking.requestId !== requestId) {
        void saveActiveTripSnapshot(null).catch((cause: unknown) => {
          console.error("Could not clear the cancelled passenger trip cache.", cause);
        });
      }
      void removeActiveRide(requestId).catch((cause: unknown) => {
        console.error("Could not remove the cancelled ride from the active list.", cause);
      });
      router.replace(
        bookingService === "moped"
          ? "/services/moped"
          : bookingService === "cargo"
            ? "/services/cargo"
            : "/services/rides",
      );
    } catch (cause) {
      dispatch(
        bookingCancellationFailed(
          cause instanceof Error ? cause.message : "Unable to cancel this booking."
        )
      );
      Alert.alert(
        t("booking.cancelFailedTitle"),
        t("booking.cancelFailedMessage"),
        [{ text: t("common.close"), style: "cancel" }],
      );
    } finally {
      cancellationInFlight.current = false;
    }
  }, [booking.requestId, bookingService, dispatch, router, t]);

  const cancel = useCallback(() => {
    if (!booking.requestId) return;
    Alert.alert(
      "Cancel ride",
      "Are you sure you want to cancel this ride?",
      [
        { text: "Keep Ride", style: "cancel" },
        {
          text: "Confirm Cancellation",
          style: "destructive",
          onPress: () => void cancelConfirmed(),
        },
      ],
      { cancelable: true },
    );
  }, [booking.requestId, cancelConfirmed]);

  useFocusEffect(useCallback(() => {
    const requestId = booking.requestId;
    if (!requestId) return;
    let active = true;
    let socketConnected = false;
    let terminal = false;
    let pollInFlight = false;
    let orderEventVersion = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let matchingTimer: ReturnType<typeof setTimeout> | undefined;
    const clearMatchingTimer = () => {
      if (matchingTimer) {
        clearTimeout(matchingTimer);
        matchingTimer = undefined;
      }
    };
    const armMatchingTimer = () => {
      clearMatchingTimer();
      matchingTimer = setTimeout(() => {
        matchingTimer = undefined;
        void cancelBooking(requestId)
          .then(() => {
            if (!active) return;
            applyStatus(requestId, "cancelled", new Date().toISOString());
            terminal = true;
            clearPollTimer();
          })
          .catch(() => {
            void poll();
          });
      }, RIDE_SEARCH_TIMEOUT_MS);
    };
    const trackAppliedStatus = (status: RequestStatus, occurredAt: string) => {
      applyStatus(requestId, status, occurredAt);
      if (latestRequestStatus.current === "matching") armMatchingTimer();
      else clearMatchingTimer();
    };
    let poll: (force?: boolean) => Promise<void> = async () => undefined;
    const clearPollTimer = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
    };
    const schedulePoll = () => {
      if (!active || socketConnected || terminal || timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        void poll();
      }, 10_000);
    };
    poll = async (force = false) => {
      if (!active || (!force && socketConnected) || terminal || pollInFlight) return;
      pollInFlight = true;
      const requestVersion = orderEventVersion;
      try {
        const result = await getBookingStatus(requestId);
        if (!active || requestVersion !== orderEventVersion) return;
        const occurredAt = new Date().toISOString();
        trackAppliedStatus(result.status, occurredAt);
        if (result.driver) {
          dispatch(
            driverAssigned({
              requestId,
              driver: result.driver,
              location: result.location,
            }),
          );
        }
        dispatch(clearBookingError());
        terminal =
          result.status === "completed" ||
          result.status === "cancelled" ||
          result.status === "failed";
      } catch (cause) {
        if (!active) return;
        dispatch(
          bookingErrorChanged(
            cause instanceof Error
              ? cause.message
              : "Unable to load ride request status.",
          ),
        );
      } finally {
        pollInFlight = false;
        schedulePoll();
      }
    };
    const hydrateAssignedDriver = (expectedEventVersion: number) => {
      void getBookingStatus(requestId, { fresh: true })
        .then((result) => {
          if (!active || expectedEventVersion !== orderEventVersion) return;
          trackAppliedStatus(result.status, new Date().toISOString());
          if (result.driver) {
            dispatch(
              driverAssigned({
                requestId,
                driver: result.driver,
                location: result.location,
              }),
            );
            dispatch(clearBookingError());
          }
        })
        .catch((cause: unknown) => {
          if (!active || expectedEventVersion !== orderEventVersion) return;
          dispatch(
            bookingErrorChanged(
              cause instanceof Error
                ? cause.message
                : "Unable to load the assigned driver details.",
            ),
          );
        });
    };
    const unsubscribe = subscribeToOrderStatus(
      requestId,
      (event) => {
        if (!active) return;
        orderEventVersion += 1;
        const status = requestStatusForOrderStatus(event.status);
        if (status) {
          trackAppliedStatus(status, event.recordedAt);
          if (
            status === "driver_assigned" ||
            status === "en_route" ||
            status === "in_progress"
          ) {
            hydrateAssignedDriver(orderEventVersion);
          }
          terminal = status === "completed" || status === "cancelled" || status === "failed";
          if (terminal) clearPollTimer();
        }
      },
      (state) => {
        const wasConnected = socketConnected;
        socketConnected = state === "connected";
        if (socketConnected) {
          clearPollTimer();
          // Events emitted while the socket was down are never replayed —
          // re-sync the authoritative order state as soon as we reconnect.
          if (!wasConnected) void poll(true);
        } else {
          schedulePoll();
        }
      },
    );
    const appStateSubscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && !terminal) void poll(true);
    });
    void poll();
    return () => {
      active = false;
      clearPollTimer();
      clearMatchingTimer();
      appStateSubscription.remove();
      unsubscribe();
    };
  }, [applyStatus, booking.requestId, dispatch]));

  return {
    ...booking,
    book,
    cancel,
    isSubmitting: booking.bookingStatus === "submitting",
  };
}
