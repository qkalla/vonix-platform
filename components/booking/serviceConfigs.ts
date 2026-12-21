import type { ServiceType } from "@/type";

export type VehicleClass = "start" | "comfort" | "comfort_plus" | "multi_place" | "business" | "electro";

export interface ServiceConfig {
  service: ServiceType;
  title: string;
  subtitle: string;
  vehicleClasses: VehicleClass[];
  sections: ("parcel" | "cargo" | "none");
  hasMap: boolean;
  copy: {
    chooseDestination: string;
    gettingPrice: string;
    confirm: string;
    noVehicles: string;
    retry: string;
  };
}

export const RIDE_CONFIG: ServiceConfig = {
  service: "taxi",
  title: "Choose a ride",
  subtitle: "Everyday reliable rides",
  vehicleClasses: ["start", "comfort", "comfort_plus", "multi_place", "business", "electro"],
  sections: "none",
  hasMap: true,
  copy: {
    chooseDestination: "Choose destination",
    gettingPrice: "Getting price…",
    confirm: "Confirm Start",
    noVehicles: "No vehicles available right now.",
    retry: "Retry",
  },
};

export const MOPED_CONFIG: ServiceConfig = {
  service: "moped",
  title: "Choose a moped",
  subtitle: "Fast delivery for small parcels",
  vehicleClasses: [],
  sections: "parcel",
  hasMap: true,
  copy: {
    chooseDestination: "Choose destination",
    gettingPrice: "Getting price…",
    confirm: "Confirm Delivery",
    noVehicles: "No mopeds available right now.",
    retry: "Retry",
  },
};

export const CARGO_CONFIG: ServiceConfig = {
  service: "cargo",
  title: "Choose cargo",
  subtitle: "Vans and trucks for larger items",
  vehicleClasses: [],
  sections: "cargo",
  hasMap: true,
  copy: {
    chooseDestination: "Choose destination",
    gettingPrice: "Getting price…",
    confirm: "Confirm Cargo",
    noVehicles: "No cargo vehicles available right now.",
    retry: "Retry",
  },
};

export function getServiceConfig(service: ServiceType): ServiceConfig {
  switch (service) {
    case "taxi":
      return RIDE_CONFIG;
    case "moped":
      return MOPED_CONFIG;
    case "cargo":
      return CARGO_CONFIG;
  }
}
