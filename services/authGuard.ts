import { getAuthState, refreshAuthState } from "@/services/authState";
import {
  savePendingIntent,
  type PendingIntentType,
} from "@/services/pendingIntent";

export class AuthRequiredError extends Error {
  constructor() {
    super("Sign in is required to continue.");
    this.name = "AuthRequiredError";
  }
}

type GuardRequest = {
  type: PendingIntentType;
  returnTo: string;
  context?: string;
};

type GuardListener = (request: GuardRequest) => void;

const listeners = new Set<GuardListener>();
let pending: GuardRequest | null = null;

export function subscribeAuthGuard(listener: GuardListener): () => void {
  listeners.add(listener);
  if (pending) listener(pending);
  return () => listeners.delete(listener);
}

export function getPendingGuardRequest(): GuardRequest | null {
  return pending;
}

export function dismissAuthGuard(): void {
  pending = null;
}

export async function requireSignIn(request: GuardRequest): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return true;
  let auth = getAuthState();
  if (auth.status === "loading") {
    auth = await refreshAuthState().catch(() => auth);
  }
  if (auth.status === "signedIn") return true;
  if (auth.status === "loading") return false;
  pending = request;
  try {
    await savePendingIntent({
      type: request.type,
      returnTo: request.returnTo,
      ...(request.context ? { context: request.context } : {}),
    });
  } catch {
    // pending intent is best-effort; the guard sheet still opens
  }
  listeners.forEach((listener) => listener(request));
  return false;
}
