import {
  createSelector,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import type {
  CompletedTripSummary,
  Coordinate,
  CargoVehicleClass,
  Driver,
  FareTier,
  RequestStatus,
  RootState,
  RouteQuote,
  ServiceType,
  TripHistoryItem,
  VonixPlace,
  VonixState,
} from "@/type";
import type { ActiveTripSnapshot } from "@/services/activeTripStorage";

const initialState: VonixState = {
  origin: null,
  stops: [],
  destination: null,
  service: "taxi",
  bookingService: null,
  cargoVehicleClass: "small_van",
  driverNavigationMinimized: false,
  quote: null,
  lockedQuoteId: null,
  lockedFareAmd: null,
  lockedFareTier: null,
  quoteStatus: "idle",
  quoteError: null,
  quoteEpoch: 0,
  requestId: null,
  terminalRequestId: null,
  activeStartedAt: null,
  etaAt: null,
  routeDurationSeconds: null,
  completedRequestId: null,
  completedTrip: null,
  requestStatus: null,
  driver: null,
  driverLocation: null,
  rematchGeneration: 0,
  bookingStatus: "idle",
  cancellationPending: false,
  bookingError: null,
  history: [],
};

const requestProgression: readonly RequestStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
  "completed",
];
const outOfOrderStatusError =
  "Received an out-of-order booking status update.";

function canTransitionRequest(
  current: RequestStatus | null,
  next: RequestStatus,
): boolean {
  if (!current || current === next) return false;
  if (current === "completed" || current === "cancelled" || current === "failed") {
    return false;
  }
  if (next === "cancelled" || next === "failed") return true;

  const currentIndex = requestProgression.indexOf(current);
  const nextIndex = requestProgression.indexOf(next);
  // Only the immediate next status in the progression is a valid transition.
  // Skipping ahead (e.g. matching → in_progress) is out of order and must be
  // rejected with bookingError so a stale server event can never advance a
  // terminal or skipped booking.
  return nextIndex === currentIndex + 1;
}

