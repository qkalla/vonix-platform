import {
  foodOrderProgress,
  formatLiveActivityPrice,
  liveActivityEtaMinutes,
  liveActivityOrderStatusForBackendStatus,
  requestStatusProgress,
} from "@/services/liveActivity";
import type { FoodOrderStatus } from "@/services/foodOrders";

describe("food order live activity progress", () => {
  it("moves forward through the server order lifecycle", () => {
    const statuses: FoodOrderStatus[] = [
      "placed",
      "confirmed",
      "preparing",
      "picked_up",
      "delivering",
      "delivered",
    ];

    const progress = statuses.map((status) => foodOrderProgress(status));

    expect(progress).toEqual([0, 0.08, 0.16, 0.55, 0.82, 1]);
    expect(progress.every((value, index) => index === 0 || value > progress[index - 1])).toBe(true);
  });

  it("closes cancelled and failed orders as terminal", () => {
    expect(foodOrderProgress("cancelled")).toBe(1);
    expect(foodOrderProgress("failed")).toBe(1);
  });

  it("uses route completion rather than a fixed phase during a live trip", () => {
    expect(foodOrderProgress("delivering", 0.47)).toBe(0.47);
    expect(requestStatusProgress("matching")).toBe(0);
    expect(requestStatusProgress("in_progress")).toBe(0.65);
  });
});

describe("live activity state mapping", () => {
  it("maps backend order statuses to activity states", () => {
    expect(liveActivityOrderStatusForBackendStatus("REQUESTED")).toBe("SEARCHING");
    expect(liveActivityOrderStatusForBackendStatus("DRIVER_EN_ROUTE")).toBe("ACCEPTED");
    expect(liveActivityOrderStatusForBackendStatus("ARRIVED_AT_PICKUP")).toBe("ARRIVED");
    expect(liveActivityOrderStatusForBackendStatus("IN_TRANSIT")).toBe("IN_TRIP");
    expect(liveActivityOrderStatusForBackendStatus("DELIVERED")).toBe("COMPLETED");
    expect(liveActivityOrderStatusForBackendStatus("CANCELLED")).toBeUndefined();
  });

  it("formats the final price in Armenian dram", () => {
    expect(formatLiveActivityPrice(1200)).toContain("֏");
    expect(formatLiveActivityPrice(1200)).toContain("1");
  });

  it("converts an ETA timestamp to whole minutes", () => {
    const now = Date.parse("2025-01-01T12:00:00.000Z");
    expect(liveActivityEtaMinutes("2025-01-01T12:07:30.000Z", now)).toBe(8);
    expect(liveActivityEtaMinutes("2025-01-01T11:59:00.000Z", now)).toBe(0);
    expect(liveActivityEtaMinutes("not-a-date", now)).toBeUndefined();
  });
});
