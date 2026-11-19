import assert from "node:assert/strict";
import { test } from "node:test";
import argon2 from "argon2";
import { Role } from "@prisma/client";
import { env } from "../src/config.js";
import { registerSchema, locationSchema, loginSchema, otpRequestSchema } from "../src/schemas.js";
import {
  deliverOtp,
  DEVELOPMENT_OTP_CODE,
  createOtp,
  hashSecret,
  isDevelopmentOtpBypass,
  isDevelopmentPhoneOtpSandbox,
  isSandboxOtpIdentity,
  normalizeIdentifier,
  sendInfobipSms,
  verifySecret,
} from "../src/security.js";

test("registration rejects administrator self-assignment and extra fields", () => {
  const common = {
    email: "owner@example.com",
    password: "A-long-unique-password-123",
    firstName: "Owner",
    lastName: "Example",
  };
  assert.equal(registerSchema.safeParse({ ...common, role: Role.ADMIN }).success, false);
  assert.equal(registerSchema.safeParse({ ...common, surprise: true }).success, false);
});

test("login schema accepts only the declared credential fields", () => {
  assert.equal(
    loginSchema.safeParse({
      identifier: "owner@example.com",
      password: "A-long-unique-password-123",
    }).success,
    true,
  );
  assert.equal(
    loginSchema.safeParse({
      identifier: "owner@example.com",
      password: "A-long-unique-password-123",
      roles: [Role.ADMIN],
    }).success,
    false,
  );
});

test("tracking coordinates are bounded and reject unknown fields", () => {
  const valid = {
    orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52",
    latitude: 40.1792,
    longitude: 44.5151,
  };
  assert.equal(locationSchema.safeParse(valid).success, true);
  assert.equal(locationSchema.safeParse({ ...valid, latitude: 91 }).success, false);
  assert.equal(locationSchema.safeParse({ ...valid, driverId: "attacker" }).success, false);
});

test("phone identifiers are normalized and validated before OTP requests", () => {
  assert.equal(normalizeIdentifier(" +1 (415) 555-0101 "), "+14155550101");
  assert.equal(
    otpRequestSchema.safeParse({ identifier: "+1 (415) 555-0101", channel: "phone" }).success,
    true,
  );
  assert.equal(
    otpRequestSchema.safeParse({ identifier: "+1++4155550101", channel: "phone" }).success,
    false,
  );
});

test("passwords are encoded and verified using Argon2id", async () => {
  const password = "A-long-unique-password-123";
  const hash = await hashSecret(password);
  assert.match(hash, /^\$argon2id\$/);
  assert.equal(await argon2.verify(hash, password), true);
  assert.equal(await verifySecret(hash, "wrong-password"), false);
});

