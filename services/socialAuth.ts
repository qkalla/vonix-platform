import Constants from "expo-constants";
import { api, bumpSessionEpoch, setApiAccessToken, setApiRefreshToken } from "@/services/api";
import { markSignedIn, refreshAuthState } from "@/services/authState";

/* Social sign-in relies on optional native modules (expo-apple-authentication,
 * expo-web-browser/expo-auth-session). Probe at runtime so dev clients built
 * before these modules existed degrade to a friendly error instead of a crash. */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const AppleAuthentication = (() => {
  try {
    return require("expo-apple-authentication") as typeof import("expo-apple-authentication");
  } catch {
    return null;
  }
})();

export type SocialSession = {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  isNewUser: boolean;
};

export class SocialAuthError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SocialAuthError";
  }
}

function googleIosClientId(): string {
  const extra = Constants.expoConfig?.extra as { google?: { iosClientId?: string } } | undefined;
  return extra?.google?.iosClientId?.trim() ?? "";
}

export function isGoogleSignInConfigured(): boolean {
  return googleIosClientId().length > 0;
}

export function isAppleSignInAvailable(): boolean {
  return AppleAuthentication !== null && AppleAuthentication.isAvailableAsync !== undefined;
}

export async function postSocialCredential(
  provider: "apple" | "google",
  idToken: string,
  profile?: { firstName?: string; lastName?: string; authorizationCode?: string },
): Promise<SocialSession> {
  const value = await api.post<unknown>(
    "/auth/social",
    {
      provider,
      idToken,
      ...(profile?.authorizationCode
        ? { authorizationCode: profile.authorizationCode }
        : {}),
      ...(profile?.firstName ? { firstName: profile.firstName } : {}),
      ...(profile?.lastName ? { lastName: profile.lastName } : {}),
    },
    { authenticated: false, retryOnUnauthorized: false },
  );
  const response =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  if (
    typeof response.accessToken !== "string" ||
    response.accessToken.length < 16 ||
    response.tokenType !== "Bearer"
  ) {
    throw new SocialAuthError("Auth returned an invalid session.");
  }
  const session: SocialSession = {
    accessToken: response.accessToken,
    tokenType: "Bearer",
    expiresIn: typeof response.expiresIn === "number" ? response.expiresIn : 900,
    isNewUser: response.isNewUser === true,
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

export async function signInWithApple(): Promise<SocialSession> {
  if (!AppleAuthentication) {
    throw new SocialAuthError("apple_unavailable");
  }
  const available = await AppleAuthentication.isAvailableAsync();
  if (!available) {
    throw new SocialAuthError("apple_unavailable");
  }
  let credential: import("expo-apple-authentication").AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (cause) {
    const code =
      typeof cause === "object" && cause !== null && "code" in cause
        ? String((cause as { code?: unknown }).code)
        : "";
    if (code === "ERR_REQUEST_CANCELED" || code === "ERR_CANCELED") {
      throw new SocialAuthError("cancelled");
    }
    throw new SocialAuthError("apple_failed");
  }
  if (!credential.identityToken) {
    throw new SocialAuthError("apple_failed");
  }
  return postSocialCredential("apple", credential.identityToken, {
    firstName: credential.fullName?.givenName ?? undefined,
    lastName: credential.fullName?.familyName ?? undefined,
    authorizationCode: credential.authorizationCode ?? undefined,
  });
}
