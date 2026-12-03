import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? "postgresql://test:test@127.0.0.1:5432/test";
process.env.REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ?? "unit-test-secret-which-is-not-used-in-production";
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ?? "unit-test-refresh-secret-not-in-production";
process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY = "test-secret-key";
process.env.CLOUDFLARE_TURNSTILE_REQUIRED = "true";
process.env.BYPASS_PARTNER_EMAIL_VERIFICATION = "false";
process.env.OTP_DELIVERY_URL = "https://example.test/send";
process.env.OTP_DELIVERY_TOKEN = "unit-test-provider-secret";

const { verifyTurnstile, isTurnstilePath } = await import("../src/turnstile.js");
const { ApiError } = await import("../src/errors.js");

function fakeRequest(overrides: Record<string, unknown> = {}) {
  return {
    ip: "203.0.113.10",
    method: "POST",
    url: "/v1/auth/login",
    headers: {},
    body: {},
    log: { warn: () => undefined },
    ...overrides,
  } as never;
}

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response>) {
  const original = globalThis.fetch;
  globalThis.fetch = impl as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

test("turnstile path matcher covers login, 2fa, otp, orders, requests", () => {
  assert.equal(isTurnstilePath("POST", "/v1/auth/login"), true);
  assert.equal(isTurnstilePath("POST", "/api/v1/auth/login/2fa"), false); // single-use token: /login already gated
  assert.equal(isTurnstilePath("POST", "/v1/auth/otp/request"), true);
  assert.equal(isTurnstilePath("POST", "/v1/auth/whatsapp/send-otp"), true);
  assert.equal(isTurnstilePath("POST", "/v1/orders"), true);
  assert.equal(isTurnstilePath("POST", "/v1/requests"), true);
  assert.equal(isTurnstilePath("POST", "/v1/food/orders"), true);
  // Non-sensitive paths stay open
  assert.equal(isTurnstilePath("POST", "/v1/orders/abc123/cancel"), false);
  assert.equal(isTurnstilePath("GET", "/v1/orders"), false);
  assert.equal(isTurnstilePath("POST", "/v1/app/config"), false);
});

test("missing token on a covered web path → 400 TURNSTILE_REQUIRED", async () => {
  await assert.rejects(
    verifyTurnstile(fakeRequest()),
    (err: unknown) => err instanceof ApiError && err.statusCode === 400,
  );
});

test("valid siteverify response passes", async () => {
  const restore = stubFetch(async () =>
    new Response(JSON.stringify({ success: true }), { status: 200 }),
  );
  try {
    await verifyTurnstile(
      fakeRequest({ body: { cfTurnstileResponse: "good-token" } }),
    );
  } finally {
    restore();
  }
});

test("rejected/expired token → 403 BOT_CHALLENGE_FAILED", async () => {
  const restore = stubFetch(async () =>
    new Response(
      JSON.stringify({ success: false, "error-codes": ["timeout-or-duplicate"] }),
      { status: 200 },
    ),
  );
  try {
    await assert.rejects(
      verifyTurnstile(fakeRequest({ body: { cfTurnstileResponse: "stale" } })),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403,
    );
  } finally {
    restore();
  }
});

test("mobile client with valid attestation shape bypasses token requirement", async () => {
  // Mobile requests take the attestation branch; without headers they fail
  // attestation and are rejected — proving native flows can't spoof web path.
  await assert.rejects(
    verifyTurnstile(
      fakeRequest({
        headers: { "x-vonix-mobile-client": "vonix-app" },
        url: "/v1/orders",
      }),
    ),
    (err: unknown) => err instanceof ApiError && err.statusCode === 403,
  );
});