test("synthetic OTP mode returns a code without contacting the delivery provider", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Synthetic OTP mode must not contact the delivery provider.");
  };
  try {
    assert.equal(await deliverOtp("test@example.invalid", "email", "123456"), "123456");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("development OTP bypass uses a fixed code without contacting any provider", async () => {
  const originalFetch = globalThis.fetch;
  const originalNodeEnv = env.NODE_ENV;
  const originalBypass = env.DEV_OTP_BYPASS;
  const originalUseRealOtp = env.USE_REAL_OTP;
  env.NODE_ENV = "development";
  env.DEV_OTP_BYPASS = true;
  env.USE_REAL_OTP = true;
  globalThis.fetch = async () => {
    throw new Error("Development OTP bypass must not contact a delivery provider.");
  };
  try {
    assert.equal(isDevelopmentOtpBypass(), true);
    assert.equal(createOtp(), DEVELOPMENT_OTP_CODE);
    assert.equal(
      await deliverOtp("+37499123456", "phone", DEVELOPMENT_OTP_CODE),
      DEVELOPMENT_OTP_CODE,
    );
    assert.equal(
      await deliverOtp("owner@example.com", "email", DEVELOPMENT_OTP_CODE),
      DEVELOPMENT_OTP_CODE,
    );
    assert.equal(isDevelopmentPhoneOtpSandbox("+37499123456"), true);
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.DEV_OTP_BYPASS = originalBypass;
    env.USE_REAL_OTP = originalUseRealOtp;
    globalThis.fetch = originalFetch;
  }
});

test("sandbox OTP identities require an exact allowlist match", () => {
  const allowlist = "+999000000001,sandbox-test@vonix.invalid";
  assert.equal(isSandboxOtpIdentity("+999000000001", allowlist), true);
  assert.equal(isSandboxOtpIdentity(" +999 000 000 001 ", allowlist), true);
  assert.equal(
    isSandboxOtpIdentity("sandbox-test@vonix.invalid", allowlist),
    true,
  );
  assert.equal(isSandboxOtpIdentity("+37499123456", allowlist), false);
  assert.equal(isSandboxOtpIdentity("other@vonix.invalid", allowlist), false);
  assert.equal(isSandboxOtpIdentity("+9990000000010", allowlist), false);
});

test("phone OTP sandbox is restricted to exact allowlisted identities in development", () => {
  const originalNodeEnv = env.NODE_ENV;
  const originalAllowlist = env.OTP_SANDBOX_ALLOWLIST;
  const originalUseRealOtp = env.USE_REAL_OTP;
  const originalDevelopmentBypass = env.DEV_OTP_BYPASS;
  env.NODE_ENV = "development";
  env.USE_REAL_OTP = true;
  env.OTP_SANDBOX_ALLOWLIST = "+999000000001";
  env.DEV_OTP_BYPASS = false;
  try {
    assert.equal(isDevelopmentPhoneOtpSandbox("+999 000 000 001"), true);
    assert.equal(isDevelopmentPhoneOtpSandbox("+999000000002"), false);
    env.NODE_ENV = "production";
    assert.equal(isDevelopmentPhoneOtpSandbox("+999000000001"), false);
  } finally {
    env.NODE_ENV = originalNodeEnv;
    env.OTP_SANDBOX_ALLOWLIST = originalAllowlist;
    env.USE_REAL_OTP = originalUseRealOtp;
    env.DEV_OTP_BYPASS = originalDevelopmentBypass;
  }
});

test("Infobip sends OTP SMS with the configured sender and E.164 destination", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = env.INFOBIP_API_KEY;
  const originalBaseUrl = env.INFOBIP_BASE_URL;
  const originalSender = env.INFOBIP_SMS_SENDER;
  let requestUrl = "";
  let requestInit: RequestInit | undefined;
  env.INFOBIP_API_KEY = "test-infobip-api-key";
  env.INFOBIP_BASE_URL = "https://api.infobip.test";
  env.INFOBIP_SMS_SENDER = "InfoSMS";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(
      JSON.stringify({
        messages: [{ messageId: "message-id", status: { groupId: 1 } }],
      }),
      { status: 200 },
    );
  };
  try {
    await sendInfobipSms("+37499123456", "123456");
    assert.equal(requestUrl, "https://api.infobip.test/sms/2/text/advanced");
    assert.equal(requestInit?.method, "POST");
    const headers = new Headers(requestInit?.headers);
    assert.equal(headers.get("authorization"), "App test-infobip-api-key");
    assert.equal(headers.get("accept"), "application/json");
    assert.equal(headers.get("content-type"), "application/json");
    assert.deepEqual(JSON.parse(String(requestInit?.body)), {
      messages: [
        {
          destinations: [{ to: "+37499123456" }],
          from: "InfoSMS",
          text: "Your Vonix Business verification code is: 123456",
        },
      ],
    });
  } finally {
    env.INFOBIP_API_KEY = originalApiKey;
    env.INFOBIP_BASE_URL = originalBaseUrl;
    env.INFOBIP_SMS_SENDER = originalSender;
    globalThis.fetch = originalFetch;
  }
});

test("Infobip 403 unauthorized responses expose redacted provider diagnostics", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = env.INFOBIP_API_KEY;
  env.INFOBIP_API_KEY = "test-infobip-api-key";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        requestError: {
          serviceException: {
            messageId: "UNAUTHORIZED",
            text: "Private provider detail for +37499123456; code 123456; key f583c1a56297aa728c77a115859ef1ba-695d7a3d-5d47-4e84-b507-a3741e471f6b",
          },
        },
      }),
      { status: 403 },
    );
  try {
    await assert.rejects(
      sendInfobipSms("+37499123456", "123456"),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("Could not deliver verification code") &&
        !error.message.includes("Private provider detail") &&
        !error.message.includes("test-infobip-api-key") &&
        "diagnosticCode" in error &&
        error.diagnosticCode === "SMS_PROVIDER_HTTP_ERROR" &&
        "providerStatus" in error &&
        error.providerStatus === 403 &&
        "providerErrors" in error &&
        JSON.stringify(error.providerErrors) ===
          JSON.stringify([
            {
              code: "UNAUTHORIZED",
              detail:
                "Private provider detail for [PHONE REDACTED]; code [CODE REDACTED]; key [REDACTED]",
            },
          ]),
    );
  } finally {
    env.INFOBIP_API_KEY = originalApiKey;
    globalThis.fetch = originalFetch;
  }
});

test("Infobip provider failures without JSON bodies retain status and hide raw text", async () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = env.INFOBIP_API_KEY;
  env.INFOBIP_API_KEY = "test-infobip-api-key";
  globalThis.fetch = async () => new Response("sensitive provider text", { status: 500 });
  try {
    await assert.rejects(
      sendInfobipSms("+37499123456", "123456"),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes("Could not deliver verification code") &&
        !error.message.includes("sensitive provider text") &&
        "providerStatus" in error &&
        error.providerStatus === 500,
    );
  } finally {
    env.INFOBIP_API_KEY = originalApiKey;
    globalThis.fetch = originalFetch;
  }
});
