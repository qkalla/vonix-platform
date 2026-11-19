import type { FoodOrderStatus } from "@/services/foodOrders";

const terminalStatuses = new Set<FoodOrderStatus>([
  "delivered",
  "cancelled",
  "failed",
]);
const statusProgression: readonly FoodOrderStatus[] = [
  "placed",
  "confirmed",
  "preparing",
  "picked_up",
  "delivering",
  "delivered",
];

export function shouldApplyFoodOrderUpdate(
  currentStatus: FoodOrderStatus,
  currentStage: number | undefined,
  nextStatus: FoodOrderStatus,
  nextStage: number | undefined,
): boolean {
  if (currentStatus === nextStatus || terminalStatuses.has(currentStatus)) {
    return false;
  }
  if (nextStatus === "cancelled" || nextStatus === "failed") return true;
  if (
    currentStage !== undefined &&
    nextStage !== undefined &&
    currentStage !== nextStage
  ) {
    return nextStage > currentStage;
  }
  return statusProgression.indexOf(nextStatus) >
    statusProgression.indexOf(currentStatus);
}

export function foodStatusFromTrackingEvent(
  status: string,
): FoodOrderStatus | null {
  switch (status) {
    case "REQUESTED": return "placed";
    case "ACCEPTED":
    case "DRIVER_EN_ROUTE":
    case "ARRIVED_AT_PICKUP": return "confirmed";
    case "PREPARING":
    case "READY_FOR_PICKUP": return "preparing";
    case "READY_FOR_DELIVERY":
    case "PICKED_UP": return "picked_up";
    case "IN_TRANSIT": return "delivering";
    case "DELIVERED":
    case "COMPLETED": return "delivered";
    case "CANCELLED": return "cancelled";
    default: return null;
  }
}

export function trackingStageFromEvent(status: string): number | null {
  switch (status) {
    case "REQUESTED": return 0;
    case "PREPARING":
    case "READY_FOR_PICKUP": return 1;
    case "ACCEPTED":
    case "DRIVER_EN_ROUTE":
    case "ARRIVED_AT_PICKUP": return 2;
    case "READY_FOR_DELIVERY":
    case "PICKED_UP": return 3;
    case "IN_TRANSIT": return 4;
    case "DELIVERED":
    case "COMPLETED": return 5;
    default: return null;
  }
}
