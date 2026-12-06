import * as SecureStore from "expo-secure-store";
import {
  markServerAvailable,
  markServerUnavailable,
} from "@/services/connectivity";
import { getApiBaseUrl } from "@/config";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  clearPartnerAuthTokens,
  getStoredPartnerAccessToken,
  getStoredPartnerAccountId,
  getStoredPartnerProfileSnapshot,
  handleExpiredPartnerSession,
  partnerAuthenticatedFetch,
  PartnerSessionExpiredError,
  signOutPartner,
  persistPartnerAuthTokens,
  persistPartnerAccountId,
  refreshPartnerAuthTokens,
} from "@/services/partnerAuth";
import type { PartnerProfileSnapshot } from "@/services/partnerAuth";
import {
  activateBusinessDemo,
  deactivateBusinessDemo,
} from "@/services/businessDemo";

export type { PartnerProfileSnapshot };

export type PartnerRole =
  | "ride_driver"
  | "cargo_driver"
  | "moped_courier"
  | "restaurant"
  | "retail_shop"
  | "grocery_store";
export type DemoMerchantCategory = "PHARMACY" | "BEAUTY" | "SHOP";
export type VerificationStatus =
  | "not_started"
  | "pending"
  | "activation_in_process"
  | "approved"
  | "rejected";

export type PartnerSession = {
  accessToken: string;
  refreshToken: string;
  applicationId: string;
  accountId?: string;
  verificationStatus: VerificationStatus;
};

export type PartnerRegistrationStart = {
  registrationId: string;
  emailChallenge?: OtpChallenge;
  phoneChallenge?: OtpChallenge;
};

export type OtpChallenge = {
  challengeId: string;
  expiresAt: string;
  provider?: "delivery";
  developmentCode?: string;
};

export type PasswordResetChallenge = OtpChallenge & {
  channel: "email" | "phone";
};

const prefixedEntityIdPattern =
  /^(usr|drv|mrt)_[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const partnerApplicationPrefix: Record<PartnerRole, "drv" | "mrt"> = {
  ride_driver: "drv",
  cargo_driver: "drv",
  moped_courier: "drv",
  restaurant: "mrt",
  retail_shop: "mrt",
  grocery_store: "mrt",
};
export class PartnerOnboardingApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "PartnerOnboardingApiError";
  }
}

const ROLE_KEY = "vonix.partner.role";
const APPLICATION_KEY = "vonix.partner.applicationId";
const ACCOUNT_ID_KEY = "vonix.partner.accountId";
const VERIFICATION_STATUS_KEY = "vonix.partner.verificationStatus";

function apiUrl(): string {
  return getApiBaseUrl("Partner onboarding");
}

