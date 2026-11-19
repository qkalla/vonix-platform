import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { registerAuthRoutes } from "../src/auth.js";
import {
  assertPhoneAccountCanRegister,
  partnerAuthRoutes,
} from "../src/routes/partnerAuth.js";
import { identityRoutes } from "../src/routes/identity.js";
import {
  adminVerificationRoutes,
  verificationRoutes,
} from "../src/routes/verification.js";
import { merchantRoutes } from "../src/routes/merchants.js";
import {
  ballerineDocumentRoutes,
  ballerineWebhookRoutes,
} from "../src/ballerine.js";
import { createAccountId } from "../src/accountId.js";

test("generates human-readable Vonix account IDs", () => {
  assert.match(createAccountId(), /^VNX-[ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);
  assert.match(createAccountId("business"), /^VNX-BIZ-[ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);
});

test("phone registration blocks already verified accounts with the login message", () => {
  assert.throws(
    () => assertPhoneAccountCanRegister({ phoneVerifiedAt: new Date() }),
    (error: unknown) =>
      error instanceof Error &&
      error.message === "Account already exists. Please log in." &&
      "statusCode" in error &&
      error.statusCode === 400 &&
      "code" in error &&
      error.code === "ACCOUNT_EXISTS",
  );
});

test("phone registration allows a phone account that has not been verified", () => {
  assert.doesNotThrow(() =>
    assertPhoneAccountCanRegister({ phoneVerifiedAt: null }),
  );
  assert.doesNotThrow(() => assertPhoneAccountCanRegister(null));
});

test("registers the partner registration, OTP, and sign-in routes used by Vonix Business", async () => {
  const app = Fastify();
  app.decorate("authenticate", async () => {});
  app.register(partnerAuthRoutes, { prefix: "/v1/partner/auth" });
  app.register(registerAuthRoutes, { prefix: "/v1/auth" });
  app.register(registerAuthRoutes, { prefix: "/api/v1/vonix/auth" });
  app.register(identityRoutes, { prefix: "/v1/identity" });
  app.register(verificationRoutes, { prefix: "/api/v1/verification" });
  app.register(adminVerificationRoutes, { prefix: "/api/v1/admin" });
  app.register(merchantRoutes, { prefix: "/api/v1/merchants" });
  app.register(ballerineWebhookRoutes, { prefix: "/api/v1/verification" });
  app.register(ballerineDocumentRoutes, { prefix: "/api/v1/verification" });
  try {
    await app.ready();
    for (const route of [
      "registrations",
      "registrations/email/verify",
      "registrations/phone/resend",
      "registrations/phone/verify",
      "otp/send",
      "otp/email/send",
      "otp/email/verify",
      "otp/verify",
      "demo-session",
      "login",
      "refresh",
      "logout",
    ]) {
      assert.equal(
        app.hasRoute({ method: "POST", url: `/v1/partner/auth/${route}` }),
        true,
      );
    }
    assert.equal(
      app.hasRoute({ method: "GET", url: "/v1/partner/auth/profile" }),
      true,
    );
    assert.equal(
      app.hasRoute({ method: "POST", url: "/v1/auth/otp/send" }),
      true,
    );
    assert.equal(
      app.hasRoute({ method: "POST", url: "/v1/auth/otp/request" }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/v1/auth/whatsapp/send-otp",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/v1/auth/whatsapp/verify-otp",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/vonix/auth/whatsapp/send-otp",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/vonix/auth/whatsapp/verify-otp",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/v1/identity/merchant-applications/:applicationId/documents",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "PATCH",
        url: "/v1/identity/applications/:applicationId/review",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/verification/start",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "GET",
        url: "/api/v1/verification/status",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/admin/verification/manual-approve",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/merchants/verification/submit",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "GET",
        url: "/api/v1/merchants/verification/status",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "POST",
        url: "/api/v1/verification/ballerine/webhook",
      }),
      true,
    );
    assert.equal(
      app.hasRoute({
        method: "GET",
        url: "/api/v1/verification/ballerine/documents/:documentId",
      }),
      true,
    );
  } finally {
    await app.close();
  }
});
