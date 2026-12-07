import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role } from "@prisma/client";
import { ApiError } from "../src/errors.js";
import { prisma } from "../src/db.js";
import { redis } from "../src/redis.js";
import { calculatePricingReceipt } from "../src/pricing.js";
import { orderRoutes } from "../src/routes/orders.js";
import { orderCreateSchema } from "../src/schemas.js";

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

  test("mobility order schema requires a server quote identifier", () => {
    const input = {
      type: "RIDE",
      pickupLabel: "Republic Square",
      pickupLatitude: 40.1792,
      pickupLongitude: 44.5151,
      dropoffLabel: "Northern Avenue",
      dropoffLatitude: 40.1872,
      dropoffLongitude: 44.5152,
      fareAmd: 1_500,
    };
    assert.equal(orderCreateSchema.safeParse(input).success, false);
    assert.equal(
      orderCreateSchema.safeParse({
        ...input,
        quoteId: "123e4567-e89b-42d3-a456-426614174000",
      }).success,
      true,
    );
  });

  test("mobility order creation persists the stored quote fare instead of the submitted fare", async (context) => {
    const quoteId = "c752ef47-02cc-4b97-92c8-33eec55880e5";
    const customerId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
    const quote = {
      id: quoteId,
      service: "taxi",
      rideClass: "start",
      origin: { lat: 40.1792, lng: 44.5151 },
      stops: [],
      destination: { lat: 40.19, lng: 44.52 },
      fareAmd: 900,
      platformCommissionAmd: 126,
      driverEarningsAmd: 774,
      surgeMultiplier: 1,
      pricingReceipt: calculatePricingReceipt({
        service: "ride",
        baseFareAmd: 900,
      }),
    };
    let createdOrder: Record<string, unknown> | undefined;
    let findUniqueCalls = 0;
    const findUniqueDescriptor = Object.getOwnPropertyDescriptor(prisma.order, "findUnique");
    const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");
    context.mock.method(redis, "get", async () => JSON.stringify(quote));
    context.mock.method(redis, "set", async () => "OK");
    context.mock.method(redis, "del", async () => 1);
    context.mock.method(redis, "publish", async () => 1);
    Object.defineProperty(prisma.order, "findUnique", {
      configurable: true,
      value: async () => {
        findUniqueCalls += 1;
        if (findUniqueCalls === 1) return null;
        return {
          status: "REQUESTED",
          isOnHold: false,
          driverProfileId: null,
          merchantId: null,
          storeStatus: null,
          updatedAt: new Date(),
          fareAmd: 900,
          customerId,
          driver: null,
          customer: { expoPushToken: null, preferredLanguage: "en" },
        };
      },
    });
    Object.defineProperty(prisma, "$transaction", {
      configurable: true,
      value: async (callback: (transaction: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: async () => [],
          deferredCancellationFee: { findMany: async () => [] },
          order: {
            create: async (input: { data: unknown }) => {
              createdOrder = input.data as Record<string, unknown>;
              return {
                id: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53",
                type: "RIDE",
                status: "REQUESTED",
                fareAmd: 900,
                deferredCancellationFeeAmd: 0,
                pricingReceipt: quote.pricingReceipt,
                createdAt: new Date(),
              };
            },
          },
        }),
    });
    context.after(() => {
      if (findUniqueDescriptor) {
        Object.defineProperty(prisma.order, "findUnique", findUniqueDescriptor);
      } else {
        Reflect.deleteProperty(prisma.order, "findUnique");
      }
      if (transactionDescriptor) {
        Object.defineProperty(prisma, "$transaction", transactionDescriptor);
      } else {
        Reflect.deleteProperty(prisma, "$transaction");
      }
    });

    const app = Fastify();
    app.decorate("authenticate", async (request) => {
      request.user = { sub: customerId, roles: [Role.CLIENT] };
    });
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
        url: "/v1/orders",
        headers: { "x-idempotency-key": quoteId },
        payload: {
          type: "RIDE",
          pickupLabel: "Republic Square",
          pickupLatitude: 40.1792,
          pickupLongitude: 44.5151,
          dropoffLabel: "Northern Avenue",
          dropoffLatitude: 40.19,
          dropoffLongitude: 44.52,
          fareAmd: 1_100,
          quoteId,
        },
      });
      assert.equal(response.statusCode, 201);
      assert.equal(createdOrder?.fareAmd, 900);
      assert.equal(createdOrder?.routeQuoteId, quoteId);
    } finally {
      await app.close();
    }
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
