import { api, bumpSessionEpoch, setApiAccessToken, setApiRefreshToken } from "@/services/api";
import { markSignedIn, refreshAuthState } from "@/services/authState";
import { getDeviceHeaders } from "@/services/deviceHeaders";

export type EmailAuthSession = {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
};

export type RegisterInput = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
};

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Auth returned an invalid response.");
  }
  return value as Record<string, unknown>;
}

export async function loginWithPassword(
  identifier: string,
  password: string,
): Promise<EmailAuthSession> {
  const value = await api.post<unknown>(
    "/auth/login",
    { identifier: identifier.trim(), password },
    {
      authenticated: false,
      retryOnUnauthorized: false,
      headers: getDeviceHeaders(),
    },
  );
  const response = asRecord(value);
  if (
    typeof response.accessToken !== "string" ||
    response.accessToken.length < 16 ||
    response.tokenType !== "Bearer"
  ) {
    throw new Error("Auth returned an invalid session.");
  }
  const session: EmailAuthSession = {
    accessToken: response.accessToken,
    tokenType: "Bearer",
    expiresIn: typeof response.expiresIn === "number" ? response.expiresIn : 900,
  };
  await setApiAccessToken(session.accessToken);
  await setApiRefreshToken(
    typeof response.refreshToken === "string" && response.refreshToken.length >= 16
      ? response.refreshToken
      : null,
  );
  // New session: drop stale guest-scoped in-flight work, flip auth state
  // immediately, then confirm/hydrate via /auth/me (deduped with the
  // SIGNED_IN event listener).
  bumpSessionEpoch();
  markSignedIn();
  await refreshAuthState().catch(() => undefined);
  return session;
}

export type PendingRegistration = {
  registrationToken: string;
  challengeId?: string;
  developmentCode?: string;
  promoCode?: string;
};

export async function registerEmailAccount(
  input: RegisterInput & { promoCode?: string },
): Promise<PendingRegistration> {
  const value = await api.post<unknown>(
    "/auth/register",
    {
      email: input.email.trim().toLowerCase(),
      password: input.password,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      ...(input.phone ? { phone: input.phone } : {}),
      ...(input.promoCode ? { promoCode: input.promoCode } : {}),
      role: "CLIENT",
    },
    { authenticated: false, retryOnUnauthorized: false },
  );
  const response = asRecord(value);
  if (typeof response.registrationToken !== "string") {
    throw new Error("Registration returned an invalid response.");
  }
  const challenge = response.emailChallenge;
  const challengeRecord =
    typeof challenge === "object" && challenge !== null
      ? (challenge as Record<string, unknown>)
      : undefined;
  return {
    registrationToken: response.registrationToken,
    challengeId:
      challengeRecord && typeof challengeRecord.challengeId === "string"
        ? challengeRecord.challengeId
        : undefined,
    developmentCode:
      challengeRecord && typeof challengeRecord.developmentCode === "string"
        ? challengeRecord.developmentCode
        : undefined,
    promoCode:
      typeof response.promoCode === "string" ? response.promoCode : undefined,
  };
}

export async function verifyRegistrationEmail(
  registrationToken: string,
  challengeId: string,
  code: string,
): Promise<void> {
  await api.post<unknown>(
    "/auth/register/email/verify",
    { token: registrationToken, challengeId, code },
    { authenticated: false, retryOnUnauthorized: false },
  );
}

export async function resendRegistrationEmail(
  registrationToken: string,
): Promise<{ challengeId?: string; developmentCode?: string }> {
  const value = await api.post<unknown>(
    "/auth/register/resend-email",
    { registrationToken },
    { authenticated: false, retryOnUnauthorized: false },
  );
  const response = asRecord(value);
  return {
    challengeId:
      typeof response.challengeId === "string" ? response.challengeId : undefined,
    developmentCode:
      typeof response.developmentCode === "string"
        ? response.developmentCode
        : undefined,
  };
}

export async function requestProfileEmailChange(
  newEmail: string,
): Promise<void> {
  await api.post<unknown>(
    "/auth/profile/email/request-change",
    { newEmail: newEmail.trim().toLowerCase() },
  );
}

export async function confirmProfileEmailChange(code: string): Promise<void> {
  await api.post<unknown>("/auth/profile/email/confirm-change", { code });
}

export async function requestProfilePhoneChange(
  newPhone: string,
): Promise<void> {
  await api.post<unknown>("/auth/profile/phone/request-change", {
    newPhone: newPhone.trim(),
  });
}

export async function confirmProfilePhoneChange(
  firebaseIdToken: string,
): Promise<void> {
  await api.post<unknown>("/auth/profile/phone/confirm-change", {
    firebaseIdToken,
  });
}

export async function reactivateAccount(
  identifier: string,
  password: string,
): Promise<EmailAuthSession> {
  const value = await api.post<unknown>(
    "/auth/reactivate",
    { identifier: identifier.trim(), password },
    { authenticated: false, retryOnUnauthorized: false },
  );
  const response = asRecord(value);
  if (
    typeof response.accessToken !== "string" ||
    response.accessToken.length < 16 ||
    response.tokenType !== "Bearer"
  ) {
    throw new Error("Auth returned an invalid session.");
  }
  const session: EmailAuthSession = {
    accessToken: response.accessToken,
    tokenType: "Bearer",
    expiresIn: typeof response.expiresIn === "number" ? response.expiresIn : 900,
  };
  await setApiAccessToken(session.accessToken);
  bumpSessionEpoch();
  markSignedIn();
  await refreshAuthState().catch(() => undefined);
  return session;
}

export async function requestEmailOtp(email: string): Promise<void> {
  await api.post<unknown>(
    "/auth/otp/request",
    { identifier: email.trim().toLowerCase(), channel: "email" },
    { authenticated: false, retryOnUnauthorized: false },
  );
}

export async function requestPhoneOtp(identifier: string): Promise<void> {
  await api.post<unknown>(
    "/auth/otp/request",
    { identifier: identifier.trim(), channel: "phone" },
    { authenticated: false, retryOnUnauthorized: false },
  );
}

export async function verifyEmailOtp(email: string, code: string): Promise<void> {
  await api.post<unknown>(
    "/auth/otp/verify",
    { identifier: email.trim().toLowerCase(), code, channel: "email" },
    { authenticated: false, retryOnUnauthorized: false },
  );
}

export async function resetPasswordWithOtp(
  email: string,
  code: string,
  newPassword: string,
): Promise<void> {
  await api.post<unknown>(
    "/auth/password/reset",
    {
      email: email.trim().toLowerCase(),
      code,
      newPassword,
    },
    { authenticated: false, retryOnUnauthorized: false },
  );
}
