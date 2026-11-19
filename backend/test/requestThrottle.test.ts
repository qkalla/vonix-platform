import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isThrottleLimitExceeded,
  throttlePolicyFor,
} from "../src/requestThrottle.js";

test("critical request endpoints have bounded policies", () => {
  assert.equal(throttlePolicyFor("POST", "/v1/routes/quote")?.scope, "quote");
  assert.equal(throttlePolicyFor("POST", "/api/v1/dispatch/options?x=1")?.scope, "dispatch-options");
  assert.equal(throttlePolicyFor("POST", "/api/v1/requests")?.scope, "ride-create");
  assert.equal(
    throttlePolicyFor("POST", "/v1/driver/requests/ord_123/accept")?.scope,
    "driver-dispatch-action",
  );
  assert.equal(throttlePolicyFor("GET", "/v1/routes/quote"), undefined);
  assert.equal(throttlePolicyFor("POST", "/v1/orders"), undefined);
});

test("development allows more iteration while production limits remain unchanged", () => {
  assert.equal(
    throttlePolicyFor("POST", "/v1/routes/quote", "development")?.limit,
    60,
  );
  assert.equal(
    throttlePolicyFor("POST", "/v1/routes/quote", "production")?.limit,
    30,
  );
});

test("throttle limits reject only requests above the configured count", () => {
  assert.equal(isThrottleLimitExceeded(30, 30), false);
  assert.equal(isThrottleLimitExceeded(31, 30), true);
});
