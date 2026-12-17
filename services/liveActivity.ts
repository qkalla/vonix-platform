import {
  endAllLiveActivities as endAllNativeLiveActivities,
  endLiveActivity,
  requestLiveActivityPermission,
  startLiveActivity,
  updateLiveActivity,
  type LiveActivityContent,
  type LiveActivityOrderStatus,
} from "@/modules/vonix-live-activities";
import type { FoodOrder, FoodOrderStatus } from "@/services/foodOrders";
import type { RequestStatus } from "@/type";
import {
  resolveOrderProgressVisual,
  type OrderProgressStatus,
  type OrderServiceType,
  type CourierVehicleType,
} from "@/services/orderProgressState";

const statusProgress: Record<FoodOrderStatus, number> = {
  placed: 0,
  confirmed: 0.08,
  preparing: 0.16,
  picked_up: 0.55,
  delivering: 0.82,
  delivered: 1,
  cancelled: 1,
  failed: 1,
};

const bookingProgress: Record<RequestStatus, number> = {
  matching: 0,
  driver_assigned: 0.18,
  en_route: 0.35,
  in_progress: 0.65,
  completed: 1,
  cancelled: 1,
  failed: 1,
};

export function formatLiveActivityPrice(amountAmd: number): string {
  return `${new Intl.NumberFormat("hy-AM", {
    maximumFractionDigits: 0,
  }).format(amountAmd)} ֏`;
}

export function liveActivityEtaMinutes(
  etaAt: string | null | undefined,
  nowMs = Date.now(),
): number | undefined {
  if (!etaAt) return undefined;
  const etaMs = Date.parse(etaAt);
  if (!Number.isFinite(etaMs)) return undefined;
  return Math.max(0, Math.ceil((etaMs - nowMs) / 60_000));
}

export function liveActivityVehicleModel(
  vehicleType: string | null | undefined,
  serviceTier: string | null | undefined,
): string | undefined {
  const tier = serviceTier
    ?.trim()
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  const vehicle = vehicleType
    ?.trim()
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  const label = [tier, vehicle].filter(Boolean).join(" · ");
  return label || undefined;
}

export function liveActivityOrderStatusForBackendStatus(
  status: string,
): LiveActivityOrderStatus | undefined {
  switch (status) {
    case "REQUESTED":
    case "SEARCHING_DRIVER":
    case "FINDING":
      return "SEARCHING";
    case "ACCEPTED":
    case "DRIVER_EN_ROUTE":
    case "EN_ROUTE":
    case "PREPARING":
    case "READY_FOR_PICKUP":
      return "ACCEPTED";
    case "ARRIVED_AT_PICKUP":
      return "ARRIVED";
    case "READY_FOR_DELIVERY":
    case "PICKED_UP":
    case "IN_TRANSIT":
      return "IN_TRIP";
    case "DELIVERED":
    case "COMPLETED":
      return "COMPLETED";
    default:
      return undefined;
  }
}

export function liveActivityOrderStatusForRequestStatus(
  status: RequestStatus,
): LiveActivityOrderStatus | undefined {
  switch (status) {
    case "matching":
      return "SEARCHING";
    case "driver_assigned":
    case "en_route":
      return "ACCEPTED";
    case "in_progress":
      return "IN_TRIP";
    case "completed":
      return "COMPLETED";
    default:
      return undefined;
  }
}

export function liveActivityOrderStatusForFoodStatus(
  status: FoodOrderStatus,
): LiveActivityOrderStatus | undefined {
  switch (status) {
    case "placed":
    case "confirmed":
    case "preparing":
      return "SEARCHING";
    case "picked_up":
    case "delivering":
      return "IN_TRIP";
    case "delivered":
      return "COMPLETED";
    default:
      return undefined;
  }
}

export function liveActivityStageProgress(
  status: LiveActivityOrderStatus,
): number {
  switch (status) {
    case "SEARCHING":
      return 0;
    case "ACCEPTED":
      return 0.22;
    case "ARRIVED":
      return 0.38;
    case "IN_TRIP":
      return 0.65;
    case "COMPLETED":
    case "CANCELLED":
      return 1;
    default:
      return 0;
  }
}

export async function startTrackingActivity(input: {
  orderId: string;
  serviceLabel: string;
  state: LiveActivityContent;
}): Promise<boolean> {
  if (!(await requestLiveActivityPermission())) return false;
  return startLiveActivity({
    orderId: input.orderId,
    serviceLabel: input.serviceLabel,
    ...input.state,
  });
}