export const vonixSlices = createSlice({
  name: "vonix",
  initialState,
  reducers: {
    setOrigin(state, action: PayloadAction<VonixPlace | null>) {
      const originChanged =
        state.origin?.location.lat !== action.payload?.location.lat ||
        state.origin?.location.lng !== action.payload?.location.lng;
      if (originChanged) {
        state.destination = null;
        state.stops = [];
      }
      state.origin = action.payload;
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    setDestination(state, action: PayloadAction<VonixPlace | null>) {
      state.destination = action.payload;
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    swapRouteEndpoints(state) {
      const previousOrigin = state.origin;
      state.origin = state.destination;
      state.destination = previousOrigin;
      state.stops.reverse();
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    setRouteStop(
      state,
      action: PayloadAction<{ index: number; place: VonixPlace }>,
    ) {
      const { index, place } = action.payload;
      if (index < 0 || index > state.stops.length) return;
      if (index === state.stops.length) return;
      state.stops[index] = place;
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    addRouteStop(state) {
      if (state.stops.length >= 6) return;
      state.stops.push(null);
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    removeRouteStop(state, action: PayloadAction<number>) {
      if (action.payload < 0 || action.payload >= state.stops.length) return;
      state.stops.splice(action.payload, 1);
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    moveRouteStop(
      state,
      action: PayloadAction<{ index: number; direction: -1 | 1 }>,
    ) {
      const targetIndex = action.payload.index + action.payload.direction;
      if (
        action.payload.index < 0 ||
        action.payload.index >= state.stops.length ||
        targetIndex < 0 ||
        targetIndex >= state.stops.length
      ) return;
      [state.stops[action.payload.index], state.stops[targetIndex]] = [
        state.stops[targetIndex]!,
        state.stops[action.payload.index]!,
      ];
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    mergeStoredTripHistory(state, action: PayloadAction<TripHistoryItem[]>) {
      const uniqueTrips = new Map<string, TripHistoryItem>();
      for (const trip of [...state.history, ...action.payload]) {
        if (!uniqueTrips.has(trip.requestId)) {
          uniqueTrips.set(trip.requestId, trip);
        }
      }
      state.history = [...uniqueTrips.values()]
        .sort(
          (left, right) =>
            Date.parse(right.completedAt) - Date.parse(left.completedAt),
        )
        .slice(0, 20);
    },
    updatePlaceDescription(
      state,
      action: PayloadAction<{
        target: "origin" | "destination";
        location: Coordinate;
        description: string;
      }>,
    ) {
      const place = state[action.payload.target];
      if (
        place?.location.lat === action.payload.location.lat &&
        place.location.lng === action.payload.location.lng
      ) {
        place.description = action.payload.description;
      }
    },
    setService(state, action: PayloadAction<ServiceType>) {
      if (state.requestId !== null) return;
      state.service = action.payload;
      if (action.payload !== "taxi") state.stops = [];
      state.quote = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
    },
    setCargoVehicleClass(state, action: PayloadAction<CargoVehicleClass>) {
      state.cargoVehicleClass = action.payload;
    },
    setDriverNavigationMinimized(state, action: PayloadAction<boolean>) {
      state.driverNavigationMinimized = action.payload;
    },
    quoteStarted(state) {
      state.quoteStatus = "loading";
      state.quote = null;
      state.quoteError = null;
    },
    quoteSucceeded(state, action: PayloadAction<RouteQuote>) {
      state.quoteStatus = "ready";
      state.quote = action.payload;
      state.quoteError = null;
    },
    quoteFailed(state, action: PayloadAction<string>) {
      state.quoteStatus = "failed";
      state.quote = null;
      state.quoteError = action.payload;
    },
    bookingStarted(state) {
      state.bookingStatus = "submitting";
      state.bookingError = null;
    },
    bookingCancellationStarted(state) {
      state.cancellationPending = true;
      state.bookingError = null;
    },
    bookingCancellationFailed(state, action: PayloadAction<string>) {
      state.cancellationPending = false;
      state.bookingError = action.payload;
    },
    bookingSucceeded(
      state,
      action: PayloadAction<{
        requestId: string;
        status: RequestStatus;
        startedAt?: string;
        quoteId: string;
        fareAmd: number;
        fareTier?: FareTier;
        service?: ServiceType;
      }>
    ) {
      state.bookingStatus = "active";
      state.cancellationPending = false;
      state.requestId = action.payload.requestId;
      state.terminalRequestId = null;
      state.activeStartedAt = action.payload.startedAt ?? null;
      state.lockedQuoteId = action.payload.quoteId;
      state.lockedFareAmd = action.payload.fareAmd;
      state.lockedFareTier = action.payload.fareTier ?? null;
      state.etaAt = null;
      state.routeDurationSeconds = null;
      state.completedRequestId = null;
      state.completedTrip = null;
      state.requestStatus = action.payload.status;
      state.driver = null;
      state.driverLocation = null;
      state.rematchGeneration = 0;
      state.bookingError = null;
      state.quoteEpoch += 1;
      // Always persist the booking's actual service so a cargo/moped/ride order
      // never leaks onto another service's screen (isTracking gates on it).
      state.bookingService = action.payload.service ?? null;
    },
    restoreActiveTrip(state, action: PayloadAction<ActiveTripSnapshot>) {
      const restoringSameRequest =
        state.requestId === action.payload.requestId;
      state.requestId = action.payload.requestId;
      state.terminalRequestId = null;
      state.activeStartedAt = action.payload.startedAt;
      state.etaAt = action.payload.etaAt ?? null;
      state.routeDurationSeconds = action.payload.routeDurationSeconds ?? null;
      state.requestStatus = action.payload.status;
      state.bookingService = action.payload.service ?? null;
      state.origin = action.payload.origin;
      state.destination = action.payload.destination;
      state.stops = [];
      state.quote = null;
      state.lockedQuoteId =
        action.payload.quoteId ??
        (restoringSameRequest ? state.lockedQuoteId : null);
      state.lockedFareAmd =
        action.payload.fareAmd ??
        (restoringSameRequest ? state.lockedFareAmd : null);
      state.lockedFareTier =
        action.payload.fareTier ??
        (restoringSameRequest ? state.lockedFareTier : null);
      state.quoteStatus = "idle";
      state.quoteEpoch += 1;
      state.driver = null;
      state.driverLocation = null;
      state.rematchGeneration = 0;
      state.bookingStatus = "active";
      state.cancellationPending = false;
      state.bookingError = null;
    },
    requestRematched(state, action: PayloadAction<{ requestId: string }>) {
      if (
        state.requestId !== action.payload.requestId ||
        !state.requestStatus ||
        (state.requestStatus === "matching" && !state.driver) ||
        state.requestStatus === "completed" ||
        state.requestStatus === "cancelled" ||
        state.requestStatus === "failed"
      ) {
        return;
      }
      state.requestStatus = "matching";
      state.driver = null;
      state.driverLocation = null;
      state.etaAt = null;
      state.routeDurationSeconds = null;
      state.rematchGeneration += 1;
      state.bookingStatus = "active";
      state.cancellationPending = false;
      state.bookingError = null;
    },
    bookingEtaUpdated(
      state,
      action: PayloadAction<{
        requestId: string;
        etaAt: string;
        routeDurationSeconds: number;
      }>,
    ) {
      if (
        state.requestId !== action.payload.requestId ||
        !state.requestStatus ||
        state.requestStatus === "completed" ||
        state.requestStatus === "cancelled" ||
        state.requestStatus === "failed"
      ) {
        return;
      }
      state.etaAt = action.payload.etaAt;
      state.routeDurationSeconds = action.payload.routeDurationSeconds;
    },
    bookingFailed(state, action: PayloadAction<string>) {
      state.bookingStatus = "failed";
      state.bookingError = action.payload;
    },
    requestStatusChanged(
      state,
      action: PayloadAction<{
        requestId: string;
        status: RequestStatus;
        occurredAt: string;
      }>
    ) {
      const { requestId, status, occurredAt } = action.payload;
      if (!state.requestId || state.requestId !== requestId) {
        return;
      }
      if (state.requestStatus === status) return;
      if (!canTransitionRequest(state.requestStatus, status)) {
        const currentIndex = state.requestStatus
          ? requestProgression.indexOf(state.requestStatus)
          : -1;
        const nextIndex = requestProgression.indexOf(status);
        if (nextIndex > currentIndex + 1) {
          state.bookingError = outOfOrderStatusError;
        }
        return;
      }
      state.requestStatus = status;
      state.cancellationPending = false;
      if (state.bookingError === outOfOrderStatusError) {
        state.bookingError = null;
      }
      if (status === "completed" && state.requestId && state.origin && state.destination) {
        state.completedRequestId = state.requestId;
        const summary: CompletedTripSummary = {
          requestId: state.requestId,
          service: state.service,
          origin: state.origin,
          destination: state.destination,
          fareAmd: state.quote?.fareAmd ?? state.lockedFareAmd,
          distanceMeters: state.quote?.distanceMeters ?? null,
          durationSeconds: state.quote?.durationSeconds ?? null,
          driver: state.driver
            ? { ...state.driver }
            : null,
          completedAt: occurredAt,
        };
        state.completedTrip = summary;
        const fareAmd = state.quote?.fareAmd ?? state.lockedFareAmd;
        if (fareAmd !== null) {
          const trip: TripHistoryItem = {
            requestId: state.requestId,
            status,
            service: state.service,
            origin: state.origin,
            destination: state.destination,
            fareAmd,
            completedAt: occurredAt,
          };
          if (!state.history.some((item) => item.requestId === trip.requestId)) {
            state.history.unshift(trip);
            state.history.length = Math.min(state.history.length, 20);
          }
        }
      }
      if (
        status === "completed" ||
        status === "cancelled" ||
        status === "failed"
      ) {
        state.bookingStatus = "idle";
        state.cancellationPending = false;
        state.terminalRequestId = requestId;
        state.requestId = null;
        state.bookingService = null;
        state.quote = null;
        state.lockedQuoteId = null;
        state.lockedFareAmd = null;
        state.lockedFareTier = null;
        state.quoteStatus = "idle";
        state.quoteError = null;
        state.quoteEpoch += 1;
        state.activeStartedAt = null;
        state.etaAt = null;
        state.routeDurationSeconds = null;
        state.driver = null;
        state.driverLocation = null;
      }
    },
    driverAssigned(
      state,
      action: PayloadAction<{
        requestId: string;
        driver: Driver;
        location: Coordinate | null;
      }>
    ) {
      if (
        !state.requestId ||
        state.requestId !== action.payload.requestId ||
        state.requestStatus === "completed" ||
        state.requestStatus === "cancelled" ||
        state.requestStatus === "failed"
      ) {
        return;
      }
      if (state.driver && state.driver.id !== action.payload.driver.id) {
        return;
      }
      if (state.driver) {
        state.driverLocation =
          action.payload.location ?? state.driverLocation;
        return;
      }
      state.driver = action.payload.driver;
      state.driverLocation = action.payload.location;
    },
    driverLocationChanged(
      state,
      action: PayloadAction<{ requestId: string; location: Coordinate }>
    ) {
      if (
        !state.requestId ||
        state.requestId !== action.payload.requestId ||
        !state.driver ||
        state.requestStatus === "completed" ||
        state.requestStatus === "cancelled" ||
        state.requestStatus === "failed"
      ) {
        return;
      }
      state.driverLocation = action.payload.location;
    },
    bookingErrorChanged(state, action: PayloadAction<string>) {
      state.bookingError = action.payload;
    },
    clearBookingError(state) {
      state.bookingError = null;
    },
    orderReadyForRating(state, action: PayloadAction<string>) {
      if (!state.completedRequestId) {
        state.completedRequestId = action.payload;
      }
    },
    resetBooking(state) {
      state.requestId = null;
      state.terminalRequestId = null;
      state.activeStartedAt = null;
      state.etaAt = null;
      state.routeDurationSeconds = null;
      state.completedRequestId = null;
      state.completedTrip = null;
      state.requestStatus = null;
      state.bookingService = null;
      state.lockedQuoteId = null;
      state.lockedFareAmd = null;
      state.lockedFareTier = null;
      state.driver = null;
      state.driverLocation = null;
      state.rematchGeneration = 0;
      state.bookingStatus = "idle";
      state.cancellationPending = false;
      state.bookingError = null;
    },
    /** Full session reset for a dead/finished trip: unlike resetBooking this
     *  also clears the route form so no stale polyline can re-render. */
    clearTripSession(state) {
      state.origin = null;
      state.stops = [];
      state.destination = null;
      state.quote = null;
      state.lockedQuoteId = null;
      state.lockedFareAmd = null;
      state.lockedFareTier = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
      state.quoteEpoch += 1;
      state.requestId = null;
      state.terminalRequestId = null;
      state.activeStartedAt = null;
      state.etaAt = null;
      state.routeDurationSeconds = null;
      state.completedRequestId = null;
      state.completedTrip = null;
      state.requestStatus = null;
      state.bookingService = null;
      state.driver = null;
      state.driverLocation = null;
      state.rematchGeneration = 0;
      state.bookingStatus = "idle";
      state.cancellationPending = false;
      state.bookingError = null;
    },
    clearSignedOutSession(state) {
      state.origin = null;
      state.stops = [];
      state.destination = null;
      state.quote = null;
      state.lockedQuoteId = null;
      state.lockedFareAmd = null;
      state.lockedFareTier = null;
      state.quoteStatus = "idle";
      state.quoteError = null;
      state.quoteEpoch += 1;
      state.requestId = null;
      state.terminalRequestId = null;
      state.activeStartedAt = null;
      state.etaAt = null;
      state.routeDurationSeconds = null;
      state.completedRequestId = null;
      state.completedTrip = null;
      state.requestStatus = null;
      state.driver = null;
      state.driverLocation = null;
      state.rematchGeneration = 0;
      state.bookingStatus = "idle";
      state.cancellationPending = false;
      state.bookingError = null;
      state.history = [];
    },
    dismissCompletedRideRating(state) {
      state.completedRequestId = null;
      state.completedTrip = null;
    },
  },
});

export const {
  setOrigin,
  setDestination,
  setRouteStop,
  swapRouteEndpoints,
  addRouteStop,
  removeRouteStop,
  moveRouteStop,
  mergeStoredTripHistory,
  updatePlaceDescription,
  setService,
  setCargoVehicleClass,
  setDriverNavigationMinimized,
  quoteStarted,
  quoteSucceeded,
  quoteFailed,
  bookingStarted,
  bookingCancellationStarted,
  bookingCancellationFailed,
  bookingSucceeded,
  restoreActiveTrip,
  requestRematched,
  bookingEtaUpdated,
  bookingFailed,
  requestStatusChanged,
  driverAssigned,
  driverLocationChanged,
  bookingErrorChanged,
  clearBookingError,
  orderReadyForRating,
  resetBooking,
  clearTripSession,
  clearSignedOutSession,
  dismissCompletedRideRating,
} = vonixSlices.actions;

export const selectOrigin = (state: RootState) => state.vonix.origin;
export const selectRouteStops = (state: RootState) => state.vonix.stops;
export const selectDestination = (state: RootState) =>
  state.vonix.destination;
export const selectService = (state: RootState) => state.vonix.service;
export const selectBookingService = (state: RootState) =>
  state.vonix.bookingService;
export const selectCargoVehicleClass = (state: RootState) =>
  state.vonix.cargoVehicleClass;
export const selectDriverNavigationMinimized = (state: RootState) =>
  state.vonix.driverNavigationMinimized;
export const selectQuote = (state: RootState) => state.vonix.quote;
export const selectQuoteStatus = (state: RootState) =>
  state.vonix.quoteStatus;
export const selectQuoteError = (state: RootState) =>
  state.vonix.quoteError;
export const selectQuoteEpoch = (state: RootState) => state.vonix.quoteEpoch;
export const selectTripHistory = (state: RootState) => state.vonix.history;
export const selectBooking = createSelector(  [
    (state: RootState) => state.vonix.requestId,
    (state: RootState) => state.vonix.terminalRequestId,
    (state: RootState) => state.vonix.completedRequestId,
    (state: RootState) => state.vonix.completedTrip,
    (state: RootState) => state.vonix.requestStatus,
    (state: RootState) => state.vonix.etaAt,
    (state: RootState) => state.vonix.routeDurationSeconds,
    (state: RootState) => state.vonix.driver,
    (state: RootState) => state.vonix.driverLocation,
    (state: RootState) => state.vonix.bookingStatus,
    (state: RootState) => state.vonix.cancellationPending,
    (state: RootState) => state.vonix.bookingError,
    (state: RootState) => state.vonix.rematchGeneration,
    (state: RootState) => state.vonix.lockedQuoteId,
    (state: RootState) => state.vonix.lockedFareAmd,
    (state: RootState) => state.vonix.lockedFareTier,
    (state: RootState) => state.vonix.service,
    (state: RootState) => state.vonix.bookingService,
  ],
  (
    requestId,
    terminalRequestId,
    completedRequestId,
    completedTrip,
    requestStatus,
    etaAt,
    routeDurationSeconds,
    driver,
    driverLocation,
    bookingStatus,
    cancellationPending,
    bookingError,
    rematchGeneration,
    lockedQuoteId,
    lockedFareAmd,
    lockedFareTier,
    service,
    bookingService,
  ) => ({
    requestId,
    terminalRequestId,
    completedRequestId,
    completedTrip,
    requestStatus,
    etaAt,
    routeDurationSeconds,
    driver,
    driverLocation,
    bookingStatus,
    cancellationPending,
    bookingError,
    rematchGeneration,
    lockedQuoteId,
    lockedFareAmd,
    lockedFareTier,
    service,
    bookingService,
  })
);

export default vonixSlices.reducer;
