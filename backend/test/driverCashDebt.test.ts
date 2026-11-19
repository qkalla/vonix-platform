import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DRIVER_CASH_DEBT_LIMIT_AMD,
  driverCashDispatchStatus,
} from "../src/driverCashDebt.js";

test("cash debt at the 10,000 AMD limit blocks new dispatch", () => {
  assert.equal(DRIVER_CASH_DEBT_LIMIT_AMD, 10_000);
  assert.equal(
    driverCashDispatchStatus(9_999, true, null),
    "AVAILABLE",
  );
  assert.equal(
    driverCashDispatchStatus(10_000, true, null),
    "BLOCKED_PENDING_CASH_SETTLEMENT",
  );
  assert.equal(
    driverCashDispatchStatus(10_001, true, null),
    "BLOCKED_PENDING_CASH_SETTLEMENT",
  );
});

test("cash settlement restores availability without overriding manual offline or suspension", () => {
  assert.equal(driverCashDispatchStatus(0, true, null), "AVAILABLE");
  assert.equal(driverCashDispatchStatus(0, false, null), "OFFLINE");
  assert.equal(
    driverCashDispatchStatus(0, true, new Date(Date.now() + 60_000)),
    "SUSPENDED",
  );
});
