import assert from "node:assert/strict";
import { test } from "node:test";
import { OrderStatus } from "@prisma/client";
import { prisma } from "../src/db.js";
import {
  cancelOrderWithDeferredFee,
  createOrderWithPendingCancellationFees,
  isDeferredCancellationFeeDue,
} from "../src/deferredCancellationFees.js";

const customerId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
const driverId = "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51";
const orderId = "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52";

test("cancellation fees only start after arrival plus a full 60 seconds", () => {
  const arrivedAt = new Date("2026-11-02T10:00:00.000Z");
  assert.equal(
    isDeferredCancellationFeeDue(
      OrderStatus.DRIVER_EN_ROUTE,
      new Date(arrivedAt.getTime() - 120_000),
      new Date(arrivedAt.getTime() + 120_000),
    ),
    false,
  );
  assert.equal(
    isDeferredCancellationFeeDue(
      OrderStatus.ARRIVED_AT_PICKUP,
      null,
      new Date(arrivedAt.getTime() + 60_000),
    ),
    false,
  );
  assert.equal(
    isDeferredCancellationFeeDue(
      OrderStatus.ARRIVED_AT_PICKUP,
      arrivedAt,
      new Date(arrivedAt.getTime() + 59_999),
    ),
    false,
  );
  assert.equal(
    isDeferredCancellationFeeDue(
      OrderStatus.ARRIVED_AT_PICKUP,
      arrivedAt,
      new Date(arrivedAt.getTime() + 60_000),
    ),
    true,
  );
  assert.equal(
    isDeferredCancellationFeeDue(
      OrderStatus.PREPARING,
      arrivedAt,
      new Date(arrivedAt.getTime() + 60_000),
    ),
    true,
  );
});

test("qualifying cancellation records a pending 100/100 allocation atomically", async (context) => {
  let feeData: Record<string, unknown> | undefined;
  let ledgerData: Record<string, unknown>[] | undefined;
  let orderUpdate: unknown;
  const pickupArrivedAt = new Date(Date.now() - 60_000);
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (callback: (transaction: unknown) => Promise<unknown>) =>
      callback({
        $queryRaw: async () => [],
        order: {
          findFirst: async () => ({
            id: orderId,
            status: OrderStatus.ARRIVED_AT_PICKUP,
            pickupArrivedAt,
            driverProfileId: driverId,
            storeStatus: null,
            createdAt: new Date(Date.now() - 120_000),
          }),
          updateMany: async (input: unknown) => {
            orderUpdate = input;
            return { count: 1 };
          },
        },
        deferredCancellationFee: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            feeData = data;
            return {};
          },
        },
        orderLedgerEntry: {
          createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
            ledgerData = data;
            return { count: data.length };
          },
        },
        user: {
          update: async () => ({ cancellationDebtAmd: 0 }),
        },
        customerCancellationDebtEntry: {
          create: async () => ({}),
        },
      }),
  });
  context.after(() => {
    if (transactionDescriptor) {
      Object.defineProperty(prisma, "$transaction", transactionDescriptor);
    } else {
      Reflect.deleteProperty(prisma, "$transaction");
    }
  });

  const result = await cancelOrderWithDeferredFee({
    orderId,
    customerAccountId: customerId,
    expectedStatus: OrderStatus.ARRIVED_AT_PICKUP,
    changedErrorCode: "ORDER_CHANGED",
    changedErrorMessage: "changed",
  });

  assert.equal(result.feeAmd, 200);
  assert.equal(result.alreadyCancelled, false);
  assert.equal(feeData?.customerAccountId, customerId);
  assert.equal(feeData?.driverProfileId, driverId);
  assert.equal(feeData?.amountAmd, 200);
  assert.equal(feeData?.driverAllocationAmd, 100);
  assert.equal(feeData?.platformAllocationAmd, 100);
  assert.equal(ledgerData?.length, 2);
  assert.deepEqual(
    ledgerData?.map(({ party, accountId, grossAmd }) => ({
      party,
      accountId,
      grossAmd,
    })),
    [
      { party: "DRIVER", accountId: driverId, grossAmd: 100 },
      { party: "VONIX", accountId: "vonix_platform", grossAmd: 100 },
    ],
  );
  assert.deepEqual(orderUpdate, {
    where: {
      id: orderId,
      customerId: customerId,
      status: OrderStatus.ARRIVED_AT_PICKUP,
      pickupArrivedAt,
      driverProfileId: driverId,
    },
    data: { status: OrderStatus.CANCELLED, isOnHold: false },
  });
});

