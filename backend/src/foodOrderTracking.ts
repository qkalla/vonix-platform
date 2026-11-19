import { CatalogCategory, StoreOrderStatus } from "@prisma/client";

export type ClientFoodOrderStatus =
  | "placed"
  | "confirmed"
  | "preparing"
  | "picked_up"
  | "delivering"
  | "delivered"
  | "cancelled";

export function foodStoreCategory(
  category: CatalogCategory | null | undefined,
): "restaurant" | "grocery" | "shop" | "pharmacy" | "beauty" {
  if (category === CatalogCategory.FOOD) return "restaurant";
  if (category === CatalogCategory.GROCERY) return "grocery";
  if (category === CatalogCategory.PHARMACY) return "pharmacy";
  if (category === CatalogCategory.BEAUTY) return "beauty";
  return "shop";
}

export function orderStatusForClient(order: {
  status: string;
  storeStatus: StoreOrderStatus | null;
}): ClientFoodOrderStatus {
  if (order.status === "CANCELLED") return "cancelled";
  if (order.status === "DELIVERED" || order.status === "COMPLETED") return "delivered";
  if (order.status === "IN_TRANSIT") return "delivering";
  if (order.status === "PICKED_UP" || order.status === "READY_FOR_DELIVERY") {
    return "picked_up";
  }
  if (
    order.status === "ACCEPTED" ||
    order.status === "DRIVER_EN_ROUTE" ||
    order.status === "ARRIVED_AT_PICKUP"
  ) {
    return "confirmed";
  }
  if (
    order.storeStatus === StoreOrderStatus.PREPARING ||
    order.storeStatus === StoreOrderStatus.READY_FOR_PICKUP
  ) {
    return "preparing";
  }
  if (order.storeStatus === StoreOrderStatus.ACCEPTED) return "confirmed";
  return "placed";
}

export function foodTrackingStage(order: {
  status: string;
  storeStatus: StoreOrderStatus | null;
  pickupVerifiedAt?: Date | null;
}): number {
  if (order.status === "DELIVERED" || order.status === "COMPLETED") return 5;
  if (order.status === "IN_TRANSIT") return 4;
  if (
    order.status === "ACCEPTED" ||
    order.status === "DRIVER_EN_ROUTE" ||
    order.status === "ARRIVED_AT_PICKUP"
  ) {
    return 2;
  }
  if (
    order.pickupVerifiedAt ||
    order.status === "PICKED_UP" ||
    order.status === "READY_FOR_DELIVERY"
  ) {
    return 3;
  }
  if (
    order.storeStatus === StoreOrderStatus.ACCEPTED ||
    order.storeStatus === StoreOrderStatus.PREPARING ||
    order.storeStatus === StoreOrderStatus.READY_FOR_PICKUP ||
    order.status === "PREPARING" ||
    order.status === "READY_FOR_PICKUP"
  ) {
    return 1;
  }
  return 0;
}
