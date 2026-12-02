import { useSyncExternalStore } from "react";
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

export async function initAuthState(): Promise<void> {
  if (initialized) return;
  initialized = true;
  await refreshAuthState();
}
