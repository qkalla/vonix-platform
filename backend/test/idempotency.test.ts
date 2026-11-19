import assert from "node:assert/strict";
import type { FastifyRequest } from "fastify";
import { test } from "node:test";
import { requireIdempotencyKey } from "../src/idempotency.js";
import { ApiError } from "../src/errors.js";
import { redis } from "../src/redis.js";

function requestWith(headers: Record<string, string>): FastifyRequest {
  return {
    headers,
    body: { orderId: "order-1" },
    user: { sub: "customer-1" },
  } as unknown as FastifyRequest;
}

test("requires a valid idempotency key for protected mutations", async () => {
  await assert.rejects(
    requireIdempotencyKey(requestWith({}), "driver-order-accept"),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 400 &&
      error.code === "IDEMPOTENCY_KEY_REQUIRED",
  );
});

test("stores the authenticated user, scope, and request fingerprint atomically", async (context) => {
  let storedKey = "";
  const set = context.mock.method(
    redis,
    "set",
    async (...args: unknown[]) => {
      storedKey = String(args[0]);
      assert.match(String(args[1]), /^[a-f0-9]{64}$/);
      assert.deepEqual(args.slice(2), ["EX", 86_400, "NX"]);
      return "OK";
    },
  );

  await requireIdempotencyKey(
    requestWith({ "x-idempotency-key": "request_123456789012345" }),
    "driver-order-accept",
  );

  assert.equal(
    storedKey,
    "idempotency:v1:customer-1:driver-order-accept:request_123456789012345",
  );
  assert.equal(set.mock.callCount(), 1);
});
