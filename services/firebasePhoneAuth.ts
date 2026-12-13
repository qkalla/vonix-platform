import { getAuth, signInWithPhoneNumber, PhoneAuthProvider, signInWithCredential } from "@react-native-firebase/auth";
import { api, ApiError } from "@/services/api";
import { markSignedIn, refreshAuthState } from "@/services/authState";
import { bumpSessionEpoch, setApiAccessToken, setApiRefreshToken } from "@/services/api";
import { initializeFirebaseSafely } from "@/services/firebase";

export type FirebasePhoneAppSource = "business" | "vonix";

export type FirebasePhoneIntent = "signin" | "signup";

export type FirebasePhoneSession = {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  appSource: FirebasePhoneAppSource;
  isNewUser?: boolean;
};

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Firebase phone verification returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

/**
 * Step 1 — Firebase sends the SMS and returns a verification id.
 * Requires google-services.json / GoogleService-Info.plist for
 * vonix-armenia and Firebase App Check where configured.
 */
export async function sendFirebasePhoneOtp(
  e164Phone: string,
): Promise<string> {
  await initializeFirebaseSafely();
  try {
    const confirmation = await signInWithPhoneNumber(getAuth(), e164Phone);
    return confirmation.verificationId;
  } catch (cause) {
    throw new Error(friendlyFirebaseAuthError(cause), { cause });
  }
}

/**
 * signInWithPhoneNumber surfaces raw Firebase codes like
 * auth/internal-error when the reCAPTCHA/Safari verification is
 * interrupted (flaky cellular, VPN, ad-blocker, or Firebase outage).
 * Map them to actionable messages; callers show cause.message directly.
 */
export function friendlyFirebaseAuthError(cause: unknown): string {
  const raw =
    typeof cause === "object" && cause !== null && "code" in cause
      ? String((cause as { code?: unknown }).code ?? "")
      : "";
  const message = cause instanceof Error ? cause.message : String(cause ?? "");
  const haystack = `${raw} ${message}`.toLowerCase();
  if (haystack.includes("internal-error") || haystack.includes("internal_error")) {
    return "SMS verification was interrupted. Check your connection and try again — if it keeps failing, restart the app once.";
  }
  if (haystack.includes("too-many-requests") || haystack.includes("quota")) {
    return "Too many verification attempts. Wait a few minutes and try again.";
  }
  if (haystack.includes("invalid-phone-number")) {
    return "That phone number is not valid. Check the country code and digits.";
  }
  if (
    haystack.includes("network-request-failed") ||
    haystack.includes("network_error") ||
    haystack.includes("unavailable")
  ) {
    return "Could not reach the verification service. Check your connection and try again.";
  }
  return message || "Could not send the verification code. Try again.";
}

/**
 * True when Firebase Phone Auth cannot complete on the free Spark plan —
 * billing not enabled, quota exhausted, or the reCAPTCHA/internal flow
 * failing. Callers should fall back to the backend-issued OTP channel.
 */
export function isFirebasePhoneUnavailable(cause: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = cause;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const code =
      "code" in current && typeof current.code === "string"
        ? current.code.toLowerCase()
        : "";
    const message =
      current instanceof Error ? current.message.toLowerCase() : "";
    const haystack = `${code} ${message}`;
    if (
      haystack.includes("billing-not-enabled") ||
      haystack.includes("billing_not_enabled") ||
      haystack.includes("quota-exceeded") ||
      haystack.includes("quota_exceeded") ||
      haystack.includes("internal-error") ||
      haystack.includes("internal_error")
    ) {
      return true;
    }
    current = current instanceof Error ? current.cause : undefined;
  }
  return false;
}

/** Step 2a — confirm the SMS code with Firebase and return the ID token.
 *  Callers that need a Vonix partner/driver session post this token to
 *  the matching backend endpoint themselves. */
export async function confirmFirebasePhoneCredential(
  verificationId: string,
  code: string,
): Promise<string> {
  const credential = PhoneAuthProvider.credential(verificationId, code);
  let userCredential;
  try {
    userCredential = await signInWithCredential(getAuth(), credential);
  } catch (cause) {
    const raw =
      typeof cause === "object" && cause !== null && "code" in cause
        ? String((cause as { code?: unknown }).code ?? "")
        : "";
    if (raw.includes("invalid-verification-code") || raw.includes("session-expired")) {
      throw new Error("That code is invalid or expired. Request a new code and try again.", { cause });
    }
    throw new Error(friendlyFirebaseAuthError(cause), { cause });
  }
  const idToken = await userCredential.user.getIdToken();
  if (!idToken) {
    throw new Error("Firebase did not return an ID token.");
  }
  return idToken;
}

/** Step 2 — confirm the SMS code, then exchange the Firebase ID token
 *  for a Vonix session. DB records are created only after Firebase
 *  verifies the number. */
export async function confirmFirebasePhoneOtp(
  verificationId: string,
  code: string,
  appSource: FirebasePhoneAppSource,
  intent: FirebasePhoneIntent = "signup",
  profile?: { firstName?: string; lastName?: string },
  registrationToken?: string,
): Promise<FirebasePhoneSession> {
  const idToken = await confirmFirebasePhoneCredential(verificationId, code);

  let value: unknown;
  try {
    value = await api.post<unknown>(
      "/auth/firebase-phone/verify",
      {
        idToken,
        appSource,
        intent,
        ...(profile?.firstName ? { firstName: profile.firstName } : {}),
        ...(profile?.lastName ? { lastName: profile.lastName } : {}),
        ...(registrationToken ? { registrationToken } : {}),
      },
      { authenticated: false, retryOnUnauthorized: false },
    );
  } catch (cause) {
    // A verified phone number that belongs to a self-deactivated account is
    // reactivated in place — the Firebase proof already establishes ownership.
    if (cause instanceof ApiError && cause.code === "ACCOUNT_DEACTIVATED") {
      value = await api.post<unknown>(
        "/auth/reactivate",
        { firebaseIdToken: idToken, appSource },
        { authenticated: false, retryOnUnauthorized: false },
      );
    } else {
      throw cause;
    }
  }
  const response = record(value, "session response");
  if (
    response.success !== true ||
    typeof response.accessToken !== "string" ||
    response.accessToken.length < 16 ||
    response.tokenType !== "Bearer"
  ) {
    throw new Error("Firebase phone verification returned an invalid session.");
  }
  const session: FirebasePhoneSession = {
    accessToken: response.accessToken,
    tokenType: "Bearer",
    expiresIn: typeof response.expiresIn === "number" ? response.expiresIn : 900,
    appSource:
      response.appSource === "business" ? "business" : "vonix",
    ...(response.isNewUser === true ? { isNewUser: true } : {}),
  };
  await setApiAccessToken(session.accessToken);
  await setApiRefreshToken(
    typeof response.refreshToken === "string" && response.refreshToken.length >= 16
      ? response.refreshToken
      : null,
  );
  bumpSessionEpoch();
  markSignedIn();
  await refreshAuthState().catch(() => undefined);
  return session;
}

/** Optional resend via Firebase's auto-retrieval; callers should prefer
 *  a fresh signInWithPhoneNumber for explicit resends. */
export async function resendFirebasePhoneOtp(
  e164Phone: string,
): Promise<string> {
  return sendFirebasePhoneOtp(e164Phone);
}

