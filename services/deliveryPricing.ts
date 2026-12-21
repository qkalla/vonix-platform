import type { DeliveryBookingDetails } from "@/services/vonixApi";
import type { CargoVehicleClass } from "@/type";

export type MopedPackageType = "envelope" | "small_box" | "thermal_bag";

export const MOPED_PACKAGE_OPTIONS: {
  id: MopedPackageType;
  icon: "mail-outline" | "cube-outline" | "bag-handle-outline";
  titleKey: string;
  detailKey: string;
}[] = [
  {
    id: "envelope",
    icon: "mail-outline",
    titleKey: "delivery.package.envelope",
    detailKey: "delivery.packageDetail.envelope",
  },
  {
    id: "small_box",
    icon: "cube-outline",
    titleKey: "delivery.package.small_box",
    detailKey: "delivery.packageDetail.small_box",
  },
  {
    id: "thermal_bag",
    icon: "bag-handle-outline",
    titleKey: "delivery.package.thermal_bag",
    detailKey: "delivery.packageDetail.thermal_bag",
  },
];

/**
 * A "send" moped order may only be submitted once the recipient name and an
 * E.164 phone number are present; "receive" orders carry no recipient fields.
 */
export function isMopedDeliveryComplete(
  mode: "send" | "receive",
  recipientName: string,
  recipientPhone: string,
): boolean {
  if (mode !== "send") return true;
  return recipientName.trim().length > 1 && recipientPhone.trim().length > 0;
}

export function buildMopedDeliveryDetails(input: {
  packageType: MopedPackageType;
  recipientName: string;
  recipientPhone: string;
  note: string;
}): Extract<DeliveryBookingDetails, { service: "moped" }> {
  return {
    service: "moped",
    packageType: input.packageType,
    recipientName: input.recipientName.trim(),
    recipientPhone: input.recipientPhone.trim(),
    apartment: input.note.trim(),
    doorToDoor: true,
    prohibitedGoodsConfirmed: true,
  };
}

export const CARGO_LOADER_SURCHARGE_AMD: Record<0 | 1 | 2, number> = {
  0: 0,
  1: 2500,
  2: 4500,
};

export const CARGO_PACKING_SURCHARGE_AMD = 1500;

export const CARGO_SIZE_ORDER: CargoVehicleClass[] = [
  "small_van",
  "medium_truck",
  "heavy_mover",
];

export type CargoSpecLocale = "en" | "hy" | "ru" | "fr";

/** Real representative vehicles, payload and floor dimensions per cargo class. */
export const CARGO_VEHICLE_SPECS: Record<
  CargoVehicleClass,
  Record<CargoSpecLocale, { models: string; payload: string; dimensions: string }>
> = {
  small_van: {
    en: {
      models: "Ford Transit Connect · Renault Kangoo",
      payload: "Payload up to 700 kg",
      dimensions: "Cargo floor ≈ 1.8 × 1.2 m · ~4 m³",
    },
    hy: {
      models: "Ford Transit Connect · Renault Kangoo",
      payload: "Մինչև 700 կգ բեռ",
      dimensions: "Չափս ≈ 1.8 × 1.2 մ · ~4 մ³",
    },
    ru: {
      models: "Ford Transit Connect · Renault Kangoo",
      payload: "Грузоподъёмность до 700 кг",
      dimensions: "Грузовой отсек ≈ 1.8 × 1.2 м · ~4 м³",
    },
    fr: {
      models: "Ford Transit Connect · Renault Kangoo",
      payload: "Charge utile jusqu’à 700 kg",
      dimensions: "Plancher cargo ≈ 1,8 × 1,2 m · ~4 m³",
    },
  },
  medium_truck: {
    en: {
      models: "Mercedes-Benz Sprinter · GAZelle Next",
      payload: "Payload up to 1.5 t",
      dimensions: "Cargo floor ≈ 2.9 × 1.6 m · ~10 m³",
    },
    hy: {
      models: "Mercedes-Benz Sprinter · GAZelle Next",
      payload: "Մինչև 1.5 տ բեռ",
      dimensions: "Չափս ≈ 2.9 × 1.6 մ · ~10 մ³",
    },
    ru: {
      models: "Mercedes-Benz Sprinter · GAZelle Next",
      payload: "Грузоподъёмность до 1,5 т",
      dimensions: "Грузовой отсек ≈ 2.9 × 1.6 м · ~10 м³",
    },
    fr: {
      models: "Mercedes-Benz Sprinter · GAZelle Next",
      payload: "Charge utile jusqu’à 1,5 t",
      dimensions: "Plancher cargo ≈ 2,9 × 1,6 m · ~10 m³",
    },
  },
  heavy_mover: {
    en: {
      models: "Hyundai HD78 · Isuzu NPR",
      payload: "Payload up to 3.5 t",
      dimensions: "Cargo floor ≈ 3.4 × 1.8 m · ~18 m³",
    },
    hy: {
      models: "Hyundai HD78 · Isuzu NPR",
      payload: "Մինչև 3.5 տ բեռ",
      dimensions: "Չափս ≈ 3.4 × 1.8 մ · ~18 մ³",
    },
    ru: {
      models: "Hyundai HD78 · Isuzu NPR",
      payload: "Грузоподъёмность до 3,5 т",
      dimensions: "Грузовой отсек ≈ 3.4 × 1.8 м · ~18 м³",
    },
    fr: {
      models: "Hyundai HD78 · Isuzu NPR",
      payload: "Charge utile jusqu’à 3,5 t",
      dimensions: "Plancher cargo ≈ 3,4 × 1,8 m · ~18 m³",
    },
  },
};

export function cargoAddOnFareAmd(
  movers: 0 | 1 | 2,
  packingMaterials: boolean,
): number {
  return (
    CARGO_LOADER_SURCHARGE_AMD[movers] +
    (packingMaterials ? CARGO_PACKING_SURCHARGE_AMD : 0)
  );
}

export function buildCargoDeliveryDetails(input: {
  vehicleClass: CargoVehicleClass;
  movers: 0 | 1 | 2;
  packingMaterials: boolean;
  contactName: string;
  contactPhone: string;
  scope: "inCity" | "intercity" | "pickupPoints";
  floor: string;
  entrance: string;
  freightElevator: boolean;
}): Extract<DeliveryBookingDetails, { service: "cargo" }> {
  return {
    service: "cargo",
    vehicleClass: input.vehicleClass,
    movers: input.movers,
    packingMaterials: input.packingMaterials,
    addOnFareAmd: cargoAddOnFareAmd(input.movers, input.packingMaterials),
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    scope: input.scope,
    floor: input.floor,
    entrance: input.entrance,
    freightElevator: input.freightElevator,
  };
}
