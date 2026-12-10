import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  hostLockOnRequest,
  isAdminHostPath,
  resetHostLockCache,
} from "../src/security/hostLock.js";

const OPS_HOST = "vx-8f3a9c2e1b7d4051.vonixride.live";

type Captured = { status?: number; body?: unknown };

function makeReply(captured: Captured) {
  return {
    code(status: number) {
      captured.status = status;
      return {
        send(body: unknown) {
          captured.body = body;
          return body;
        },
      };
    },
  };
}

async function call(url: string, headers: Record<string, string>): Promise<Captured> {
  const captured: Captured = {};
  await hostLockOnRequest({ url, headers }, makeReply(captured));
  return captured;
}

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.ADMIN_ALLOWED_HOST;
  delete process.env.ORIGIN_SECRET;
  delete process.env.CF_ACCESS_AUD;
  process.env.NODE_ENV = "production";
  resetHostLockCache();
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  resetHostLockCache();
});

test("isAdminHostPath matches admin surfaces and dispatch aliases", () => {
  assert.equal(isAdminHostPath("/admin"), true);
  assert.equal(isAdminHostPath("/admin/app.js"), true);
  assert.equal(isAdminHostPath("/v1/admin/orders?x=1"), true);
  assert.equal(isAdminHostPath("/api/v1/admin/staff"), true);
  assert.equal(isAdminHostPath("/v1/food/restaurants"), false);
  assert.equal(isAdminHostPath("/health"), false);
});

test("admin route on wrong host returns a plain 404 with no hint", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const result = await call("/admin", { host: "api.vonixride.live" });
  assert.equal(result.status, 404);
  assert.deepEqual(result.body, {
    error: { code: "NOT_FOUND", message: "Route not found." },
  });
});

test("onrender host cannot reach admin login page", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const result = await call("/v1/admin/session", {
    host: "vonix-backend.onrender.com",
  });
  assert.equal(result.status, 404);
});

test("x-forwarded-host is preferred so a Host rewrite cannot bypass the lock", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const result = await call("/admin", {
    host: OPS_HOST,
    "x-forwarded-host": "api.vonixride.live",
  });
  assert.equal(result.status, 404);
});

test("correct host still requires a Cloudflare Access assertion in production", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const missing = await call("/admin", { host: OPS_HOST });
  assert.equal(missing.status, 404);

  const malformed = await call("/admin", {
    host: OPS_HOST,
    "cf-access-jwt-assertion": "not-a-jwt",
  });
  assert.equal(malformed.status, 404);
});

test("correct host + valid assertion shape passes the admin gate", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 300 }),
  ).toString("base64url");
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const assertion = `${header}.${payload}.signature`;
  const result = await call("/admin", {
    host: OPS_HOST,
    "cf-access-jwt-assertion": assertion,
  });
  assert.equal(result.status, undefined);
});

test("expired assertion is rejected", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 60 }),
  ).toString("base64url");
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const result = await call("/admin", {
    host: OPS_HOST,
    "cf-access-jwt-assertion": `${header}.${payload}.signature`,
  });
  assert.equal(result.status, 404);
});

test("non-admin traffic is unaffected by the host lock", async () => {
  process.env.ADMIN_ALLOWED_HOST = OPS_HOST;
  const result = await call("/v1/food/restaurants", {
    host: "api.vonixride.live",
  });
  assert.equal(result.status, undefined);
});

test("ORIGIN_SECRET rejects external requests without the header with 403", async () => {
  process.env.ORIGIN_SECRET = "edge-secret-value";
  const result = await call("/v1/food/restaurants", {
    host: "api.vonixride.live",
    "x-forwarded-for": "203.0.113.7",
  });
  assert.equal(result.status, 403);
  assert.deepEqual(result.body, {
    error: { code: "FORBIDDEN", message: "The request was rejected." },
  });
});

test("ORIGIN_SECRET accepts a matching header", async () => {
  process.env.ORIGIN_SECRET = "edge-secret-value";
  const result = await call("/v1/food/restaurants", {
    host: "api.vonixride.live",
    "x-vonix-origin-secret": "edge-secret-value",
    "x-forwarded-for": "203.0.113.7",
  });
  assert.equal(result.status, undefined);
});

test("ORIGIN_SECRET allows Render's internal health probe without an external XFF", async () => {
  process.env.ORIGIN_SECRET = "edge-secret-value";
  const result = await call("/healthz", { host: "vonix-backend.onrender.com" });
  assert.equal(result.status, undefined);
});

test("ORIGIN_SECRET is not enforced outside production", async () => {
  process.env.NODE_ENV = "development";
  process.env.ORIGIN_SECRET = "edge-secret-value";
  const result = await call("/v1/food/restaurants", {
    host: "localhost",
    "x-forwarded-for": "127.0.0.1",
  });
  assert.equal(result.status, undefined);
});


