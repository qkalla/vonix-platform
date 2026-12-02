import dotenv from "dotenv";
import { z } from "zod";
import { fileURLToPath } from "node:url";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const trustProxySchema = z.string().default("false").transform((value) => {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false" || normalized === "") return false;
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}).refine(
  (value) => typeof value === "boolean" || value.length > 0,
  "TRUST_PROXY must be true, false, or a comma-separated proxy/IP range list.",
);

const originListSchema = z.string().default("").transform((value) =>
  value.split(",").map((entry) => entry.trim()).filter(Boolean),
).superRefine((origins, context) => {
  origins.forEach((origin, index) => {
    try {
      if (new URL(origin).origin !== origin) throw new Error("Origin must not include a path.");
    } catch {
      context.addIssue({
        code: "custom",
        path: [index],
        message: "Each CORS origin must be an absolute origin without a path.",
      });
    }
  });
});

const optionalNonEmptyString = z.preprocess(
  (value) => typeof value === "string" && !value.trim() ? undefined : value,
  z.string().min(1).optional(),
);
const optionalUrl = z.preprocess(
  (value) => typeof value === "string" && !value.trim() ? undefined : value,
  z.string().url().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: trustProxySchema,
  CORS_ORIGINS: originListSchema,
  OSRM_ROUTING_BASE_URL: z.string().url().default("https://router.project-osrm.org"),
  PHOTON_BASE_URL: z.string().url().default("https://photon.komoot.io/api/"),
  NOMINATIM_BASE_URL: z.string().url().default("https://nominatim.openstreetmap.org/reverse"),
  NOMINATIM_SEARCH_URL: z.string().url().default("https://nominatim.openstreetmap.org/search"),
  NOMINATIM_USER_AGENT: z.string().min(3).default("Vonix/1.0"),
  DATABASE_URL: z.string().url(),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  RIDES_DATABASE_URL: z.string().url().optional(),
  COMMERCE_DATABASE_URL: z.string().url().optional(),
  CORE_LEDGER_DATABASE_URL: z.string().url().optional(),
  RIDES_DATABASE_READ_URL: z.string().url().optional(),
  COMMERCE_DATABASE_READ_URL: z.string().url().optional(),
  CORE_LEDGER_DATABASE_READ_URL: z.string().url().optional(),
  REDIS_URL: z.string().url(),
  REDIS_SENTINEL_HOSTS: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().optional(),
  ),
  REDIS_SENTINEL_NAME: z.string().trim().min(1).default("vonix-master"),
  REDIS_SENTINEL_PASSWORD: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  REDIS_PASSWORD: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  JWT_ACCESS_SECRET: z.string().min(32),
  PROMO_IDENTITY_HMAC_KEY: z.string().min(32).optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(3600).default(2592000),
  REFRESH_COOKIE_NAME: z.string().default("vonix_refresh"),
  COOKIE_SECURE: z.stringbool().default(false),
  USE_REAL_OTP: z.stringbool().default(false),
  REQUEST_SIGNING_REQUIRED: z.stringbool().default(false),
  POW_REQUIRED: z.stringbool().default(false),
  POW_DIFFICULTY: z.coerce.number().int().min(2).max(8).default(4),
  BURST_LIMIT_PER_10S: z.coerce.number().int().min(10).max(10000).default(120),
  STAFF_BURST_LIMIT_PER_10S: z.coerce.number().int().min(10).max(50000).default(1200),
  PAYLOAD_ENCRYPTION: z.stringbool().default(false),
  CLOUDFLARE_TURNSTILE_SITE_KEY: z.string().default(""),
  CLOUDFLARE_TURNSTILE_SECRET_KEY: z.string().default(""),
  CLOUDFLARE_TURNSTILE_REQUIRED: z.stringbool().default(false),
  DEVICE_ATTEST_MASTER_SECRET: z.string().default(""),
  VONIX_PDF_SIGNING_SECRET: z.string().default(""),
  SMS_PROVIDER: z.enum(["infobip", "nikita_mobile"]).default("infobip"),
  NIKITA_MOBILE_API_URL: z.string().url().optional(),
  NIKITA_MOBILE_API_KEY: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  NIKITA_MOBILE_SENDER: z.string().trim().min(1).max(32).default("Vonix"),
  INFOBIP_BASE_URL: z.string().url().default("https://qwlkz2.api.infobip.com"),
  INFOBIP_API_KEY: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(20).optional(),
  ),
  INFOBIP_SMS_SENDER: z.string().trim().min(1).max(11).default("InfoSMS"),
  WHATSAPP_BAILEYS_ENABLED: z.stringbool().default(false),
  WHATSAPP_BAILEYS_AUTH_DIR: z.string().trim().min(1).default(".whatsapp-auth"),
  WHATSAPP_BAILEYS_PRINT_QR: z.stringbool().default(false),
  WHATSAPP_META_ACCESS_TOKEN: optionalNonEmptyString,
  WHATSAPP_META_PHONE_NUMBER_ID: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().regex(/^\d+$/).optional(),
  ),
  WHATSAPP_META_GRAPH_API_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v23.0"),
  WHATSAPP_META_BUSINESS_TEMPLATE: z.string().regex(/^[a-z0-9_]+$/).default("vonix_business_auth_otp"),
  WHATSAPP_META_VONIX_TEMPLATE: z.string().regex(/^[a-z0-9_]+$/).default("vonix_auth_otp"),
  GREEN_API_URL: z.string().url().default("https://7107.api.greenapi.com"),
  GREEN_API_ID_INSTANCE: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().regex(/^\d+$/).optional(),
  ),
  GREEN_API_TOKEN_INSTANCE: z.preprocess(
    (value) =>
      typeof value === "string" &&
      (!value.trim() || value.trim() === "YOUR_ACTUAL_TOKEN_HERE")
        ? undefined
        : value,
    z.string().trim().min(1).optional(),
  ),
  OTP_SANDBOX_ALLOWLIST: z.string().default(""),
  DEV_OTP_BYPASS: z.stringbool().default(false),
  APPLE_AUDIENCES: z.string().default("com.vonix.app,com.vonix.business"),
  APPLE_CLIENT_ID: optionalNonEmptyString,
  APPLE_TEAM_ID: optionalNonEmptyString,
  APPLE_KEY_ID: optionalNonEmptyString,
  APPLE_PRIVATE_KEY: z.preprocess(
    (value) =>
      typeof value === "string"
        ? value.replace(/\\n/g, "\n").trim()
        : value,
    z.string().min(1).optional(),
  ),
  APPLE_TOKEN_STORAGE_SECRET: optionalNonEmptyString,
  GOOGLE_CLIENT_IDS: z.string().default(""),
  SUMSUB_APP_TOKEN: optionalNonEmptyString,
  SUMSUB_SECRET_KEY: optionalNonEmptyString,
  SUMSUB_LEVEL_NAME: optionalNonEmptyString,
  SUMSUB_BASE_URL: z.string().url().default("https://api.sumsub.com"),
  BALLERINE_API_URL: optionalUrl,
  BALLERINE_API_KEY: optionalNonEmptyString,
  BALLERINE_API_BASE_URL: optionalUrl,
  BALLERINE_PUBLIC_API_URL: optionalUrl,
  BALLERINE_API_TOKEN: optionalNonEmptyString,
  BALLERINE_BUSINESS_WORKFLOW_ID: optionalNonEmptyString,
  BALLERINE_INDIVIDUAL_WORKFLOW_ID: optionalNonEmptyString,
  BALLERINE_WEBHOOK_SECRET: optionalNonEmptyString,
  MERCHANT_BANKING_ENCRYPTION_KEY: optionalNonEmptyString,
  DRIVER_CASH_SETTLEMENT_WEBHOOK_SECRET: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(32).optional(),
  ),
  BYPASS_PARTNER_EMAIL_VERIFICATION: z.stringbool().default(false),
  VONIX_DEMO_PASSWORD: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  VONIX_CARGO_DEMO_PASSWORD: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  OTP_DELIVERY_URL: z.string().url().optional(),
  OTP_DELIVERY_TOKEN: z.string().min(16).optional(),
  OPENWEATHER_BASE_URL: z.string().url().default("https://api.openweathermap.org"),
  OPENWEATHER_API_KEY: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  TRAFFIC_PROVIDER_URL: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().url().optional(),
  ),
  TRAFFIC_API_KEY: z.preprocess(
    (value) => typeof value === "string" && !value.trim() ? undefined : value,
    z.string().min(8).optional(),
  ),
  OTP_HASH_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
  OTP_HASH_TIME_COST: z.coerce.number().int().min(2).max(5).default(2),
  OTP_HASH_PARALLELISM: z.coerce.number().int().min(1).max(4).default(1),
}).superRefine((value, context) => {
  if (value.NODE_ENV === "production" && !value.PROMO_IDENTITY_HMAC_KEY) {
    context.addIssue({
      code: "custom",
      path: ["PROMO_IDENTITY_HMAC_KEY"],
      message: "Production promotion identity hashing requires a dedicated 32-character key.",
    });
  }
  if (
    Boolean(value.WHATSAPP_META_ACCESS_TOKEN) !==
    Boolean(value.WHATSAPP_META_PHONE_NUMBER_ID)
  ) {
    context.addIssue({
      code: "custom",
      path: ["WHATSAPP_META_PHONE_NUMBER_ID"],
      message: "Configure both WhatsApp Meta access token and phone number ID.",
    });
  }
  if (
    Boolean(value.GREEN_API_ID_INSTANCE) !==
    Boolean(value.GREEN_API_TOKEN_INSTANCE)
  ) {
    context.addIssue({
      code: "custom",
      path: ["GREEN_API_TOKEN_INSTANCE"],
      message: "Configure both GREEN_API_ID_INSTANCE and GREEN_API_TOKEN_INSTANCE.",
    });
  }
  const greenApiUrl = new URL(value.GREEN_API_URL);
  if (
    greenApiUrl.protocol !== "https:" ||
    greenApiUrl.username ||
    greenApiUrl.password ||
    greenApiUrl.pathname !== "/" ||
    greenApiUrl.search ||
    greenApiUrl.hash
  ) {
    context.addIssue({
      code: "custom",
      path: ["GREEN_API_URL"],
      message: "GREEN-API URL must be an HTTPS origin without credentials, path, query, or fragment.",
    });
  }
  if (
    value.NODE_ENV === "production" &&
    (value.WHATSAPP_BAILEYS_PRINT_QR ||
      value.WHATSAPP_BAILEYS_ENABLED)
  ) {
    context.addIssue({
      code: "custom",
      path: ["WHATSAPP_BAILEYS_ENABLED"],
      message: "Baileys is an unofficial WhatsApp Web integration and is restricted to development; use Meta Cloud API in production.",
    });
  }
  if (value.NODE_ENV === "production" && !value.COOKIE_SECURE) {
    context.addIssue({
      code: "custom",
      path: ["COOKIE_SECURE"],
      message: "Secure refresh cookies are required in production.",
    });
  }
  if (
    value.NODE_ENV === "production" &&
    (!value.MERCHANT_BANKING_ENCRYPTION_KEY ||
      Buffer.byteLength(value.MERCHANT_BANKING_ENCRYPTION_KEY, "utf8") < 32)
  ) {
    context.addIssue({
      code: "custom",
      path: ["MERCHANT_BANKING_ENCRYPTION_KEY"],
      message: "Production merchant banking encryption requires a 32-byte key.",
    });
  }
  if (value.NODE_ENV === "production" && !value.CORS_ORIGINS.length) {
    context.addIssue({
      code: "custom",
      path: ["CORS_ORIGINS"],
      message: "At least one browser origin must be configured in production.",
    });
  }
  const customEmailDeliveryRequired =
    value.NODE_ENV === "production" ||
    (value.USE_REAL_OTP &&
      !value.BYPASS_PARTNER_EMAIL_VERIFICATION);
  if (customEmailDeliveryRequired && !value.OTP_DELIVERY_URL) {
    context.addIssue({
      code: "custom",
      path: ["OTP_DELIVERY_URL"],
      message: "OTP delivery URL is required in production.",
    });
  }
  if (customEmailDeliveryRequired && !value.OTP_DELIVERY_TOKEN) {
    context.addIssue({
      code: "custom",
      path: ["OTP_DELIVERY_TOKEN"],
      message: "OTP delivery token is required in production.",
    });
  }
  if (
    value.USE_REAL_OTP &&
    !value.BYPASS_PARTNER_EMAIL_VERIFICATION &&
    (!value.OTP_DELIVERY_URL || !value.OTP_DELIVERY_TOKEN)
  ) {
    context.addIssue({
      code: "custom",
      path: ["OTP_DELIVERY_URL"],
      message: "Real OTP delivery requires an OTP URL and token.",
    });
  }
  if (
    value.NODE_ENV !== "test" &&
    value.SMS_PROVIDER === "infobip" &&
    !value.INFOBIP_API_KEY
  ) {
    context.addIssue({
      code: "custom",
      path: ["INFOBIP_API_KEY"],
      message: "Phone OTP delivery requires an Infobip API key.",
    });
  }
  if (
    value.SMS_PROVIDER === "nikita_mobile" &&
    value.NODE_ENV !== "development" &&
    (!value.NIKITA_MOBILE_API_URL || !value.NIKITA_MOBILE_API_KEY)
  ) {
    context.addIssue({
      code: "custom",
      path: ["NIKITA_MOBILE_API_URL"],
      message: "Nikita Mobile SMS requires its configured HTTPS endpoint and API key.",
    });
  }
  if (
    value.SMS_PROVIDER === "nikita_mobile" &&
    value.NIKITA_MOBILE_API_URL &&
    new URL(value.NIKITA_MOBILE_API_URL).protocol !== "https:"
  ) {
    context.addIssue({
      code: "custom",
      path: ["NIKITA_MOBILE_API_URL"],
      message: "Nikita Mobile SMS endpoint must use HTTPS.",
    });
  }
  const sandboxIdentities = value.OTP_SANDBOX_ALLOWLIST
    .split(",")
    .map((identity) => identity.trim())
    .filter(Boolean);
  for (const identity of sandboxIdentities) {
    if (
      !/^\+[1-9]\d{7,14}$/.test(identity) &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)
    ) {
      context.addIssue({
        code: "custom",
        path: ["OTP_SANDBOX_ALLOWLIST"],
        message: "Sandbox OTP allowlist entries must be exact E.164 phone numbers or email addresses.",
      });
      break;
    }
  }
  if (value.NODE_ENV === "production" && sandboxIdentities.length > 0) {
    context.addIssue({
      code: "custom",
      path: ["OTP_SANDBOX_ALLOWLIST"],
      message: "Sandbox OTP identities cannot be configured in production.",
    });
  }
  if (
    value.DEV_OTP_BYPASS &&
    value.NODE_ENV === "production"
  ) {
    context.addIssue({
      code: "custom",
      path: ["DEV_OTP_BYPASS"],
      message: "OTP bypass cannot be enabled in production.",
    });
  }
  if (
    value.BYPASS_PARTNER_EMAIL_VERIFICATION &&
    value.NODE_ENV !== "development"
  ) {
    context.addIssue({
      code: "custom",
      path: ["BYPASS_PARTNER_EMAIL_VERIFICATION"],
      message: "Partner email verification can only be bypassed in development.",
    });
  }
  if (
    Boolean(value.SUMSUB_APP_TOKEN) !== Boolean(value.SUMSUB_SECRET_KEY) ||
    (Boolean(value.SUMSUB_APP_TOKEN) && !value.SUMSUB_LEVEL_NAME)
  ) {
    context.addIssue({
      code: "custom",
      path: ["SUMSUB_LEVEL_NAME"],
      message: "Sumsub App Token, Secret Key, and verification level must be configured together.",
    });
  }
  if (new URL(value.SUMSUB_BASE_URL).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["SUMSUB_BASE_URL"],
      message: "Sumsub API must use HTTPS.",
    });
  }
  const ballerineApiUrl = value.BALLERINE_API_URL ?? value.BALLERINE_API_BASE_URL;
  const ballerineApiKey = value.BALLERINE_API_KEY ?? value.BALLERINE_API_TOKEN;
  const ballerineSettings = [
    ballerineApiUrl,
    value.BALLERINE_PUBLIC_API_URL,
    ballerineApiKey,
    value.BALLERINE_BUSINESS_WORKFLOW_ID,
    value.BALLERINE_INDIVIDUAL_WORKFLOW_ID,
    value.BALLERINE_WEBHOOK_SECRET,
  ];
  if (ballerineSettings.some(Boolean) && ballerineSettings.some((setting) => !setting)) {
    context.addIssue({
      code: "custom",
      path: ["BALLERINE_API_KEY"],
      message: "Configure Ballerine base URL, API token, both workflow IDs, and webhook secret together.",
    });
  }
  const isAllowedBallerineUrl = (urlValue: string | undefined) => {
    if (!urlValue) return true;
    const url = new URL(urlValue);
    return url.protocol === "https:" ||
      (["development", "test"].includes(value.NODE_ENV) &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "::1", "host.docker.internal"].includes(url.hostname));
  };
  if (!isAllowedBallerineUrl(ballerineApiUrl)) {
    context.addIssue({
      code: "custom",
      path: ["BALLERINE_API_URL"],
      message: "Ballerine API must use HTTPS, except for local development hosts over HTTP.",
    });
  }
  if (!isAllowedBallerineUrl(value.BALLERINE_PUBLIC_API_URL)) {
    context.addIssue({
      code: "custom",
      path: ["BALLERINE_PUBLIC_API_URL"],
      message: "Public Vonix API must use HTTPS, except for local development hosts over HTTP.",
    });
  }
  if (
    value.NODE_ENV === "production" &&
    value.OTP_DELIVERY_URL &&
    new URL(value.OTP_DELIVERY_URL).protocol !== "https:"
  ) {
    context.addIssue({
      code: "custom",
      path: ["OTP_DELIVERY_URL"],
      message: "OTP delivery must use HTTPS in production.",
    });
  }
  if (new URL(value.INFOBIP_BASE_URL).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["INFOBIP_BASE_URL"],
      message: "Infobip base URL must use HTTPS.",
    });
  }
  if (
    value.NIKITA_MOBILE_API_URL &&
    new URL(value.NIKITA_MOBILE_API_URL).protocol !== "https:" &&
    value.NODE_ENV !== "development"
  ) {
    context.addIssue({
      code: "custom",
      path: ["NIKITA_MOBILE_API_URL"],
      message: "Nikita Mobile SMS endpoint must use HTTPS outside development.",
    });
  }
  {
    const osrmProtocol = new URL(value.OSRM_ROUTING_BASE_URL).protocol;
    if (osrmProtocol !== "https:" && osrmProtocol !== "http:") {
      context.addIssue({
        code: "custom",
        path: ["OSRM_ROUTING_BASE_URL"],
        message: "OSRM routing must use HTTP or HTTPS.",
      });
    }
  }
  if (new URL(value.PHOTON_BASE_URL).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["PHOTON_BASE_URL"],
      message: "Address search must use HTTPS.",
    });
  }
  if (new URL(value.NOMINATIM_SEARCH_URL).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["NOMINATIM_SEARCH_URL"],
      message: "NOMINATIM_SEARCH_URL must use HTTPS",
    });
  }
  if (new URL(value.NOMINATIM_BASE_URL).protocol !== "https:") {
    context.addIssue({
      code: "custom",
      path: ["NOMINATIM_BASE_URL"],
      message: "Reverse geocoding must use HTTPS.",
    });
  }
});

const parsedEnv = envSchema.parse(process.env);

export const env = {
  ...parsedEnv,
  BALLERINE_API_BASE_URL:
    parsedEnv.BALLERINE_API_URL ?? parsedEnv.BALLERINE_API_BASE_URL,
  BALLERINE_API_TOKEN:
    parsedEnv.BALLERINE_API_KEY ?? parsedEnv.BALLERINE_API_TOKEN,
};
