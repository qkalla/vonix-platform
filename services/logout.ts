import { api, bumpSessionEpoch } from "@/services/api";
import { clearAllUserData, registerUserDataClear } from "@/services/userData";
import { clearPendingIntent } from "@/services/pendingIntent";
import { markSignedOut } from "@/services/authState";
import { store } from "@/store/store";
import { resetBooking } from "@/store/vonixSlices";

registerUserDataClear(async () => {
  try {
    const mod = await import("@/modules/vonix-live-activities");
    await mod.endAllLiveActivities?.();
  } catch {
    // Live Activity teardown is best-effort.
  }
});

let logoutInFlight: Promise<void> | null = null;

export async function performLogout(options?: { deactivate?: boolean }): Promise<void> {
  if (logoutInFlight) return logoutInFlight;
  logoutInFlight = (async () => {
    bumpSessionEpoch();
    try {
      await api.post("/auth/logout", undefined, {
        authenticated: false,
        retryOnUnauthorized: false,
      });
    } catch {
      // Logout must succeed locally even when the network is gone.
    }
    try {
      await api.delete("/routes/push-token", {
        retryOnUnauthorized: false,
      });
    } catch {
      // Push unregister is best-effort.
    }
    try {
      const { getAuth } = await import("@react-native-firebase/auth");
      await getAuth().signOut();
    } catch {
      // Firebase sign-out is best-effort.
    }
    try {
      const mod = await import("@/modules/vonix-live-activities");
      await mod.endAllLiveActivities?.();
    } catch {
      // Live Activity teardown is best-effort.
    }
    await Promise.allSettled([clearAllUserData(), clearPendingIntent()]);
    store.dispatch(resetBooking());
    markSignedOut(Boolean(options?.deactivate));
  })().finally(() => {
    logoutInFlight = null;
  });
  return logoutInFlight;
}
