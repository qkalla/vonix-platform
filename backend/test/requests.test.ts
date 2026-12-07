import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import { redis } from "../src/redis.js";
import { requestRoutes } from "../src/routes/requests.js";
import "../src/types.js";

test("creates an authenticated guest ride from the cached server quote", async (context) => {
  const quoteId = "c752ef47-02cc-4b97-92c8-33eec55880e5";
  const customerId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
  const quote = {
    id: quoteId,
    service: "taxi",
    rideClass: "start",
    origin: { lat: 40.1792, lng: 44.5151 },
    stops: [{ lat: 40.185, lng: 44.518 }],
    destination: { lat: 40.19, lng: 44.52 },
    fareAmd: 900,
    platformCommissionAmd: 41,
    driverEarningsAmd: 539,
    surgeMultiplier: 1,
  };
  let createdOrder: Record<string, unknown> | undefined;
  const findUniqueDescriptor = Object.getOwnPropertyDescriptor(prisma.order, "findUnique");
  const countDescriptor = Object.getOwnPropertyDescriptor(prisma.order, "count");
  const createDescriptor = Object.getOwnPropertyDescriptor(prisma.order, "create");
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");

  context.mock.method(redis, "get", async () => JSON.stringify(quote));
  context.mock.method(redis, "set", async () => "OK");
  context.mock.method(redis, "incr", async () => 1);
  context.mock.method(redis, "expire", async () => 1);
  context.mock.method(redis, "del", async () => 1);
  const publish = context.mock.method(redis, "publish", async () => 1);
  Object.defineProperty(prisma.order, "findUnique", {
    configurable: true,
    value: async () => null,
  });
  Object.defineProperty(prisma.order, "count", {
    configurable: true,
    value: async () => 0,
  });
  Object.defineProperty(prisma.order, "create", {
    configurable: true,
    value: async (input: { data: unknown }) => {
      createdOrder = input.data as Record<string, unknown>;
      return {
        id: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53",
        status: "REQUESTED",
      };
    },
  });
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (callback: (transaction: unknown) => Promise<unknown>) =>
      callback({
        $queryRaw: async () => [],
        user: {
          findUnique: async () => ({
            cancellationDebtAmd: 0,
            consecutiveCancellations: 0,
          }),
        },
        deferredCancellationFee: { findMany: async () => [] },
        order: {
          create: async (input: { data: unknown }) =>
            prisma.order.create(input as never),
        },
      }),
  });
  context.after(() => {
    if (findUniqueDescriptor) {
      Object.defineProperty(prisma.order, "findUnique", findUniqueDescriptor);
    } else {
      Reflect.deleteProperty(prisma.order, "findUnique");
    }
    if (countDescriptor) {
      Object.defineProperty(prisma.order, "count", countDescriptor);
    } else {
      Reflect.deleteProperty(prisma.order, "count");
    }
    if (createDescriptor) {
      Object.defineProperty(prisma.order, "create", createDescriptor);
    } else {
      Reflect.deleteProperty(prisma.order, "create");
    }
    if (transactionDescriptor) {
      Object.defineProperty(prisma, "$transaction", transactionDescriptor);
    } else {
      Reflect.deleteProperty(prisma, "$transaction");
    }
  });

  const app = Fastify();
  app.register(jwt, { secret: "request-route-unit-test-secret-123456" });
  app.decorate("authenticate", async (request) => {
    await request.jwtVerify();
  });
  app.register(requestRoutes, { prefix: "/v1/requests" });

  try {
    await app.ready();
    const token = app.jwt.sign({ sub: customerId, roles: [Role.CLIENT] });
    const response = await app.inject({
      method: "POST",
      url: "/v1/requests",
      headers: {
        authorization: `Bearer ${token}`,
        "x-idempotency-key": quoteId,
      },
      payload: {
        service: "taxi",
        origin: { lat: 40.1792, lng: 44.5151 },
        stops: [{
          location: { lat: 40.185, lng: 44.518 },
          label: "Opera Square",
        }],
        destination: { lat: 40.19, lng: 44.52 },
        rideOptions: {
          childSeat: true,
          petTransport: false,
          driverInstructions: "Use the side entrance",
          bookForSomeoneElse: false,
          passengerName: "",
          passengerPhone: "",
          accessibilityOptions: [],
        },
        pickupLabel: "Pickup",
        dropoffLabel: "Drop-off",
        quoteId,
        paymentMethod: "cash",
      },
    });
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.json(), {
      requestId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53",
      status: "matching",
    });
    assert.equal(createdOrder?.customerId, customerId);
    assert.equal(createdOrder?.routeQuoteId, quoteId);
    assert.equal(createdOrder?.fareAmd, 900);
    assert.deepEqual(createdOrder?.routeStops, [{
      location: { lat: 40.185, lng: 44.518 },
      label: "Opera Square",
    }]);
    assert.deepEqual(createdOrder?.rideOptions, {
      childSeat: true,
      petTransport: false,
      driverInstructions: "Use the side entrance",
      bookForSomeoneElse: false,
      passengerName: "",
      passengerPhone: "",
      accessibilityOptions: [],
    });
    assert.equal(publish.mock.callCount(), 1);
    assert.deepEqual(publish.mock.calls[0]?.arguments, [
      "dispatch:orders",
      JSON.stringify({ orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53" }),
    ]);
  } finally {
    await app.close();
  }
});
