import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, ApiError, getApiAccessToken } from "@/services/api";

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

const AUTH_CACHE_KEY = "vonix.auth.cache";

type AuthCache = { isGuest?: boolean; deactivated?: boolean };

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
    refreshPromise = (async () => {
      const token = await getApiAccessToken().catch(() => null);
      if (!token) {
        emit({ status: "signedOut", isGuest: true, deactivated: false });
        return;
      }
      try {
        const payload = await api.get<{ user?: { isGuest?: boolean } }>("/auth/me", {
          retryOnUnauthorized: false,
        });
        // Only an explicit isGuest:true marks a guest. Backends that predate
        // the flag omit it entirely — those accounts are always registered.
        const isGuest = payload.user?.isGuest === true;
        void writeAuthCache({ isGuest });
        emit({
          status: isGuest ? "signedOut" : "signedIn",
          isGuest,
          deactivated: false,
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          emit({ status: "signedOut", isGuest: true, deactivated: false });
        } else if (error instanceof ApiError && error.code === "ACCOUNT_SUSPENDED") {
          emit({ status: "signedOut", isGuest: true, deactivated: true });
        } else if (state.status !== "signedIn") {
          // Transient failure (offline, 5xx): never downgrade a session that
          // just authenticated — real 401/403s are handled above.
          emit({ status: "signedOut", isGuest: true, deactivated: false });
        }
      }
    })().finally(() => {
      refreshPromise = null;
    });
  }
  await refreshPromise;
  return state;
}

export function markSignedIn(): void {
  emit({ status: "signedIn", isGuest: false, deactivated: false });
}

export function markSignedOut(deactivated = false): void {
  emit({ status: "signedOut", isGuest: true, deactivated });
}

/**
 * Persist the guest flag at the moment a guest token is issued. Without this,
 * the next cold start sees a stored token with no cache and optimistically
 * renders signedIn until /auth/me resolves — the auto-reconnect leak.
 */
export async function noteGuestSessionToken(): Promise<void> {
  await writeAuthCache({ isGuest: true });
  emit({ status: "signedOut", isGuest: true, deactivated: false });
}

export async function initAuthState(): Promise<void> {
  if (initialized) return;
  initialized = true;
  // Fast local hydration first: resolve out of "loading" from the stored
  // token + cached guest flag so the first post-splash frame is correct.
  // /auth/me then revalidates silently in the background.
  const [token, cache] = await Promise.all([
    getApiAccessToken().catch(() => null),
    readAuthCache(),
  ]);
  if (!token) {
    emit({ status: "signedOut", isGuest: true, deactivated: false });
    return;
  }
  if (cache?.isGuest === true || cache === null) {
    // Guest token, or a token with no guest-flag cache (ambiguous — could be
    // a legacy guest session). Stay signedOut until /auth/me proves a
    // registered account; never promote an anonymous token to signedIn.
    emit({ status: "signedOut", isGuest: true, deactivated: false });
  } else {
    // Optimistic signed-in: cache explicitly recorded a registered session.
    emit({ status: "signedIn", isGuest: false, deactivated: false });
  }
  void refreshAuthState();
}
