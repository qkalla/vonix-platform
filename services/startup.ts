import { api, getApiAccessToken } from "@/services/api";
import { hydratePersistedState, syncActiveOrderState } from "@/store/store";
import { initAuthState, isPersistedSignedOut } from "@/services/authState";
import { ensureRemoteConfig } from "@/services/promotions";

const SESSION_PROBE_TIMEOUT_MS = 3_500;
const CONFIG_PREFETCH_TIMEOUT_MS = 4_000;

let resolveDestinationReady: (() => void) | null = null;
const destinationReadyPromise = new Promise<void>((resolve) => {
  resolveDestinationReady = resolve;
});

/**
 * Called by the resolved destination screen (consumer Home, booking map, or
 * an auth entry) once its initial content has loaded. The splash stays
 * visible until this fires, so users never land on a blank screen.
 */
export function markDestinationReady(): void {
  resolveDestinationReady?.();
}

export function whenDestinationReady(): Promise<void> {
  return destinationReadyPromise;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/**
 * Resolves when the app is genuinely ready to leave the splash: persisted
 * trip state hydrated, the stored session token readable, and — for signed-in
 * users — the session verified against the backend. Every step is bounded so
 * a dead network can never trap the user on the splash screen.
 */
export async function whenAppReady(): Promise<void> {
  const persisted = hydratePersistedState();
  const signedOut = await isPersistedSignedOut().catch(() => false);
  const token = signedOut
    ? null
    : await withTimeout(
        getApiAccessToken().catch(() => null),
        SESSION_PROBE_TIMEOUT_MS,
      );
  const probe = token
    ? withTimeout(
        api
          .get<unknown>("/auth/me", {
            authenticated: true,
            retryOnUnauthorized: false,
          })
          .catch(() => null),
        SESSION_PROBE_TIMEOUT_MS,
      )
    : Promise.resolve(null);
  const authInit = withTimeout(initAuthState(), SESSION_PROBE_TIMEOUT_MS * 2);
  // After persisted state hydrates, reconcile the cached active trip with
  // the backend and sweep orphaned Live Activities — bounded so a dead
  // network can never delay the splash.
  const orderSync = withTimeout(
    persisted.then(() => syncActiveOrderState()).catch(() => undefined),
    SESSION_PROBE_TIMEOUT_MS * 2,
  );
  const configPrefetch = withTimeout(
    ensureRemoteConfig().catch(() => undefined),
    CONFIG_PREFETCH_TIMEOUT_MS,
  );
  await Promise.allSettled([persisted, probe, authInit, orderSync, configPrefetch]);
}
