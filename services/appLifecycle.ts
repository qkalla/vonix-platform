import { AppState } from "react-native";
import { refreshApiAccessToken } from "@/services/api";
import { syncActiveOrderState } from "@/store/store";
import { ensureRemoteConfig } from "@/services/promotions";

const FOREGROUND_REFRESH_MS = 2 * 60 * 1000;
const SOFT_RESTART_MS = 20 * 60 * 1000;

let backgroundedAt: number | null = null;
let initialized = false;

/** Registered by feature modules that hold live pricing/catalog state. */
const foregroundRefreshers = new Set<() => void | Promise<void>>();

export function registerForegroundRefresher(
  refresher: () => void | Promise<void>,
): () => void {
  foregroundRefreshers.add(refresher);
  return () => {
    foregroundRefreshers.delete(refresher);
  };
}

async function refreshLiveData(): Promise<void> {
  await Promise.allSettled([
    ...[...foregroundRefreshers].map((refresher) =>
      Promise.resolve().then(() => refresher()),
    ),
    syncActiveOrderState().catch(() => undefined),
    ensureRemoteConfig().catch(() => undefined),
  ]);
}

/**
 * Yandex-style foreground lifecycle:
 *  - < 2 min background: keep screen/cart intact, silently refresh live
 *    prices, branch status and order state on return to foreground.
 *  - 2–20 min: additionally rotate the Ed25519 session via the refresh
 *    token so quotes never hit an expired-token wall.
 *  - > 20 min: clean soft restart — reload the JS bundle so the app
 *    reboots through the loading screen and re-syncs geolocation,
 *    branches and neondb data from scratch.
 */
export function initAppLifecycle(): void {
  if (initialized) return;
  initialized = true;
  AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      if (backgroundedAt === null) backgroundedAt = Date.now();
      return;
    }
    const elapsed =
      backgroundedAt === null ? 0 : Date.now() - backgroundedAt;
    backgroundedAt = null;
    if (elapsed >= SOFT_RESTART_MS) {
      void softRestart();
      return;
    }
    if (elapsed >= FOREGROUND_REFRESH_MS) {
      // Silent session rotation — failures fall back to the normal
      // 401 → refresh path inside api.ts on the next request.
      void refreshApiAccessToken().catch(() => undefined);
    }
    void refreshLiveData();
  });
}

async function softRestart(): Promise<void> {
  try {
    const Updates = await import("expo-updates");
    if (Updates.isEnabled) {
      await Updates.reloadAsync();
      return;
    }
  } catch {
    // expo-updates unavailable (dev client / Expo Go) — fall through.
  }
  // Fallback: force the root layout back through its boot phase by
  // reloading the JS runtime is not possible without expo-updates, so
  // degrade to a full live-data resync instead of a stale session.
  await refreshLiveData();
}
