import { api, bumpSessionEpoch, setApiAccessToken } from "@/services/api";
import { markSignedIn, refreshAuthState } from "@/services/authState";
import { requireE164Phone } from "@/services/phoneNumber";

export type WhatsAppOtpAppSource = "business" | "vonix";

export type WhatsAppOtpSendResult = {
  success: true;
  cooldown: number;
  message: string;
  fallback?: "sms";
};

export type WhatsAppOtpSession = {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  appSource: WhatsAppOtpAppSource;
};

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`WhatsApp verification returned an invalid ${label}.`);
  }
  return value as Record<string, unknown>;
}

export async function sendWhatsAppOtp(
  phoneNumber: string,
  appSource: WhatsAppOtpAppSource,
  cfTurnstileResponse?: string,
): Promise<WhatsAppOtpSendResult> {
  const normalizedPhone = requireE164Phone(phoneNumber);
  const value = await api.post<unknown>(
    "/auth/whatsapp/send-otp",
    {
      phoneNumber: normalizedPhone,
      appSource,
      ...(cfTurnstileResponse ? { cfTurnstileResponse } : {}),
    },
    { authenticated: false },
  );
  const response = record(value, "send response");
  if (
    response.success !== true ||
    response.cooldown !== 60 ||
    typeof response.message !== "string"
  ) {
    throw new Error("WhatsApp verification returned an invalid send response.");
  }
  return {
    success: true,
    cooldown: response.cooldown,
    message: response.message,
    ...(response.fallback === "sms" ? { fallback: "sms" as const } : {}),
  };
}

export async function verifyWhatsAppOtp(
  phoneNumber: string,
  code: string,
  appSource?: WhatsAppOtpAppSource,
  registrationToken?: string,
): Promise<WhatsAppOtpSession> {
  const normalizedPhone = requireE164Phone(phoneNumber);
  if (!/^\d{6}$/.test(code)) {
    throw new Error("Enter the six-digit verification code.");
  }
  const value = await api.post<unknown>(
    "/auth/whatsapp/verify-otp",
    {
      phoneNumber: normalizedPhone,
      code,
      ...(appSource ? { appSource } : {}),
      ...(registrationToken ? { registrationToken } : {}),
    },
    { authenticated: false },
  );
  const response = record(value, "verification response");
  if (
    response.success !== true ||
    typeof response.accessToken !== "string" ||
    response.accessToken.length < 16 ||
    response.tokenType !== "Bearer" ||
    typeof response.expiresIn !== "number" ||
    !Number.isFinite(response.expiresIn) ||
    (response.appSource !== "business" && response.appSource !== "vonix")
  ) {
    throw new Error("WhatsApp verification returned an invalid session.");
  }

  const session: WhatsAppOtpSession = {
    accessToken: response.accessToken,
    tokenType: "Bearer",
    expiresIn: response.expiresIn,
    appSource: response.appSource,
  };
  await setApiAccessToken(session.accessToken);
  bumpSessionEpoch();
  markSignedIn();
  await refreshAuthState().catch(() => undefined);
  return session;
}
