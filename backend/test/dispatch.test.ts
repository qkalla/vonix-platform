import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role } from "@prisma/client";
import { dispatchRoutes } from "../src/routes/dispatch.js";

test("dispatch admin routes reject non-administrator accounts", async () => {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.user = { sub: "usr_client", sid: "session", roles: [Role.CLIENT] };
  });
  app.register(dispatchRoutes, { prefix: "/dispatch" });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/dispatch/admin/options",
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().code, "FORBIDDEN");
  } finally {
    await app.close();
  }
});

test("dispatch admin options report configured controls without claiming provider integrations", async () => {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.user = { sub: "usr_admin", sid: "session", roles: [Role.ADMIN] };
  });
  app.register(dispatchRoutes, { prefix: "/dispatch" });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/dispatch/admin/options",
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      services: ["RIDE", "EXPRESS_MOPED", "CARGO", "FOOD_DELIVERY", "GROCERY_PICKUP", "PHARMA_PRESCRIPTION"],
      orderStatuses: [
        "REQUESTED",
        "PAYMENT_FAILED_PENDING_RETRY",
        "ACCEPTED",
        "DRIVER_EN_ROUTE",
        "ARRIVED_AT_PICKUP",
        "PREPARING",
        "READY_FOR_PICKUP",
        "READY_FOR_DELIVERY",
        "PICKED_UP",
        "IN_TRANSIT",
        "DELIVERED",
        "COMPLETED",
        "CANCELLED",
      ],
      cashDebtLimitAmd: 10_000,
      supportsVerifiedManualCashSettlement: true,
      paymentProviderConfigured: false,
      bankTransfersAutomated: false,
    });
  } finally {
    await app.close();
  }
});
