export type OrderServiceType =
  | "restaurant"
  | "grocery"
  | "pharmacy"
  | "retail"
  | "ride"
  | "moped"
  | "cargo";

export type OrderProgressStatus =
  | "searching"
  | "confirmed"
  | "preparing"
  | "picking"
  | "packed"
  | "loading"
  | "on_the_way"
  | "in_ride"
  | "in_transit"
  | "arrived";

export type CourierVehicleType = "moped" | "car" | "van" | "foot" | "unknown";

export type ProgressIconName =
  | "restaurant-outline"
  | "flame-outline"
  | "basket-outline"
  | "medkit-outline"
  | "bag-handle-outline"
  | "cube-outline"
  | "bicycle-outline"
  | "car-sport-outline"
  | "bus-outline"
  | "locate-outline"
  | "checkmark-circle-outline";

export interface OrderProgressVisual {
  icon: ProgressIconName;
  progress: number;
  movingMarker: boolean;
  label: string;
}

/**
 * Strict (serviceType x orderStatus x vehicleType) state machine for
 * in-app order banners, tracking screens, and Live Activity / ongoing notifications.
 */
export function resolveOrderProgressVisual(
  serviceType: OrderServiceType,
  status: OrderProgressStatus,
  vehicleType: CourierVehicleType = "unknown",
): OrderProgressVisual {
  const deliveryVehicleIcon: ProgressIconName =
    vehicleType === "car" ? "car-sport-outline" : "bicycle-outline";

  if (serviceType === "ride") {
    switch (status) {
      case "searching":
        return { icon: "locate-outline", progress: 0.2, movingMarker: false, label: "Searching for driver" };
      case "arrived":
        return { icon: "checkmark-circle-outline", progress: 1, movingMarker: false, label: "Arrived" };
      default:
        return { icon: "car-sport-outline", progress: status === "in_ride" ? 0.72 : 0.45, movingMarker: true, label: status === "in_ride" ? "In ride" : "Driver arriving" };
    }
  }

  if (serviceType === "moped") {
    if (status === "arrived") {
      return { icon: "checkmark-circle-outline", progress: 1, movingMarker: false, label: "Delivered" };
    }
    if (status === "searching" || status === "confirmed") {
      return { icon: "locate-outline", progress: 0.25, movingMarker: false, label: "Assigning moped" };
    }
    return { icon: "bicycle-outline", progress: 0.7, movingMarker: true, label: "Moped on the way" };
  }

  if (serviceType === "cargo") {
    switch (status) {
      case "loading":
      case "confirmed":
        return { icon: "cube-outline", progress: 0.3, movingMarker: false, label: "Loading cargo" };
      case "arrived":
        return { icon: "checkmark-circle-outline", progress: 1, movingMarker: false, label: "Cargo arrived" };
      default:
        return { icon: "bus-outline", progress: 0.72, movingMarker: true, label: "Cargo in transit" };
    }
  }

  if (serviceType === "restaurant") {
    switch (status) {
      case "confirmed":
        return { icon: "restaurant-outline", progress: 0.25, movingMarker: false, label: "Confirmed" };
      case "preparing":
        return { icon: "flame-outline", progress: 0.5, movingMarker: false, label: "Preparing" };
      case "on_the_way":
        return { icon: deliveryVehicleIcon, progress: 0.78, movingMarker: true, label: "On the way" };
      case "arrived":
        return { icon: "checkmark-circle-outline", progress: 1, movingMarker: false, label: "Arrived" };
      default:
        return { icon: "restaurant-outline", progress: 0.25, movingMarker: false, label: "Confirmed" };
    }
  }

  // Markets (grocery), Pharmacy, and Retail Shops
  const storeIcon: ProgressIconName =
    serviceType === "pharmacy"
      ? "medkit-outline"
      : serviceType === "retail"
        ? "bag-handle-outline"
        : "basket-outline";

  switch (status) {
    case "picking":
    case "confirmed":
      return { icon: storeIcon, progress: 0.3, movingMarker: false, label: "Picking items" };
    case "packed":
      return { icon: "bag-handle-outline", progress: 0.55, movingMarker: false, label: "Packed" };
    case "on_the_way":
      return { icon: deliveryVehicleIcon, progress: 0.8, movingMarker: true, label: "On the way" };
    case "arrived":
      return { icon: "checkmark-circle-outline", progress: 1, movingMarker: false, label: "Arrived" };
    default:
      return { icon: storeIcon, progress: 0.3, movingMarker: false, label: "Picking items" };
  }
}
