import { getApiBaseUrl } from "@/config";
import {
  markServerAvailable,
  markServerUnavailable,
} from "@/services/connectivity";
import {
  persistPartnerSession,
  parsePartnerSession,
  type OtpChallenge,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { requireE164Phone } from "@/services/phoneNumber";
import {
  confirmFirebasePhoneCredential,
  sendFirebasePhoneOtp,
} from "@/services/firebasePhoneAuth";

export type OtpAppVariant = "Vonix Business" | "Vonix";

export type OtpRegistrationContext = {
  flow: "registration";
  registrationId: string;
  challengeId?: string;
  role: PartnerRole;
};

export type OtpSignInContext = {
  flow: "sign-in";
  challengeId?: string;
  role: PartnerRole;
};

export type OtpContext = OtpRegistrationContext | OtpSignInContext;

const REQUEST_TIMEOUT_MS = 10_000;

function apiUrl(): string {
  return getApiBaseUrl("OTP service");
}

async function postJson(
  path: string,
  payload: Record<string, unknown>,
  appVariant: OtpAppVariant,
): Promise<unknown> {
  const url = `${apiUrl()}${path}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vonix-App-Variant": appVariant,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (cause) {
    markServerUnavailable();
    throw new Error(
      cause instanceof Error && cause.name === "AbortError"
        ? "The verification service timed out. Check your connection and try again."
        : "The verification service is unreachable. Check your connection and try again.",
      { cause },
    );
  } finally {
    clearTimeout(timeout);
  }

  markServerAvailable();
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    if (!response.ok) {
      throw new Error(`The verification service returned ${response.status}.`);
    }
    throw new Error("The verification service returned an invalid response.");
  }
  if (!response.ok) {
    const root =
      typeof result === "object" && result !== null
        ? (result as Record<string, unknown>)
        : {};
    const nested =
      typeof root.error === "object" && root.error !== null
        ? (root.error as Record<string, unknown>)
        : root;
    const message =
      typeof nested.message === "string"
        ? nested.message
        : `The verification service returned ${response.status}.`;
    throw new Error(message);
  }
  return result;
}

function parseOtpChallenge(value: unknown): OtpChallenge {
  if (typeof value !== "object" || value === null) {
    throw new Error("The verification service returned an invalid OTP challenge.");
  }
  const data = value as Record<string, unknown>;
  if (
    typeof data.challengeId !== "string" ||
    data.challengeId.length < 8 ||
    typeof data.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(data.expiresAt))
  ) {
    throw new Error("The verification service returned an invalid OTP challenge.");
  }
  return {
    challengeId: data.challengeId,
    expiresAt: data.expiresAt,
    provider: "delivery",
    ...(typeof data.developmentCode === "string" &&
    /^\d{6}$/.test(data.developmentCode)
      ? { developmentCode: data.developmentCode }
      : {}),
  };
}

/**
 * Pre-check whether a phone number has an account BEFORE spending a
 * Firebase SMS. Returns false for unknown numbers so the UI can route
 * to registration without triggering SMS quota.
 */
export async function checkPhoneExists(
  phoneNumber: string,
  appVariant: OtpAppVariant = "Vonix Business",
): Promise<boolean> {
  const normalizedPhone = requireE164Phone(phoneNumber);
  const payload = await postJson(
    "/v1/auth/phone/check",
    { phoneNumber: normalizedPhone },
    appVariant,
  );
  if (typeof payload !== "object" || payload === null) {
    throw new Error("The verification service returned an invalid response.");
  }
  return (payload as Record<string, unknown>).exists === true;
}

export async function sendOTP(
  phoneNumber: string,
  appVariant: OtpAppVariant = "Vonix Business",
  context?: OtpRegistrationContext,
): Promise<OtpChallenge> {
  const normalizedPhone = requireE164Phone(phoneNumber);
  const payload = await postJson(
    context
      ? "/v1/partner/auth/registrations/phone/resend"
      : "/v1/partner/auth/otp/send",
    context
      ? {
          registrationId: context.registrationId,
          challengeId: context.challengeId ?? "",
          phoneNumber: normalizedPhone,
        }
      : {
          phoneNumber: normalizedPhone,
          appVariant,
        },
    appVariant,
  );
  return parseOtpChallenge(payload);
}

export async function sendEmailOTP(
  email: string,
  role: PartnerRole,
  appVariant: OtpAppVariant = "Vonix Business",
): Promise<OtpChallenge> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("Enter a valid email address.");
  }
  const payload = await postJson(
    "/v1/partner/auth/otp/email/send",
    { email: normalizedEmail, role, appVariant },
    appVariant,
  );
  return parseOtpChallenge(payload);
}

export async function verifyEmailOTP(
  email: string,
  otpCode: string,
  challengeId: string,
  role: PartnerRole,
  appVariant: OtpAppVariant = "Vonix Business",
) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("Enter a valid email address.");
  }
  if (!/^\d{6}$/.test(otpCode)) {
    throw new Error("Enter the six-digit verification code.");
  }
  const payload = await postJson(
    "/v1/partner/auth/otp/email/verify",
    {
      email: normalizedEmail,
      role,
      appVariant,
      challengeId,
      code: otpCode,
    },
    appVariant,
  );
  const session = parsePartnerSession(payload, role);
  await persistPartnerSession(session, role);
  return session;
}

/**
 * Firebase Phone Auth ($0 Spark tier) — the backend no longer delivers
 * partner SMS codes in production, so the client completes Firebase
 * phone sign-in and posts the resulting ID token instead.
 */
export async function sendPartnerPhoneOtpFirebase(
  phoneNumber: string,
): Promise<string> {
  return sendFirebasePhoneOtp(requireE164Phone(phoneNumber));
}

export async function verifyPartnerPhoneOtpFirebase(input: {
  phoneNumber: string;
  verificationId: string;
  code: string;
  context: OtpContext;
  appVariant?: OtpAppVariant;
}) {
  if (!/^\d{6}$/.test(input.code)) {
    throw new Error("Enter the six-digit verification code.");
  }
  const appVariant = input.appVariant ?? "Vonix Business";
  const normalizedPhone = requireE164Phone(input.phoneNumber);
  const firebaseIdToken = await confirmFirebasePhoneCredential(
    input.verificationId,
    input.code,
  );
  const { context } = input;
  const payload = await postJson(
    context.flow === "registration"
      ? "/v1/partner/auth/registrations/phone/verify"
      : "/v1/partner/auth/otp/verify",
    context.flow === "registration"
      ? {
          registrationId: context.registrationId,
          role: context.role,
          phoneNumber: normalizedPhone,
          firebaseIdToken,
        }
      : {
          phoneNumber: normalizedPhone,
          role: context.role,
          appVariant,
          firebaseIdToken,
        },
    appVariant,
  );
  const session = parsePartnerSession(payload, input.context.role);
  await persistPartnerSession(session, input.context.role);
  return session;
}

/** Whether the backend SMS gateway is enabled — drives the "Skip for now"
 *  button on partner phone verification ($0 email-OTP activation). */
export async function getPartnerSmsDeliveryEnabled(): Promise<boolean> {
  const response = await fetch(`${apiUrl()}/v1/app/config`);
  if (!response.ok) {
    throw new Error(`The verification service returned ${response.status}.`);
  }
  const payload: unknown = await response.json();
  const root =
    typeof payload === "object" && payload !== null
      ? (payload as Record<string, unknown>)
      : {};
  const config =
    typeof root.config === "object" && root.config !== null
      ? (root.config as Record<string, unknown>)
      : root;
  return config.smsDeliveryEnabled !== false;
}

/** "Skip for now" — completes partner registration without phone
 *  verification while SMS delivery is disabled server-side. */
export async function skipPartnerPhoneVerification(input: {
  registrationId: string;
  role: PartnerRole;
  phoneNumber: string;
  appVariant?: OtpAppVariant;
}) {
  const normalizedPhone = requireE164Phone(input.phoneNumber);
  const appVariant = input.appVariant ?? "Vonix Business";
  const payload = await postJson(
    "/v1/partner/auth/registrations/phone/verify",
    {
      registrationId: input.registrationId,
      role: input.role,
      phoneNumber: normalizedPhone,
      skipPhoneVerification: true,
    },
    appVariant,
  );
  const session = parsePartnerSession(payload, input.role);
  await persistPartnerSession(session, input.role);
  return session;
}

/** Confirm a Firebase phone credential and return the raw ID token —
 *  used by the password-reset flow before setting a new password. */
export async function confirmPartnerPhoneCredential(
  verificationId: string,
  code: string,
): Promise<string> {
  if (!/^\d{6}$/.test(code)) {
    throw new Error("Enter the six-digit verification code.");
  }
  return confirmFirebasePhoneCredential(verificationId, code);
}

/** Set a new partner password after Firebase phone verification. */
export async function resetPartnerPasswordPhone(input: {
  phoneNumber: string;
  firebaseIdToken: string;
  newPassword: string;
}): Promise<void> {
  await postJson(
    "/v1/partner/auth/password/reset-phone",
    {
      phoneNumber: requireE164Phone(input.phoneNumber),
      firebaseIdToken: input.firebaseIdToken,
      newPassword: input.newPassword,
    },
    "Vonix Business",
  );
}

export async function verifyOTP(
  phoneNumber: string,
  otpCode: string,
  context: OtpContext,
  appVariant: OtpAppVariant = "Vonix Business",
) {
  if (!/^\d{6}$/.test(otpCode)) {
    throw new Error("Enter the six-digit verification code.");
  }
  const registration = context.flow === "registration";
  const normalizedPhone = requireE164Phone(phoneNumber);
  const payload = await postJson(
    registration
      ? "/v1/partner/auth/registrations/phone/verify"
      : "/v1/partner/auth/otp/verify",
    registration
      ? {
          registrationId: context.registrationId,
          challengeId: context.challengeId ?? "",
          role: context.role,
          phoneNumber: normalizedPhone,
          code: otpCode,
        }
      : {
          challengeId: context.challengeId ?? "",
          role: context.role,
          phoneNumber: normalizedPhone,
          code: otpCode,
          appVariant,
        },
    appVariant,
  );
  const session = parsePartnerSession(payload, context.role);
  await persistPartnerSession(session, context.role);
  return session;
}