function object(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Onboarding API returned an invalid ${name}.`);
  }
  return value as Record<string, unknown>;
}

function parseChallenge(value: unknown): OtpChallenge {
  const data = object(value, "OTP challenge");
  if (
    typeof data.challengeId !== "string" ||
    data.challengeId.length < 8 ||
    typeof data.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(data.expiresAt))
  ) {
    throw new Error("Onboarding API returned an invalid OTP challenge.");
  }
  if (
    data.provider !== undefined &&
    data.provider !== "delivery"
  ) {
    throw new Error("Onboarding API returned an unsupported OTP provider.");
  }
  return {
    challengeId: data.challengeId,
    expiresAt: data.expiresAt,
    ...(data.provider ? { provider: data.provider }
      : {}),
    ...(typeof data.developmentCode === "string" &&
    /^\d{6}$/.test(data.developmentCode)
      ? { developmentCode: data.developmentCode }
      : {}),
  };
}

export function parsePartnerSession(
  value: unknown,
  expectedRole?: PartnerRole,
): PartnerSession {
  const data = object(value, "partner session");
  const applicationId =
    typeof data.applicationId === "string" ? data.applicationId : "";
  const applicationPrefix = applicationId.split("_", 1)[0];
  if (
    typeof data.accessToken !== "string" ||
    data.accessToken.length < 16 ||
    typeof data.refreshToken !== "string" ||
    data.refreshToken.length < 16 ||
    !prefixedEntityIdPattern.test(applicationId) ||
    (expectedRole !== undefined &&
      applicationPrefix !== partnerApplicationPrefix[expectedRole] &&
      applicationPrefix !== "usr") ||
    (data.accountId !== undefined &&
      (typeof data.accountId !== "string" ||
        !/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/.test(data.accountId))) ||
    (data.verificationStatus !== "not_started" &&
      data.verificationStatus !== "pending" &&
      data.verificationStatus !== "approved" &&
      data.verificationStatus !== "rejected")
  ) {
    throw new Error("Onboarding API returned an invalid partner session.");
  }
  return {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    applicationId,
    ...(typeof data.accountId === "string" ? { accountId: data.accountId } : {}),
    verificationStatus: data.verificationStatus,
  };
}

async function post<T>(
  path: string,
  body: unknown,
  parse: (value: unknown) => T,
): Promise<T> {
  const url = `${apiUrl()}${path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (cause) {
    markServerUnavailable();
    throw new Error(
      cause instanceof Error && cause.name === "AbortError"
        ? "Vonix onboarding timed out. Check your connection and try again."
        : "Vonix onboarding is unreachable. Check your connection and try again.",
      { cause },
    );
  } finally {
    clearTimeout(timeout);
  }
  markServerAvailable();
  if (!response.ok) {
    let message = `Vonix onboarding service returned ${response.status}.`;
    const errorBody: unknown = await response.json().catch(() => null);
    let code: string | undefined;
    if (
      typeof errorBody === "object" &&
      errorBody !== null &&
      "error" in errorBody &&
      typeof errorBody.error === "object" &&
      errorBody.error !== null
    ) {
      const details = errorBody.error;
      if ("message" in details && typeof details.message === "string") {
        message = details.message;
      }
      if ("code" in details && typeof details.code === "string") {
        code = details.code;
      }
    } else if (
      typeof errorBody === "object" &&
      errorBody !== null &&
      "message" in errorBody &&
      typeof errorBody.message === "string"
    ) {
      message = errorBody.message;
      if ("code" in errorBody && typeof errorBody.code === "string") {
        code = errorBody.code;
      }
    }
    throw new PartnerOnboardingApiError(message, response.status, code);
  }
  return parse(await response.json());
}

export async function persistPartnerSession(
  session: PartnerSession,
  role: PartnerRole,
): Promise<void> {
  await Promise.all([
    persistPartnerAuthTokens(
      {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      },
      role === "ride_driver" ||
        role === "cargo_driver" ||
        role === "moped_courier",
    ),
    SecureStore.setItemAsync(APPLICATION_KEY, session.applicationId),
    session.accountId
      ? persistPartnerAccountId(session.accountId)
      : SecureStore.deleteItemAsync(ACCOUNT_ID_KEY),
    SecureStore.setItemAsync(ROLE_KEY, role),
    SecureStore.setItemAsync(VERIFICATION_STATUS_KEY, session.verificationStatus),
  ]);
}

export async function beginPartnerRegistration(input: {
  role: PartnerRole;
  firstName: string;
  middleName?: string;
  lastName: string;
  birthDate: string;
  phoneNumber: string;
  email: string;
  password: string;
  agreementAccepted: true;
}): Promise<PartnerRegistrationStart> {
  return post(
    "/v1/partner/auth/registrations",
    { ...input, phoneNumber: requireE164Phone(input.phoneNumber) },
    (value) => {
      const data = object(value, "registration");
      if (
        typeof data.registrationId !== "string" ||
        data.registrationId.length < 8
      ) {
        throw new Error("Onboarding API returned an invalid registration.");
      }
      const emailChallenge =
        data.emailChallenge === undefined
          ? undefined
          : parseChallenge(data.emailChallenge);
      const phoneChallenge =
        data.phoneChallenge === undefined
          ? undefined
          : parseChallenge(data.phoneChallenge);
      if (Boolean(emailChallenge) === Boolean(phoneChallenge)) {
        throw new Error("Onboarding API returned an invalid registration challenge.");
      }
      if (phoneChallenge && phoneChallenge.provider !== "delivery") {
        throw new Error("Onboarding API returned an unsupported phone challenge.");
      }
      return {
        registrationId: data.registrationId,
        ...(emailChallenge ? { emailChallenge } : {}),
        ...(phoneChallenge ? { phoneChallenge } : {}),
      };
    },
  );
}

export async function verifyPartnerEmail(input: {
  registrationId: string;
  challengeId: string;
  code: string;
}): Promise<OtpChallenge> {
  return post(
    "/v1/partner/auth/registrations/email/verify",
    input,
    parseChallenge,
  );
}

export async function resendPartnerRegistrationEmail(input: {
  registrationId: string;
}): Promise<OtpChallenge> {
  return post(
    "/v1/partner/auth/registrations/email/resend",
    input,
    parseChallenge,
  );
}

export async function signInPartner(input: {
  role: PartnerRole;
  identifier: string;
  password: string;
}): Promise<PartnerSession> {
  const session = await post(
    "/v1/partner/auth/login",
    input,
    (value) => parsePartnerSession(value, input.role),
  );
  await persistPartnerSession(session, input.role);
  await deactivateBusinessDemo();
  return session;
}

export async function signInPartnerDemo(
  role: PartnerRole,
  merchantCategory?: DemoMerchantCategory,
): Promise<PartnerSession> {
  const session = await post(
    "/v1/partner/auth/demo-session",
    { role, ...(merchantCategory ? { merchantCategory } : {}) },
    (value) => parsePartnerSession(value, role),
  );
  await persistPartnerSession(session, role);
  await activateBusinessDemo(role);
  return session;
}

export async function requestPartnerPasswordReset(input: {
  role: PartnerRole;
  identifier: string;
  channel: "email" | "phone";
}): Promise<PasswordResetChallenge> {
  return post("/v1/partner/auth/password/forgot", input, (value) => {
    const data = object(value, "password-reset challenge");
    const challenge = parseChallenge(data);
    if (data.channel !== input.channel) {
      throw new Error("Password-reset service returned an unexpected delivery channel.");
    }
    return { ...challenge, channel: input.channel };
  });
}

export async function verifyPartnerPasswordReset(input: {
  role: PartnerRole;
  identifier: string;
  challengeId: string;
  code: string;
}): Promise<{ resetToken: string }> {
  return post(
    "/v1/partner/auth/password/forgot/verify",
    input,
    (value) => {
      const data = object(value, "password-reset verification");
      if (typeof data.resetToken !== "string" || data.resetToken.length < 16) {
        throw new Error("Password-reset service returned an invalid reset token.");
      }
      return { resetToken: data.resetToken };
    },
  );
}

export async function resetPartnerPassword(input: {
  role: PartnerRole;
  resetToken: string;
  password: string;
}): Promise<void> {
  await post("/v1/partner/auth/password/reset", input, (value) => {
    const data = object(value, "password-reset result");
    if (data.status !== "success") {
      throw new Error("Password-reset service did not confirm the password change.");
    }
    return undefined;
  });
}

export async function getPartnerAccessToken(): Promise<string | null> {
  const token = await getStoredPartnerAccessToken();
  if (token) return token;
  try {
    return (await refreshPartnerAuthTokens()).accessToken;
  } catch (cause) {
    if (!(cause instanceof PartnerSessionExpiredError)) throw cause;
    await handleExpiredPartnerSession();
    return null;
  }
}

export async function getPartnerProfileSnapshot(): Promise<PartnerProfileSnapshot | null> {
  return getStoredPartnerProfileSnapshot();
}

export { partnerAuthenticatedFetch };
export { signOutPartner };

export async function getPartnerApplicationId(): Promise<string | null> {
  return SecureStore.getItemAsync(APPLICATION_KEY);
}

export async function persistPartnerApplicationId(
  applicationId: string,
): Promise<void> {
  if (!applicationId.trim()) {
    throw new Error("Cannot persist an empty partner application ID.");
  }
  await SecureStore.setItemAsync(APPLICATION_KEY, applicationId);
}

export async function getPartnerAccountId(): Promise<string | null> {
  return getStoredPartnerAccountId();
}

export { persistPartnerAccountId };

export async function getPartnerRole(): Promise<PartnerRole | null> {
  const role = await SecureStore.getItemAsync(ROLE_KEY);
  return role === "ride_driver" ||
    role === "cargo_driver" ||
    role === "moped_courier" ||
    role === "restaurant" ||
    role === "retail_shop" ||
    role === "grocery_store"
    ? role
    : null;
}

export async function getPartnerVerificationStatus(): Promise<VerificationStatus | null> {
  const status = await SecureStore.getItemAsync(VERIFICATION_STATUS_KEY);
  return status === "not_started" ||
    status === "pending" ||
    status === "approved" ||
    status === "rejected"
    ? status
    : null;
}

export async function persistPartnerVerificationStatus(
  status: VerificationStatus,
): Promise<void> {
  await SecureStore.setItemAsync(VERIFICATION_STATUS_KEY, status);
}

export async function clearPartnerSession(): Promise<void> {
  await Promise.all([clearPartnerAuthTokens(), deactivateBusinessDemo()]);
}
