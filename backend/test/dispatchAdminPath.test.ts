import assert from "node:assert/strict";
import { test } from "node:test";
import { isOpsPath } from "../src/cfAccess.js";
import { isAdminEdgePath } from "../src/security/edgeGuard.js";
import { isDispatchAdminPath } from "../src/security/dispatchAdminPath.js";
import {
  adminViewForPath,
  isAdminApiPath,
} from "../src/staffRbac.js";

const ADMIN_DISPATCH_PATHS = [
  "/api/dispatch/admin/options",
  "/api/v1/dispatch/admin/options",
  "/v1/dispatch/admin/options",
  "/api/dispatch/state-duty/monthly",
  "/api/v1/dispatch/state-duty/monthly",
  "/v1/dispatch/state-duty/monthly",
];

test("all dispatch administrative aliases receive staff, Access, and edge classification", () => {
  for (const path of ADMIN_DISPATCH_PATHS) {
    assert.equal(isDispatchAdminPath(path), true, path);
    assert.equal(isAdminApiPath(path), true, path);
    assert.equal(adminViewForPath(path), "operations", path);
    assert.equal(isOpsPath(path), true, path);
    assert.equal(isAdminEdgePath(path), true, path);
  }
});

test("customer, merchant, and courier routes do not receive dispatch-admin classification", () => {
  const nonAdminPaths = [
    "/api/dispatch/options",
    "/api/v1/dispatch/tickets",
    "/v1/dispatch/tickets",
    "/api/v1/courier/moped/dashboard",
    "/v1/merchant/orders",
  ];
  for (const path of nonAdminPaths) {
    assert.equal(isDispatchAdminPath(path), false, path);
    assert.equal(isAdminApiPath(path), false, path);
    assert.equal(isOpsPath(path), false, path);
    assert.equal(isAdminEdgePath(path), false, path);
  }
});
