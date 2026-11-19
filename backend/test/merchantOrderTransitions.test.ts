import assert from "node:assert/strict";
import { OrderStatus, StoreOrderStatus } from "@prisma/client";
import { test } from "node:test";
import {
  actionAlreadyApplied,
  canMerchantCancelOrder,
  canMerchantEditOrder,
  canDispatchAnotherCourier,
  courierDispatchTime,
  sourceStatusesForAction,
} from "../src/routes/merchants.js";

test("merchant order actions are idempotent after a duplicate or stale request", () => {
  assert.equal(actionAlreadyApplied("accept", StoreOrderStatus.ACCEPTED), true);
  assert.equal(actionAlreadyApplied("accept", StoreOrderStatus.PREPARING), true);
  assert.equal(actionAlreadyApplied("accept", StoreOrderStatus.READY_FOR_PICKUP), true);
  assert.equal(actionAlreadyApplied("preparing", StoreOrderStatus.PREPARING), true);
  assert.equal(actionAlreadyApplied("preparing", StoreOrderStatus.READY_FOR_PICKUP), true);
  assert.equal(actionAlreadyApplied("ready", StoreOrderStatus.READY_FOR_PICKUP), true);
  assert.deepEqual(sourceStatusesForAction("ready"), [
    StoreOrderStatus.ACCEPTED,
    StoreOrderStatus.PREPARING,
  ]);
  assert.deepEqual(sourceStatusesForAction("dispatch"), [
    StoreOrderStatus.ACCEPTED,
    StoreOrderStatus.PREPARING,
  ]);
});

test("courier dispatch is scheduled exactly halfway through merchant preparation", () => {
  const acceptedAt = new Date("2026-10-24T16:00:00.000Z");
  assert.equal(
    courierDispatchTime(acceptedAt, 30).toISOString(),
    "2026-10-24T16:15:00.000Z",
  );
  assert.throws(() => courierDispatchTime(acceptedAt, 30, 0.8));
});

test("merchant order actions still reject transitions that have not occurred", () => {
  assert.equal(actionAlreadyApplied("accept", StoreOrderStatus.PENDING), false);
  assert.equal(actionAlreadyApplied("preparing", StoreOrderStatus.PENDING), false);
  assert.equal(actionAlreadyApplied("ready", StoreOrderStatus.PREPARING), false);
  assert.equal(actionAlreadyApplied("ready", StoreOrderStatus.PENDING), false);
});

test("courier search can be requested at most twice and never after assignment", () => {
  assert.equal(actionAlreadyApplied("dispatch", StoreOrderStatus.ACCEPTED), false);
  assert.equal(canDispatchAnotherCourier(0, false), true);
  assert.equal(canDispatchAnotherCourier(1, false), true);
  assert.equal(canDispatchAnotherCourier(2, false), false);
  assert.equal(canDispatchAnotherCourier(0, true), false);
});

test("merchant cancellation is allowed before pickup verification only", () => {
  for (const status of [
    OrderStatus.REQUESTED,
    OrderStatus.ACCEPTED,
    OrderStatus.DRIVER_EN_ROUTE,
    OrderStatus.ARRIVED_AT_PICKUP,
    OrderStatus.PREPARING,
    OrderStatus.READY_FOR_PICKUP,
  ]) {
    assert.equal(canMerchantCancelOrder(status, null), true);
  }
  assert.equal(
    canMerchantCancelOrder(OrderStatus.READY_FOR_PICKUP, new Date()),
    false,
  );
  assert.equal(canMerchantCancelOrder(OrderStatus.READY_FOR_DELIVERY, null), false);
  assert.equal(canMerchantCancelOrder(OrderStatus.PICKED_UP, null), false);
  assert.equal(canMerchantCancelOrder(OrderStatus.IN_TRANSIT, null), false);
  assert.equal(canMerchantCancelOrder(OrderStatus.CANCELLED, null), false);
});

test("merchant edits stay open through courier assignment until pickup verification", () => {
  for (const status of [
    OrderStatus.REQUESTED,
    OrderStatus.ACCEPTED,
    OrderStatus.DRIVER_EN_ROUTE,
    OrderStatus.ARRIVED_AT_PICKUP,
    OrderStatus.PREPARING,
    OrderStatus.READY_FOR_PICKUP,
  ]) {
    assert.equal(canMerchantEditOrder(status, null), true);
  }
  assert.equal(
    canMerchantEditOrder(OrderStatus.READY_FOR_PICKUP, new Date()),
    false,
  );
  assert.equal(canMerchantEditOrder(OrderStatus.PICKED_UP, null), false);
  assert.equal(canMerchantEditOrder(OrderStatus.CANCELLED, null), false);
  assert.equal(canMerchantEditOrder(OrderStatus.DELIVERED, null), false);
});
