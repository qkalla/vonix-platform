import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role } from "@prisma/client";
import { ApiError } from "../src/errors.js";
import { orderRoutes } from "../src/routes/orders.js";

test("registers courier pickup verification as an independent order route", async () => {
  const app = Fastify();
  app.decorate("authenticate", async () => {});
  app.register(orderRoutes, { prefix: "/v1/orders" });
  try {
    await app.ready();
    const routes = app.printRoutes({ commonPrefix: false });
    assert.match(routes, /verify-pickup/);
    assert.match(routes, /feedback/);
    assert.match(routes, /cancel/);
    assert.match(routes, /control/);
    assert.match(routes, /edit/);
  } finally {
    await app.close();
  }
});

test("reports pickup QR codes that belong to a different order", async () => {
  const app = Fastify();
  app.decorate("authenticate", async () => {});
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
    }
    throw error;
  });
  app.register(orderRoutes, { prefix: "/v1/orders" });
  try {
    await app.ready();
    const response = await app.inject({
      method: "POST",
      url: "/v1/orders/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52/verify-pickup",
      payload: {
        payload: JSON.stringify({
          orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53",
          orderVerificationPin: "12345678",
        }),
      },
    });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "PICKUP_QR_ORDER_MISMATCH");
  } finally {
    await app.close();
  }
});

test("rejects order creation for accounts without the client role", async () => {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.user = {
      sub: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50",
      roles: [Role.ADMIN],
    };
  });
  app.register(orderRoutes, { prefix: "/v1/orders" });
  try {
    await app.ready();
    const response = await app.inject({
      method: "POST",
      url: "/v1/orders",
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, "CLIENT_ACCESS_REQUIRED");
  } finally {
    await app.close();
  }
});
