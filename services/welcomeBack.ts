import {
  consumeExplicitLoginReady,
  getAuthenticatedUserId,
  isExplicitlySignedOut,
  type AuthState,
} from "@/services/authState";
import { consumePendingIntentForUser } from "@/services/pendingIntent";

export type WelcomeBackResolution = {
  showBanner: boolean;
  returnTo: string | null;
};

/**
 * Gates the "Welcome back — your order is ready" toast & draft resume.
 * Drafts/intents only restore immediately after an explicit, user-completed
 * sign-in matching the draft owner (or pre-login guest intent) — never on
 * sign-out, guest session issuance, passive cold-launch restore, or entering
 * the auth flow.
 */
export async function resolveWelcomeBackDraftResume(input: {
  auth: AuthState;
}): Promise<WelcomeBackResolution> {
  const { auth } = input;
  if (
    auth.status !== "signedIn" ||
    auth.isGuest ||
    auth.deactivated ||
    isExplicitlySignedOut()
  ) {
    return { showBanner: false, returnTo: null };
  }

  if (!consumeExplicitLoginReady()) {
    return { showBanner: false, returnTo: null };
  }

  const userId = getAuthenticatedUserId();
  const intent = await consumePendingIntentForUser(userId).catch(() => null);
  if (!intent) {
    return { showBanner: false, returnTo: null };
  }

  return {
    showBanner: true,
    returnTo: intent.returnTo || null,
  };
}
