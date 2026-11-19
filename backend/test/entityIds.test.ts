import assert from "node:assert/strict";
import { test } from "node:test";
import {
  driverIdSchema,
  merchantIdSchema,
  orderIdSchema,
  userIdSchema,
} from "../src/entityIds.js";

const uuidV4 = "7c6d9fd8-49ef-4ad0-9fa0-51d492b44b54";
const uuidV7 = "0192fc5e-2d21-7a8b-9c2d-897c305c8fbb";

test("accepts only matching prefixed UUID v4 or v7 entity identifiers", () => {
  assert.equal(userIdSchema.safeParse(`usr_${uuidV4}`).success, true);
  assert.equal(driverIdSchema.safeParse(`drv_${uuidV4}`).success, true);
  assert.equal(merchantIdSchema.safeParse(`mrt_${uuidV4}`).success, true);
  assert.equal(orderIdSchema.safeParse(`ord_${uuidV4}`).success, true);
  assert.equal(userIdSchema.safeParse(`usr_${uuidV7}`).success, true);
  assert.equal(driverIdSchema.safeParse(`drv_${uuidV7}`).success, true);
  assert.equal(merchantIdSchema.safeParse(`mrt_${uuidV7}`).success, true);
  assert.equal(orderIdSchema.safeParse(`ord_${uuidV7}`).success, true);
  assert.equal(userIdSchema.safeParse(`drv_${uuidV4}`).success, false);
  assert.equal(
    orderIdSchema.safeParse(`ord_${uuidV4.replace("-4ad0", "-7ad0")}`).success,
    true,
  );
  assert.equal(
    orderIdSchema.safeParse(`ord_${uuidV4.replace("-4ad0", "-1ad0")}`).success,
    false,
  );
  assert.equal(orderIdSchema.safeParse("cm12345678901234567890123").success, false);
});
