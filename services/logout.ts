import * as SecureStore from "expo-secure-store";
import {
  api,
  bumpSessionEpoch,
  clearApiAccessToken,
  clearApiAuthorizationHeader,
  setApiSignedOutLock,
} from "@/services/api";
import { clearAllUserData, registerUserDataClear } from "@/services/userData";
import { clearPendingIntent } from "@/services/pendingIntent";
import { clearAllDraftBaskets } from "@/services/draftBaskets";
import { clearActiveRides } from "@/services/activeRides";
import { saveActiveTripSnapshot } from "@/services/activeTripStorage";
import { dismissAuthGuard } from "@/services/authGuard";
import { markSignedOut, persistSignedOutState } from "@/services/authState";
import { disconnectTrackingSocket } from "@/services/trackingSocket";
import { store } from "@/store/store";
import { clearSignedOutSession } from "@/store/vonixSlices";

registerUserDataClear(async () => {
  try {
    const mod = await import("@/modules/vonix-live-activities");
    await mod.endAllLiveActivities?.();
  } catch {
    // Live Activity teardown is best-effort.
  }
});

let logoutInFlight: Promise<void> | null = null;

function withLogoutTimeout<T>(promise: Promise<T>, ms = 2_500): Promise<T | void> {
  return Promise.race([
    promise,
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
  ]);
}

export async function signOut(options?: { deactivate?: boolean }): Promise<void> {
  if (logoutInFlight) return logoutInFlight;
  logoutInFlight = (async () => {
    const deactivated = Boolean(options?.deactivate);

    // 1. Atomic synchronous lockdown: advance auth/session epochs, abort any
    // in-flight /auth/me, /auth/refresh, or API calls, disconnect live sockets,
    // and lock API refresh retries before awaiting async storage/network work.
    disconnectTrackingSocket();
    bumpSessionEpoch();
    clearApiAuthorizationHeader();
    setApiSignedOutLock(true);
    dismissAuthGuard();
    markSignedOut(deactivated);
    store.dispatch(clearSignedOutSession());

    const tokenSnapshot = await SecureStore.getItemAsync("vonix.api.accessToken").catch(
      () => null,
    );

    // 2. Immediately delete Keychain/AsyncStorage credentials & drafts and
    // persist explicit signedOut state so no Keychain remnant or focus event
    // can silently restore the previous account.
    await Promise.allSettled([
      persistSignedOutState(deactivated),
      clearApiAccessToken(),
      clearAllUserData(),
      clearAllDraftBaskets(),
      clearPendingIntent(),
      clearActiveRides(),
      saveActiveTripSnapshot(null),
    ]);

    // 3. Best-effort server + Firebase + Live Activity teardown (bounded so
    // offline sign-out completes cleanly and never blocks the user).
    const authHeaders = tokenSnapshot
      ? { Authorization: `Bearer ${tokenSnapshot}` }
      : undefined;

    await Promise.allSettled([
      withLogoutTimeout(
        api
          .post("/auth/logout", undefined, {
            authenticated: false,
            retryOnUnauthorized: false,
            ...(authHeaders ? { headers: authHeaders } : {}),
          })
          .catch(() => undefined),
      ),
      withLogoutTimeout(
        api
          .delete("/routes/push-token", {
            authenticated: false,
            retryOnUnauthorized: false,
            ...(authHeaders ? { headers: authHeaders } : {}),
          })
          .catch(() => undefined),
      ),
      withLogoutTimeout(
        (async () => {
          try {
            const { getAuth } = await import("@react-native-firebase/auth");
            await getAuth().signOut();
          } catch {
            // Firebase sign-out is best-effort.
          }
        })(),
      ),
      withLogoutTimeout(
        (async () => {
          try {
            const mod = await import("@/modules/vonix-live-activities");
            await mod.endAllLiveActivities?.();
          } catch {
            // Live Activity teardown is best-effort.
          }
        })(),
      ),
    ]);

    // Re-assert local signed-out lockdown in case any background handler ran.
    bumpSessionEpoch();
    clearApiAuthorizationHeader();
    setApiSignedOutLock(true);
    await persistSignedOutState(deactivated);
  })().finally(() => {
    logoutInFlight = null;
  });
  return logoutInFlight;
}

export async function performLogout(options?: { deactivate?: boolean }): Promise<void> {
  return signOut(options);
}
