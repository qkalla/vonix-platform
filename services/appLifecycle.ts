import { AppState } from "react-native";
import { refreshApiAccessToken } from "@/services/api";
import { syncActiveOrderState } from "@/store/store";
import { ensureRemoteConfig } from "@/services/promotions";

const FOREGROUND_REFRESH_MS = 2 * 60 * 1000;

let backgroundedAt: number | null = null;
let initialized = false;
const FOREGROUND_RESUME_TIMEOUT_MS = 4_000;

export type AppLifecycleState = {
  bootReady: boolean;
  appState: "active" | "background" | "inactive" | "unknown" | "extension";
};

export type AppLifecycleEvent =
  | { type: "COLD_START" }
  | { type: "APP_STATE_CHANGED"; appState: "active" | "background" | "inactive" | "unknown" | "extension" }
  | { type: "REFRESH_TIMEOUT" }
  | { type: "UNAUTHORIZED" }
  | { type: "ONLINE" }
  | { type: "OFFLINE" };

export function appLifecycle(
  state: AppLifecycleState,
  event: AppLifecycleEvent,
): AppLifecycleState {
  if (event.type === "COLD_START") {
    return { ...state, bootReady: true };
  }
  if (event.type === "APP_STATE_CHANGED") {
    return { ...state, appState: event.appState };
  }
  if (event.type === "UNAUTHORIZED") {
    return { ...state, bootReady: false, appState: "active" };
  }
  return state;
}

async function withForegroundRefreshTimeout(
  work: Promise<unknown>,
): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), FOREGROUND_RESUME_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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
  await withForegroundRefreshTimeout(
    Promise.allSettled([
      ...[...foregroundRefreshers].map((refresher) =>
        Promise.resolve().then(() => refresher()),
      ),
      syncActiveOrderState().catch(() => undefined),
      ensureRemoteConfig().catch(() => undefined),
    ]),
  );
}

/**
 * Foreground lifecycle:
 *  - keep screen/cart intact on short background periods
 *  - refresh live data with a hard 4 second timeout
 *  - rotate the session after 2 minutes
 *  - never reset the app to a full-screen splash
 */
export function initAppLifecycle(): void {
  if (initialized) return;
  initialized = true;
  let lifecycleState: AppLifecycleState = {
    bootReady: false,
    appState: AppState.currentState,
  };
  lifecycleState = appLifecycle(lifecycleState, { type: "COLD_START" });
  if (__DEV__) {
    let watchdogLastTick = Date.now();
    const watchdog = setInterval(() => {
      if (AppState.currentState !== "active") return;
      const now = Date.now();
      if (now - watchdogLastTick > 500) {
        console.warn("[Vonix] JS thread blocked for more than 500 ms.");
      }
      watchdogLastTick = now;
    }, 250);
    AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        watchdogLastTick = Date.now();
      }
    });
  }
  AppState.addEventListener("change", (state) => {
    lifecycleState = appLifecycle(lifecycleState, {
      type: "APP_STATE_CHANGED",
      appState: state,
    });
    if (state !== "active") {
      if (backgroundedAt === null) backgroundedAt = Date.now();
      return;
    }
    const elapsed =
      backgroundedAt === null ? 0 : Date.now() - backgroundedAt;
    backgroundedAt = null;
    if (elapsed >= FOREGROUND_REFRESH_MS) {
      // Silent session rotation — failures fall back to the normal
      // 401 → refresh path inside api.ts on the next request.
      void withForegroundRefreshTimeout(
        refreshApiAccessToken().catch(() => undefined),
      );
    }
    void refreshLiveData();
  });
}
