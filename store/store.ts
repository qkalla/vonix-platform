import {
  configureStore,
  createListenerMiddleware,
  isAnyOf,
} from "@reduxjs/toolkit";
import vonixReducer, {
  clearTripSession,
  mergeStoredTripHistory,
  requestRematched,
  requestStatusChanged,
  restoreActiveTrip,
  bookingSucceeded,
  bookingEtaUpdated,
  resetBooking,
  clearSignedOutSession,
  selectTripHistory,
} from "./vonixSlices";
import {
  loadStoredTripHistory,
  saveStoredTripHistory,
} from "@/services/tripHistoryStorage";
import type { RootState as VonixRootState } from "@/type";
import {
  loadActiveTripSnapshot,
  saveActiveTripSnapshot,
} from "@/services/activeTripStorage";
import { ApiError } from "@/services/api";
import { finishTrackingActivity } from "@/services/liveActivity";
import { endAllLiveActivities } from "@/modules/vonix-live-activities";
import {
  getBookingStatus,
  getCustomerOrders,
  isActiveCustomerOrder,
} from "@/services/vonixApi";
import { getAuthState, isExplicitlySignedOut } from "@/services/authState";

const historyPersistence = createListenerMiddleware<VonixRootState>();

historyPersistence.startListening({
  matcher: isAnyOf(
    bookingSucceeded,
    requestStatusChanged,
    requestRematched,
    resetBooking,
    clearSignedOutSession,
    bookingEtaUpdated,
  ),
  effect: async (action, listenerApi) => {
    if (
      requestStatusChanged.match(action) &&
      action.payload.status === "completed"
    ) {
      try {
        await saveStoredTripHistory(selectTripHistory(listenerApi.getState()));
      } catch (cause) {
        console.error("Could not persist completed trip history.", cause);
      }
    }

    try {
      const state = listenerApi.getState().vonix;
      const activeStatuses = [
        "matching",
        "driver_assigned",
        "en_route",
        "in_progress",
      ] as const;
      const snapshot =
        state.requestId &&
        state.requestStatus &&
        activeStatuses.includes(state.requestStatus as (typeof activeStatuses)[number]) &&
        state.activeStartedAt &&
        state.origin &&
        state.destination
          ? {
              requestId: state.requestId,
              status: state.requestStatus as (typeof activeStatuses)[number],
              service: state.service,
              origin: state.origin,
              destination: state.destination,
              startedAt: state.activeStartedAt,
              ...(state.lockedQuoteId
                ? { quoteId: state.lockedQuoteId }
                : {}),
              ...(state.lockedFareAmd !== null
                ? { fareAmd: state.lockedFareAmd }
                : {}),
              ...(state.lockedFareTier
                ? { fareTier: state.lockedFareTier }
                : {}),
              ...(state.etaAt ? { etaAt: state.etaAt } : {}),
              ...(state.routeDurationSeconds === null
                ? {}
                : { routeDurationSeconds: state.routeDurationSeconds }),
            }
          : null;
      await saveActiveTripSnapshot(snapshot);
    } catch (cause) {
      console.error("Could not persist active passenger trip.", cause);
    }
  },
});

export const store = configureStore({
  reducer: {
    vonix: vonixReducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware().prepend(historyPersistence.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export async function hydrateTripHistory(): Promise<void> {
  try {
    store.dispatch(mergeStoredTripHistory(await loadStoredTripHistory()));
  } catch (cause) {
    console.error("Could not load saved trip history.", cause);
  }
}

export async function hydrateActiveTrip(): Promise<void> {
  try {
    const snapshot = await loadActiveTripSnapshot();
    if (snapshot) store.dispatch(restoreActiveTrip(snapshot));
  } catch (cause) {
    console.error("Could not restore the saved passenger trip.", cause);
  }
}

const ACTIVE_REQUEST_STATUSES = new Set([
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
]);

/**
 * The persisted active-trip snapshot is only a cache. On launch/foreground
 * we revalidate it against the backend: if the order is terminal or gone,
 * the whole trip session (request, route form, polyline source) is cleared
 * so a cancelled ride can never resurrect as "Finding nearest driver".
 */
export async function reconcileActiveTripWithServer(): Promise<void> {
  const state = store.getState().vonix;
  if (
    !state.requestId ||
    !state.requestStatus ||
    !ACTIVE_REQUEST_STATUSES.has(state.requestStatus)
  ) {
    return;
  }
  const requestId = state.requestId;
  const endOrphanedActivity = (finalStatus: string) => {
    void finishTrackingActivity(requestId, finalStatus).catch(() => undefined);
  };
  try {
    const result = await getBookingStatus(requestId, { fresh: true });
    if (
      result.status === "completed" ||
      result.status === "cancelled" ||
      result.status === "failed"
    ) {
      endOrphanedActivity(
        result.status === "completed" ? "COMPLETED" : result.status.toUpperCase(),
      );
      store.dispatch(clearTripSession());
      return;
    }
    // Server still active — make sure local status reflects reality.
    if (result.status !== state.requestStatus) {
      store.dispatch(
        requestStatusChanged({
          requestId,
          status: result.status,
          occurredAt: new Date().toISOString(),
        }),
      );
    }
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404) {
      endOrphanedActivity("CANCELLED");
      store.dispatch(clearTripSession());
    }
    // Network/other failures keep the local snapshot — never wipe state
    // just because the server is unreachable.
  }
}

/**
 * Launch/foreground sync: reconcile the local active trip, then — when the
 * backend reports zero active orders — end every orphaned iOS Live
 * Activity left over from previous sessions.
 */
export async function syncActiveOrderState(): Promise<void> {
  await reconcileActiveTripWithServer().catch(() => undefined);
  const auth = getAuthState();
  if (
    auth.status !== "signedIn" ||
    auth.isGuest ||
    auth.deactivated ||
    isExplicitlySignedOut()
  ) {
    return;
  }
  try {
    const orders = await getCustomerOrders(20);
    const hasActive = orders.some((order) =>
      isActiveCustomerOrder(order.status),
    );
    if (!hasActive) {
      await endAllLiveActivities();
    }
  } catch {
    // Offline or unauthenticated — leave Live Activities untouched.
  }
}

let persistedHydration: Promise<void> | null = null;

/** Single shared hydration pass — Layout and the startup readiness gate both
 * await this so persisted state is loaded exactly once. */
export function hydratePersistedState(): Promise<void> {
  if (!persistedHydration) {
    persistedHydration = Promise.allSettled([
      hydrateTripHistory(),
      hydrateActiveTrip(),
    ]).then(() => undefined);
  }
  return persistedHydration;
}