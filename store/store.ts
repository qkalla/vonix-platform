import {
  configureStore,
  createListenerMiddleware,
  isAnyOf,
} from "@reduxjs/toolkit";
import vonixReducer, {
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