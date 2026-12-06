import { env } from "./config.js";
import { SmsDeliveryError, type SafeSmsProviderError } from "./smsErrors.js";

export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

export function normalizeArmenianPhone(phone: string): string {
  const compact = phone.trim().replace(/[\s()-]/g, "");
  const digits = compact.replace(/^\+/, "");
  const national = digits.startsWith("374")
    ? digits.slice(3)
    : digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  if (!/^\d{8}$/.test(national)) {
    throw new SmsDeliveryError(
      "SMS_PROVIDER_INVALID_RESPONSE",
      undefined,
      [],
      "Enter a valid Armenian phone number.",
    );
  }
  return `+374${national}`;
}

export class NikitaMobileSmsService implements SmsProvider {
  constructor(
    private readonly options: {
      apiUrl?: string;
      apiKey?: string;
      sender: string;
      development: boolean;
      fetcher?: typeof fetch;
      log?: (message: string, context: Record<string, string>) => void;
    },
  ) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    const destination = normalizeArmenianPhone(phone);
    if (!/^\d{6}$/.test(code)) {
      throw new SmsDeliveryError("SMS_PROVIDER_INVALID_RESPONSE");
    }

    if (!this.options.apiUrl || !this.options.apiKey) {
      if (!this.options.development) {
        throw new SmsDeliveryError("SMS_PROVIDER_NOT_CONFIGURED");
      }
      const maskedPhone = `${destination.slice(0, 6)}••••${destination.slice(-2)}`;
      (this.options.log ?? ((message, context) => console.info(message, context)))(
        "Nikita Mobile development OTP mock.",
        { phone: maskedPhone, code },
      );
      return;
    }

    let response: Response;
    try {
      response = await (this.options.fetcher ?? fetch)(this.options.apiUrl, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${this.options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          phone: destination,
          sender: this.options.sender,
          message: `Your Vonix verification code is: ${code}`,
        }),
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      throw new SmsDeliveryError("SMS_PROVIDER_NETWORK_ERROR");
    }
    if (!response.ok) {
      throw new SmsDeliveryError(
        "SMS_PROVIDER_HTTP_ERROR",
        response.status,
        await getProviderErrors(response),
      );
    }
  }
}

export function smsDeliveryEnabled(): boolean {
  return env.SMS_PROVIDER !== "disabled";
}

export function createSmsProvider(): SmsProvider {
  if (env.SMS_PROVIDER === "disabled") {
    return {
      async sendOtp() {
        throw new SmsDeliveryError("SMS_PROVIDER_DISABLED");
      },
    };
  }
  if (env.SMS_PROVIDER === "nikita_mobile") {
    return new NikitaMobileSmsService({
      ...(env.NIKITA_MOBILE_API_URL ? { apiUrl: env.NIKITA_MOBILE_API_URL } : {}),
      ...(env.NIKITA_MOBILE_API_KEY ? { apiKey: env.NIKITA_MOBILE_API_KEY } : {}),
      sender: env.NIKITA_MOBILE_SENDER,
      development: env.NODE_ENV === "development",
    });
  }

  return {
    async sendOtp(phone, code) {
      if (!env.INFOBIP_API_KEY) {
        throw new SmsDeliveryError("SMS_PROVIDER_NOT_CONFIGURED");
      }
      const destination = normalizeArmenianPhone(phone);
      let response: Response;
      try {
        const baseUrl = env.INFOBIP_BASE_URL.endsWith("/")
          ? env.INFOBIP_BASE_URL
          : `${env.INFOBIP_BASE_URL}/`;
        response = await fetch(new URL("sms/2/text/advanced", baseUrl), {
          method: "POST",
          headers: {
            Accept: "application/json",
            Authorization: `App ${env.INFOBIP_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: [{
              destinations: [{ to: destination }],
              from: env.INFOBIP_SMS_SENDER,
              text: `Your Vonix Business verification code is: ${code}`,
            }],
          }),
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        throw new SmsDeliveryError("SMS_PROVIDER_NETWORK_ERROR");
      }
      if (!response.ok) {
        throw new SmsDeliveryError(
          "SMS_PROVIDER_HTTP_ERROR",
          response.status,
          await getProviderErrors(response),
        );
      }
    },
  };
}

function redactProviderText(value: string): string {
  return value
    .replace(/\bBearer\s+\S+/gi, "******")
    .replace(/\bKEY[A-Za-z0-9_-]{16,}\b/g, "[REDACTED]")
    .replace(/\bxkeysib-[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED]")
    .replace(/[A-Fa-f0-9]{32}-[A-Fa-f0-9-]{36}/g, "[REDACTED]")
    .replace(/\bApp\s+\S+/gi, "App [REDACTED]")
    .replace(/\+[1-9]\d{7,14}/g, "[PHONE REDACTED]")
    .replace(/\b\d{6}\b/g, "[CODE REDACTED]")
    .slice(0, 500);
}

async function getProviderErrors(response: Response): Promise<SafeSmsProviderError[]> {
  let payload: unknown;
  try {
    payload = await response.clone().json();
  } catch {
    return [];
  }
  if (!payload || typeof payload !== "object") return [];
  const record = payload as Record<string, unknown>;
  const requestError = record.requestError && typeof record.requestError === "object"
    ? record.requestError as Record<string, unknown>
    : undefined;
  const serviceException = requestError?.serviceException &&
      typeof requestError.serviceException === "object"
    ? requestError.serviceException as Record<string, unknown>
    : undefined;
  const entries = Array.isArray(record.errors)
    ? record.errors
    : serviceException
      ? [serviceException]
      : [record];
  return entries
    .filter((entry): entry is Record<string, unknown> =>
      typeof entry === "object" && entry !== null,
    )
    .map((entry) => ({
      ...(typeof entry.code === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(entry.code)
        ? { code: entry.code }
        : typeof entry.messageId === "string" &&
            /^[A-Za-z0-9_-]{1,64}$/.test(entry.messageId)
          ? { code: entry.messageId }
          : {}),
      ...(typeof entry.title === "string"
        ? { title: redactProviderText(entry.title) }
        : {}),
      ...(typeof entry.detail === "string"
        ? { detail: redactProviderText(entry.detail) }
        : typeof entry.message === "string"
          ? { detail: redactProviderText(entry.message) }
          : typeof entry.text === "string"
            ? { detail: redactProviderText(entry.text) }
            : {}),
    }));
}
