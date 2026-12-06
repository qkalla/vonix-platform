import { ApiError } from "./errors.js";

export type SafeSmsProviderError = {
  code?: string;
  title?: string;
  detail?: string;
};

export class SmsDeliveryError extends ApiError {
  constructor(
    public readonly diagnosticCode:
      | "SMS_PROVIDER_NOT_CONFIGURED"
      | "SMS_PROVIDER_NETWORK_ERROR"
      | "SMS_PROVIDER_HTTP_ERROR"
      | "SMS_PROVIDER_INVALID_RESPONSE"
      | "SMS_PROVIDER_DISABLED",
    public readonly providerStatus?: number,
    public readonly providerErrors: SafeSmsProviderError[] = [],
    message = "Could not deliver verification code.",
  ) {
    super(503, "OTP_DELIVERY_UNAVAILABLE", message);
  }
}
