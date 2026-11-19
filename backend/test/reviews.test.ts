import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import { calculatePricingReceipt } from "../src/pricing.js";
import { orderRoutes } from "../src/routes/orders.js";
import "../src/types.js";

test("completed ride review saves the driver rating and tip atomically", async (context) => {
  const orderId = "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53";
  const customerId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
  let reviewData: Record<string, unknown> | undefined;
  let tipData: Record<string, unknown> | undefined;
  let financialData: Record<string, unknown> | undefined;
  let ledgerData: Record<string, unknown> | undefined;
  const driverId = "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b55";
  const receipt = calculatePricingReceipt({
    service: "ride",
    baseFareAmd: 1_000,
  });
  const findUniqueDescriptor = Object.getOwnPropertyDescriptor(prisma.order, "findUnique");
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");

  Object.defineProperty(prisma.order, "findUnique", {
    configurable: true,
    value: async () => ({
      id: orderId,
      customerId,
      status: "COMPLETED",
      fareAmd: 1_000,
      driverTipAmd: 0,
      driverProfileId: driverId,
      pricingReceipt: receipt,
      driver: { userId: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54" },
      merchant: null,
    }),
  });
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (
      callback: (transaction: {
        $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
        review: { create: (input: { data: Record<string, unknown> }) => Promise<unknown> };
        order: { update: (input: { data: Record<string, unknown> }) => Promise<unknown> };
        orderFinancials: {
          findUnique: (input: unknown) => Promise<{ id: string }>;
          update: (input: { data: Record<string, unknown> }) => Promise<unknown>;
        };
        orderLedgerEntry: {
          findUnique: (input: unknown) => Promise<{ id: string }>;
          update: (input: { data: Record<string, unknown> }) => Promise<unknown>;
        };
      }) => Promise<unknown>,
    ) => callback({
      $queryRaw: async () => [],
      review: {
        create: async ({ data }) => {
          reviewData = data;
          return {
            id: "review-1",
            orderId,
            subjectId: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54",
            rating: data.rating,
            comment: data.comment,
            createdAt: new Date("2026-10-24T00:00:00.000Z"),
          };
        },
      },
      order: {
        update: async ({ data }) => {
          tipData = data;
          return { id: orderId };
        },
      },
      orderFinancials: {
        findUnique: async () => ({ id: "financial-1" }),
        update: async ({ data }) => {
          financialData = data;
          return { id: "financial-1" };
        },
      },
      orderLedgerEntry: {
        findUnique: async () => ({ id: "ledger-1" }),
        update: async ({ data }) => {
          ledgerData = data;
          return { id: "ledger-1" };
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
  app.register(jwt, { secret: "order-review-unit-test-secret-123456" });
  app.decorate("authenticate", async (request) => {
    await request.jwtVerify();
  });
  app.register(orderRoutes, { prefix: "/v1/orders" });
  try {
    await app.ready();
    const token = app.jwt.sign({ sub: customerId, roles: [Role.CLIENT] });
    const response = await app.inject({
      method: "POST",
      url: `/v1/orders/${orderId}/reviews`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        subject: "driver",
        rating: 5,
        comment: "Friendly and on time",
        tipAmd: 200,
      },
    });

    assert.equal(response.statusCode, 201);
    assert.equal(reviewData?.rating, 5);
    assert.equal(reviewData?.comment, "Friendly and on time");
    assert.deepEqual(tipData?.driverTipAmd, 200);
    assert.deepEqual(tipData?.fareAmd, { increment: 200 });
    assert.equal(
      (tipData?.pricingReceipt as { totalAmd: number }).totalAmd,
      receipt.totalAmd + 200,
    );
    assert.deepEqual(financialData, {
      grossFare: { increment: 200 },
      driverPayout: { increment: 200 },
    });
    assert.deepEqual(ledgerData, {
      grossAmd: { increment: 200 },
      payoutAmd: { increment: 200 },
    });
  } finally {
    await app.close();
  }
});
