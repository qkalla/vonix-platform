import type { CargoVehicleClass, ServiceType } from "@/type";

export function serviceTypeForOrder(
  orderType: string | null,
  fallback: ServiceType,
): ServiceType {
  switch (orderType) {
    case "RIDE":
      return "taxi";
    case "CARGO":
      return "cargo";
    case "EXPRESS_MOPED":
    case "FOOD_DELIVERY":
    case "GROCERY_PICKUP":
    case "PHARMA_PRESCRIPTION":
      return "moped";
    default:
      return fallback;
  }
}

export function cargoClassForVehicle(
  vehicleType: string | null,
  fallback: CargoVehicleClass,
): CargoVehicleClass {
  switch (vehicleType) {
    case "VAN":
      return "small_van";
    case "SPRINTER":
      return "heavy_mover";
    case "TRUCK":
      return "medium_truck";
    default:
      return fallback;
  }
}
