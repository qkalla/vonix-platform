import assert from "node:assert/strict";
import { test } from "node:test";
import { buildServer } from "../src/server.js";

const PROTECTED_URLS = [
  "/v1/orders",
  "/api/v1/orders",
  "/v1/addresses",
  "/api/v1/addresses",
  "/v1/support/chat/active",
  "/v1/loyalty/coins",
  "/v1/tracking/batch",
];

const PUBLIC_URLS = [
  "/v1/search?q=coffee",
  "/v1/catalog/templates",
  "/v1/security/pow-challenge",
  "/v1/navigation/tts?text=hello",
  "/v1/app/config",
  "/v1/promotions/active",
  "/api/v1/app/config",
  "/api/v1/promotions/active",
];

test("default-deny: protected API routes return 401 without a token", async () => {
  const app = buildServer();
  try {
    for (const url of PROTECTED_URLS) {
      const response = await app.inject({ method: "GET", url });
      assert.equal(response.statusCode, 401, `${url} should require auth`);
    }
  } finally {
    await app.close();
  }
});

test("default-deny: allowlisted public routes are not auth-rejected", async () => {
  const app = buildServer();
  try {
    for (const url of PUBLIC_URLS) {
      const response = await app.inject({ method: "GET", url });
      assert.notEqual(
        response.statusCode,
        401,
        `${url} is public and must not return 401`,
      );
    }
  } finally {
    await app.close();
  }
});
