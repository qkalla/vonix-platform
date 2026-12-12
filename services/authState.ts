import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  api,
  ApiError,
  getApiAccessToken,
  getSessionEpoch,
  setApiSignedOutLock,
} from "@/services/api";

export type AuthStatus = "loading" | "signedOut" | "signedIn";

export type AuthState = {
  status: AuthStatus;
  isGuest: boolean;
  deactivated: boolean;
};

let state: AuthState = { status: "loading", isGuest: true, deactivated: false };
const listeners = new Set<() => void>();
let refreshPromise: Promise<void> | null = null;
let initialized = false;
let authEpoch = 0;
let persistedSignedOutFlag = false;
let explicitLoginPendingBanner = false;
let currentUserId: string | null = null;
let activeRefreshController: AbortController | null = null;

const AUTH_CACHE_KEY = "vonix.auth.cache";
const SIGNED_OUT_FLAG_KEY = "vonix.auth.signedOut";

type AuthCache = { isGuest?: boolean; deactivated?: boolean; signedOut?: boolean; userId?: string | null };

async function readAuthCache(): Promise<AuthCache | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthCache;
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

async function writeAuthCache(cache: AuthCache): Promise<void> {
  try {
    await AsyncStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Cache is best-effort; auth state still resolves from the network.
  }
}

export async function isPersistedSignedOut(): Promise<boolean> {
  if (persistedSignedOutFlag) return true;
  try {
    const asyncFlag = await AsyncStorage.getItem(SIGNED_OUT_FLAG_KEY);
    if (asyncFlag === "1") {
      persistedSignedOutFlag = true;
      return true;
    }
  } catch {
    // Ignore storage read errors.
  }
  try {
    const secureFlag = await SecureStore.getItemAsync(SIGNED_OUT_FLAG_KEY);
    if (secureFlag === "1") {
      persistedSignedOutFlag = true;
      return true;
    }
  } catch {
    // Ignore SecureStore read errors for secondary flags.
  }
  const cache = await readAuthCache();
  if (cache?.signedOut === true) {
    persistedSignedOutFlag = true;
    return true;
  }
  return false;
}

export async function persistSignedOutState(deactivated = false): Promise<void> {
  authEpoch += 1;
  if (activeRefreshController) {
    activeRefreshController.abort();
    activeRefreshController = null;
  }
  refreshPromise = null;
  initialized = false;
  persistedSignedOutFlag = true;
  explicitLoginPendingBanner = false;
  currentUserId = null;
  setApiSignedOutLock(true);
  emit({ status: "signedOut", isGuest: true, deactivated });
  await Promise.allSettled([
    AsyncStorage.setItem(SIGNED_OUT_FLAG_KEY, "1"),
    SecureStore.setItemAsync(SIGNED_OUT_FLAG_KEY, "1"),
    writeAuthCache({ isGuest: true, deactivated, signedOut: true, userId: null }),
  ]);
}

export async function clearSignedOutState(): Promise<void> {
  persistedSignedOutFlag = false;
  setApiSignedOutLock(false);
  await Promise.allSettled([
    AsyncStorage.removeItem(SIGNED_OUT_FLAG_KEY),
    SecureStore.deleteItemAsync(SIGNED_OUT_FLAG_KEY),
  ]);
}

export function getAuthEpoch(): number {
  return authEpoch;
}

export function bumpAuthEpoch(): number {
  authEpoch += 1;
  if (activeRefreshController) {
    activeRefreshController.abort();
    activeRefreshController = null;
  }
  refreshPromise = null;
  return authEpoch;
}

export function getAuthenticatedUserId(): string | null {
  return currentUserId;
}

export function isExplicitlySignedOut(): boolean {
  return persistedSignedOutFlag || state.status === "signedOut";
}

export function consumeExplicitLoginReady(): boolean {
  if (
    !explicitLoginPendingBanner ||
    persistedSignedOutFlag ||
    state.status !== "signedIn" ||
    state.isGuest
  ) {
    return false;
  }
  explicitLoginPendingBanner = false;
  return true;
}

