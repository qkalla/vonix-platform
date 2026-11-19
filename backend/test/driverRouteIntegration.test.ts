import assert from "node:assert/strict";
import { OrderStatus, Role } from "@prisma/client";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { test } from "node:test";
import {
  driverAppRoutes,
  driverLocationSchema,
  mopedLocationCompatibilityRoutes,
} from "../src/routes/driverApp.js";
import { mopedCourierRoutes } from "../src/routes/mopedCourier.js";
import {
  orderRoutes,
  shouldRedispatchDriverCancellation,
} from "../src/routes/orders.js";
import "../src/types.js";

test("normalizes omitted telemetry metadata without granting arrival-grade accuracy", () => {
  const parsed = driverLocationSchema.parse({ lat: 40.1792, lng: 44.5151 });
  assert.equal(parsed.mocked, false);
  assert.equal(parsed.accuracyM, 10_000);
  assert.ok(Number.isFinite(Date.parse(parsed.recordedAt)));
  assert.equal(parsed.headingDeg, undefined);
  assert.equal(parsed.speedMps, undefined);
});

test("accepts a bounded GPS heading with optional telemetry metadata", () => {
  const parsed = driverLocationSchema.parse({
    lat: 40.1792,
    lng: 44.5151,
    headingDeg: 274.5,
  });
  assert.equal(parsed.headingDeg, 274.5);
  assert.equal(parsed.mocked, false);
  assert.equal(parsed.accuracyM, 10_000);
});

test("rejects malformed optional telemetry metadata", () => {
  for (const location of [
    { lat: 40.1792, lng: 44.5151, mocked: "false" },
    { lat: 40.1792, lng: 44.5151, accuracyM: "8" },
    { lat: 40.1792, lng: 44.5151, recordedAt: 123 },
    { lat: 40.1792, lng: 44.5151, headingDeg: "north" },
    { lat: 40.1792, lng: 44.5151, headingDeg: 361 },
  ]) {
    assert.equal(driverLocationSchema.safeParse(location).success, false);
  }
});

test("re-dispatches driver cancellations only before pickup departure", () => {
  assert.equal(shouldRedispatchDriverCancellation(OrderStatus.ACCEPTED), true);
  assert.equal(
    shouldRedispatchDriverCancellation(OrderStatus.DRIVER_EN_ROUTE),
    true,
  );
  assert.equal(
    shouldRedispatchDriverCancellation(OrderStatus.ARRIVED_AT_PICKUP),
    true,
  );
  assert.equal(
    shouldRedispatchDriverCancellation(OrderStatus.IN_TRANSIT),
    false,
  );
  assert.equal(
    shouldRedispatchDriverCancellation(OrderStatus.CANCELLED),
    false,
  );
});

test("registers active driver, location, status, and moped compatibility endpoints", async () => {
  const app = Fastify();
  app.register(jwt, { secret: "driver-routes-unit-test-secret-123456" });
  app.decorate("authenticate", async (request) => {
    await request.jwtVerify();
  });
  app.register(driverAppRoutes, { prefix: "/v1/driver" });
  app.register(mopedLocationCompatibilityRoutes, { prefix: "/v1/moped" });
  app.register(orderRoutes, { prefix: "/v1/orders" });

  try {
    await app.ready();
    const routeChecks = [
      ["GET", "/v1/driver/dashboard"],
      ["GET", "/v1/driver/active-ride"],
      ["PUT", "/v1/driver/location"],
      ["POST", "/v1/driver/location"],
      ["PATCH", "/v1/orders/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54/status"],
      ["PUT", "/v1/orders/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54/status"],
    ] as const;
    for (const [method, url] of routeChecks) {
      const response = await app.inject({ method, url });
      assert.notEqual(response.statusCode, 404, `${method} ${url} must be registered`);
      assert.equal(response.statusCode, 401, `${method} ${url} must require authentication`);
    }
  } finally {
    await app.close();
  }
});

test("requires idempotency keys on ride-driver and moped accept routes", async () => {
  const app = Fastify();
  app.register(jwt, { secret: "driver-routes-unit-test-secret-123456" });
  app.decorate("authenticate", async (request) => {
    await request.jwtVerify();
  });
  app.register(driverAppRoutes, { prefix: "/v1/driver" });
  app.register(mopedCourierRoutes, { prefix: "/v1/courier/moped" });

  try {
    await app.ready();
    const rideToken = app.jwt.sign({
      sub: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50",
      roles: [Role.RIDE_DRIVER],
    });
    const mopedToken = app.jwt.sign({
      sub: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
      roles: [Role.MOPED_COURIER],
    });
    const rideResponse = await app.inject({
      method: "POST",
      url: "/v1/driver/requests/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52/accept",
      headers: { authorization: `Bearer ${rideToken}` },
    });
    const mopedResponse = await app.inject({
      method: "POST",
      url: "/v1/courier/moped/deliveries/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52/accept",
      headers: { authorization: `Bearer ${mopedToken}` },
    });

    assert.equal(rideResponse.statusCode, 400);
    assert.equal(
      rideResponse.json().code,
      "IDEMPOTENCY_KEY_REQUIRED",
      JSON.stringify(rideResponse.json()),
    );
    assert.equal(mopedResponse.statusCode, 400);
    assert.equal(mopedResponse.json().code, "IDEMPOTENCY_KEY_REQUIRED");
  } finally {
    await app.close();
  }
});