test("repeated cancellation does not create another fee", async (context) => {
  let feeCreateCount = 0;
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (callback: (transaction: unknown) => Promise<unknown>) =>
      callback({
        $queryRaw: async () => [],
        order: {
          findFirst: async () => ({
            id: orderId,
            status: OrderStatus.CANCELLED,
            pickupArrivedAt: new Date(Date.now() - 60_000),
            driverProfileId: driverId,
            storeStatus: null,
          }),
          updateMany: async () => {
            throw new Error("A repeated cancellation must not update the order.");
          },
        },
        deferredCancellationFee: {
          create: async () => {
            feeCreateCount += 1;
            return {};
          },
        },
        orderLedgerEntry: { createMany: async () => ({ count: 0 }) },
      }),
  });
  context.after(() => {
    if (transactionDescriptor) {
      Object.defineProperty(prisma, "$transaction", transactionDescriptor);
    } else {
      Reflect.deleteProperty(prisma, "$transaction");
    }
  });

  const result = await cancelOrderWithDeferredFee({
    orderId,
    customerAccountId: customerId,
    expectedStatus: OrderStatus.ARRIVED_AT_PICKUP,
    changedErrorCode: "ORDER_CHANGED",
    changedErrorMessage: "changed",
  });

  assert.deepEqual(result, {
    alreadyCancelled: true,
    feeAmd: 0,
    cancellationDebtAmd: 0,
  });
  assert.equal(feeCreateCount, 0);
});

test("checkout adds the balance once and preserves its allocation receipt", async (context) => {
  let orderData: Record<string, unknown> | undefined;
  let includedData: Record<string, unknown> | undefined;
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");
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
        deferredCancellationFee: {
          findMany: async () => [{
            id: "cfee_1",
            originalOrderId: orderId,
            customerAccountId: customerId,
            driverProfileId: driverId,
            driverAllocationAmd: 100,
            platformAccountId: "vonix_platform",
            platformAllocationAmd: 100,
            amountAmd: 200,
            createdAt: new Date("2026-11-02T10:00:00.000Z"),
          }],
          updateMany: async ({ data }: { data: Record<string, unknown> }) => {
            includedData = data;
            return { count: 1 };
          },
        },
        order: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            orderData = data;
            return { id: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b53" };
          },
        },
      }),
  });
  context.after(() => {
    if (transactionDescriptor) {
      Object.defineProperty(prisma, "$transaction", transactionDescriptor);
    } else {
      Reflect.deleteProperty(prisma, "$transaction");
    }
  });

  await createOrderWithPendingCancellationFees(
    customerId,
    {
      customerId,
      type: "RIDE",
      pickupLabel: "Pickup",
      pickupLatitude: 40.1,
      pickupLongitude: 44.5,
      dropoffLabel: "Drop-off",
      dropoffLatitude: 40.2,
      dropoffLongitude: 44.6,
      fareAmd: 600,
    },
    { id: true },
  );

  assert.equal(orderData?.fareAmd, 800);
  assert.equal(orderData?.deferredCancellationFeeAmd, 200);
  const receipt = orderData?.pricingReceipt as {
    totalAmd: number;
    deferredCancellationFeeAmd: number;
    cancellationFeeDriverAllocationAmd: number;
    cancellationFeePlatformAllocationAmd: number;
    lines: { label: string; amountAmd: number }[];
  };
  assert.equal(receipt.totalAmd, 800);
  assert.equal(receipt.deferredCancellationFeeAmd, 200);
  assert.equal(receipt.cancellationFeeDriverAllocationAmd, 100);
  assert.equal(receipt.cancellationFeePlatformAllocationAmd, 100);
  assert.equal(
    receipt.lines.some((line) =>
      line.label === "Deferred cancellation fee" && line.amountAmd === 200,
    ),
    true,
  );
  assert.equal(includedData?.status, "INCLUDED_IN_CHECKOUT");
});

test("checkout is not blocked by outstanding cancellation debt", async (context) => {
  let orderData: Record<string, unknown> | undefined;
  const transactionDescriptor = Object.getOwnPropertyDescriptor(prisma, "$transaction");
  Object.defineProperty(prisma, "$transaction", {
    configurable: true,
    value: async (callback: (transaction: unknown) => Promise<unknown>) =>
      callback({
        $queryRaw: async () => [],
        user: {
          findUnique: async () => ({
            cancellationDebtAmd: 900,
            consecutiveCancellations: 6,
          }),
        },
        deferredCancellationFee: {
          findMany: async () => [],
          updateMany: async () => ({ count: 0 }),
        },
        order: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            orderData = data;
            return { id: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54" };
          },
        },
      }),
  });
  context.after(() => {
    if (transactionDescriptor) {
      Object.defineProperty(prisma, "$transaction", transactionDescriptor);
    } else {
      Reflect.deleteProperty(prisma, "$transaction");
    }
  });

  await createOrderWithPendingCancellationFees(
    customerId,
    {
      customerId,
      type: "RIDE",
      pickupLabel: "Pickup",
      pickupLatitude: 40.1,
      pickupLongitude: 44.5,
      dropoffLabel: "Drop-off",
      dropoffLatitude: 40.2,
      dropoffLongitude: 44.6,
      fareAmd: 600,
    },
    { id: true },
  );

  assert.equal(orderData?.fareAmd, 600);
  assert.equal(orderData?.deferredCancellationFeeAmd, 0);
});
