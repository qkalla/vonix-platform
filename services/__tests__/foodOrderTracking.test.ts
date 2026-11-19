import {
  foodStatusFromTrackingEvent,
  shouldApplyFoodOrderUpdate,
  trackingStageFromEvent,
} from "../foodOrderTracking";

describe("food order tracking event mapping", () => {
  it("moves an accepted courier to the heading-to-store stage", () => {
    expect(foodStatusFromTrackingEvent("ACCEPTED")).toBe("confirmed");
    expect(trackingStageFromEvent("ACCEPTED")).toBe(2);
  });

  it("keeps merchant ready status separate until courier assignment", () => {
    expect(foodStatusFromTrackingEvent("READY_FOR_PICKUP")).toBe("preparing");
    expect(trackingStageFromEvent("READY_FOR_PICKUP")).toBe(1);
  });

  it("applies courier acceptance even though merchant preparation sorts later by status", () => {
    expect(shouldApplyFoodOrderUpdate("preparing", 1, "confirmed", 2)).toBe(true);
  });

  it("ignores stale merchant updates after courier assignment", () => {
    expect(shouldApplyFoodOrderUpdate("confirmed", 2, "preparing", 1)).toBe(false);
  });

  it("does not regress a terminal order", () => {
    expect(shouldApplyFoodOrderUpdate("delivered", 5, "confirmed", 2)).toBe(false);
  });
});