export async function updateTrackingActivity(input: {
  orderId: string;
  serviceLabel: string;
  state: LiveActivityContent;
}): Promise<boolean> {
  return updateLiveActivity({
    orderId: input.orderId,
    serviceLabel: input.serviceLabel,
    ...input.state,
  });
}

export function finishTrackingActivity(
  orderId: string,
  status: string,
  finalState?: LiveActivityContent,
): Promise<void> {
  return endLiveActivity(orderId, status, finalState);
}

/** Ends every live activity — used to sweep orphans when the backend
 *  reports no active order on launch/foreground. */
export function endAllLiveActivities(): Promise<void> {
  return endAllNativeLiveActivities();
}

export function requestStatusProgress(status: RequestStatus): number {
  return bookingProgress[status];
}

export function foodOrderProgress(
  status: FoodOrderStatus,
  routeProgress?: number,
): number {
  return routeProgress ?? statusProgress[status];
}

export function foodOrderLiveActivityState(
  order: FoodOrder,
): LiveActivityContent {
  const orderStatus =
    liveActivityOrderStatusForFoodStatus(order.status) ?? "SEARCHING";
  const vehicleModel = liveActivityVehicleModel(
    order.courierProfile?.vehicleType,
    order.serviceType,
  );
  const etaMinutes = liveActivityEtaMinutes(order.etaAt);

  const mappedService: OrderServiceType =
    (order.serviceType ?? "").toLowerCase() === "taxi"
      ? "ride"
      : (order.serviceType ?? "").toLowerCase() === "moped"
        ? "moped"
        : (order.serviceType ?? "").toLowerCase() === "cargo"
          ? "cargo"
          : order.storeCategory === "pharmacy"
            ? "pharmacy"
            : order.storeCategory === "grocery"
              ? "grocery"
              : order.storeCategory === "shop" || order.storeCategory === "beauty"
                ? "retail"
                : "restaurant";

  const mappedStatus: OrderProgressStatus =
    order.status === "placed"
      ? "searching"
      : order.status === "confirmed"
        ? "confirmed"
        : order.status === "preparing"
          ? "preparing"
          : order.status === "picked_up"
            ? "packed"
            : order.status === "delivering"
              ? "on_the_way"
              : order.status === "delivered"
                ? "arrived"
                : "searching";

  const mappedVehicle: CourierVehicleType =
    order.courierProfile?.vehicleType?.toLowerCase().includes("car")
      ? "car"
      : order.courierProfile?.vehicleType?.toLowerCase().includes("van")
        ? "van"
        : order.serviceType === "moped"
          ? "moped"
          : "unknown";

  const visual = resolveOrderProgressVisual(mappedService, mappedStatus, mappedVehicle);

  const serviceKind: LiveActivityContent["serviceKind"] =
    (order.serviceType ?? "").toLowerCase() === "taxi"
      ? "ride"
      : (order.serviceType ?? "").toLowerCase() === "moped"
        ? "moped"
        : (order.serviceType ?? "").toLowerCase() === "cargo"
          ? "cargo"
          : order.storeCategory === "pharmacy"
            ? "pharmacy"
            : order.storeCategory === "grocery"
              ? "grocery"
              : order.storeCategory === "shop" || order.storeCategory === "beauty"
                ? "retail"
                : order.storeCategory
                  ? "restaurant"
                  : "food";

  return {
    orderStatus,
    ...(serviceKind ? { serviceKind } : {}),
    progressRatio:
      order.routeProgress ??
      (orderStatus === "IN_TRIP" ? 0.65 : visual.progress),
    ...(order.courierProfile?.fullName
      ? { driverName: order.courierProfile.fullName }
      : {}),
    ...(vehicleModel ? { vehicleModel } : {}),
    ...(order.courierProfile?.vehicleRegistration
      ? { licensePlate: order.courierProfile.vehicleRegistration }
      : {}),
    ...(etaMinutes !== undefined ? { etaMinutes } : {}),
    ...(order.etaAt ? { etaAt: order.etaAt } : {}),
    finalPrice: formatLiveActivityPrice(order.totalAmd),
    ...(order.updatedAt ? { stageStartedAt: order.updatedAt } : {}),
  };
}