function emit(next: AuthState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthState(): AuthState {
  return state;
}

export function useAuthState(): AuthState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export async function refreshAuthState(): Promise<AuthState> {
  if (!refreshPromise) {
    const startAuthEpoch = authEpoch;
    const startSessionEpoch = getSessionEpoch();
    refreshPromise = (async () => {
      if (await isPersistedSignedOut()) {
        setApiSignedOutLock(true);
        if (startAuthEpoch === authEpoch && startSessionEpoch === getSessionEpoch()) {
          emit({ status: "signedOut", isGuest: true, deactivated: state.deactivated });
        }
        return;
      }
      const token = await getApiAccessToken().catch(() => null);
      if (
        startAuthEpoch !== authEpoch ||
        startSessionEpoch !== getSessionEpoch() ||
        persistedSignedOutFlag
      ) {
        return;
      }
      if (!token) {
        emit({ status: "signedOut", isGuest: true, deactivated: false });
        return;
      }
      const controller = new AbortController();
      activeRefreshController = controller;
      const timeoutTimer = setTimeout(
        () => controller.abort(new Error("Auth check timed out.")),
        15_000,
      );
      try {
        const payload = await api.get<{ user?: { id?: string; isGuest?: boolean } }>("/auth/me", {
          retryOnUnauthorized: false,
          signal: controller.signal,
        });
        if (
          startAuthEpoch !== authEpoch ||
          startSessionEpoch !== getSessionEpoch() ||
          persistedSignedOutFlag
        ) {
          return;
        }
        // Only an explicit isGuest:true marks a guest. Backends that predate
        // the flag omit it entirely — those accounts are always registered.
        const isGuest = payload.user?.isGuest === true;
        const userId =
          typeof payload.user?.id === "string" && payload.user.id.trim().length > 0
            ? payload.user.id
            : null;
        currentUserId = isGuest ? null : userId;
        void writeAuthCache({
          isGuest,
          signedOut: isGuest ? persistedSignedOutFlag : false,
          ...(isGuest ? {} : { userId }),
        });
        emit({
          status: isGuest ? "signedOut" : "signedIn",
          isGuest,
          deactivated: false,
        });
      } catch (error) {
        if (
          startAuthEpoch !== authEpoch ||
          startSessionEpoch !== getSessionEpoch() ||
          persistedSignedOutFlag
        ) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          currentUserId = null;
          emit({ status: "signedOut", isGuest: true, deactivated: false });
        } else if (
          error instanceof ApiError &&
          (error.code === "ACCOUNT_SUSPENDED" || error.code === "ACCOUNT_DEACTIVATED")
        ) {
          currentUserId = null;
          emit({ status: "signedOut", isGuest: true, deactivated: true });
        } else if (state.status !== "signedIn") {
          // Transient failure (offline, 5xx): never downgrade a session that
          // just authenticated — real 401/403s are handled above.
          emit({ status: "signedOut", isGuest: true, deactivated: false });
        }
      } finally {
        clearTimeout(timeoutTimer);
        if (activeRefreshController === controller) {
          activeRefreshController = null;
        }
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  await refreshPromise;
  return state;
}

export function markSignedIn(userId?: string | null): void {
  persistedSignedOutFlag = false;
  explicitLoginPendingBanner = true;
  if (userId !== undefined) currentUserId = userId;
  setApiSignedOutLock(false);
  void AsyncStorage.removeItem(SIGNED_OUT_FLAG_KEY).catch(() => undefined);
  void SecureStore.deleteItemAsync(SIGNED_OUT_FLAG_KEY).catch(() => undefined);
  void writeAuthCache({
    isGuest: false,
    signedOut: false,
    ...(currentUserId ? { userId: currentUserId } : {}),
  });
  emit({ status: "signedIn", isGuest: false, deactivated: false });
}

export function markSignedOut(deactivated = false): void {
  bumpAuthEpoch();
  initialized = false;
  explicitLoginPendingBanner = false;
  currentUserId = null;
  emit({ status: "signedOut", isGuest: true, deactivated });
}

/**
 * Persist the guest flag at the moment a guest token is issued. Without this,
 * the next cold start sees a stored token with no cache and optimistically
 * renders signedIn until /auth/me resolves — the auto-reconnect leak.
 */
export async function noteGuestSessionToken(): Promise<void> {
  explicitLoginPendingBanner = false;
  currentUserId = null;
  await writeAuthCache({ isGuest: true, signedOut: persistedSignedOutFlag });
  emit({ status: "signedOut", isGuest: true, deactivated: false });
}

export async function initAuthState(): Promise<void> {
  if (initialized) return;
  initialized = true;
  const startAuthEpoch = authEpoch;
  const startSessionEpoch = getSessionEpoch();
  if (await isPersistedSignedOut()) {
    setApiSignedOutLock(true);
    if (startAuthEpoch === authEpoch && startSessionEpoch === getSessionEpoch()) {
      currentUserId = null;
      emit({ status: "signedOut", isGuest: true, deactivated: false });
    }
    return;
  }
  // Fast local hydration first: resolve out of "loading" from the stored
  // token + cached guest flag so the first post-splash frame is correct.
  // /auth/me then revalidates silently in the background.
  const [token, cache] = await Promise.all([
    getApiAccessToken().catch(() => null),
    readAuthCache(),
  ]);
  if (
    startAuthEpoch !== authEpoch ||
    startSessionEpoch !== getSessionEpoch() ||
    persistedSignedOutFlag
  ) {
    return;
  }
  if (!token) {
    emit({ status: "signedOut", isGuest: true, deactivated: false });
    return;
  }
  if (cache?.isGuest === true || cache?.signedOut === true || cache === null) {
    // Guest token, signed-out marker, or a token with no guest-flag cache
    // (ambiguous — could be a legacy guest session). Stay signedOut until
    // /auth/me proves a registered account; never promote an anonymous token
    // to signedIn.
    emit({ status: "signedOut", isGuest: true, deactivated: false });
  } else {
    // Optimistic signed-in: cache explicitly recorded a registered session.
    // Passive restore never sets explicitLoginPendingBanner.
    currentUserId = cache.userId ?? null;
    emit({ status: "signedIn", isGuest: false, deactivated: false });
  }
  void refreshAuthState();
}
