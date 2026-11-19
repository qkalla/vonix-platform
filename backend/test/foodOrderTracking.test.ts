import assert from "node:assert/strict";
import test from "node:test";
import { CatalogCategory, StoreOrderStatus } from "@prisma/client";
import {
  foodStoreCategory,
  foodTrackingStage,
  orderStatusForClient,
} from "../src/foodOrderTracking.js";

test("driver acceptance advances a ready merchant order to courier heading to store", () => {
  const order = {
    status: "ACCEPTED",
    storeStatus: StoreOrderStatus.READY_FOR_PICKUP,
  };
  assert.equal(orderStatusForClient(order), "confirmed");
  assert.equal(foodTrackingStage(order), 2);
});

test("a ready order stays in the merchant stage before courier acceptance", () => {
  const order = {
    status: "REQUESTED",
    storeStatus: StoreOrderStatus.READY_FOR_PICKUP,
  };
  assert.equal(orderStatusForClient(order), "preparing");
  assert.equal(foodTrackingStage(order), 1);
});

test("preserves category-specific merchant identity", () => {
  assert.equal(foodStoreCategory(CatalogCategory.PHARMACY), "pharmacy");
  assert.equal(foodStoreCategory(CatalogCategory.GROCERY), "grocery");
  assert.equal(foodStoreCategory(CatalogCategory.SHOP), "shop");
  assert.equal(foodStoreCategory(CatalogCategory.BEAUTY), "beauty");
  assert.equal(foodStoreCategory(CatalogCategory.FOOD), "restaurant");
});
