import type { DeliveryBookingDetails } from "@/services/vonixApi";
import type { CargoVehicleClass } from "@/type";

export type MopedPackageType = "envelope" | "medium_box" | "large_parcel";

export const MOPED_PACKAGE_OPTIONS: {
  id: MopedPackageType;
  icon: "mail-outline" | "cube-outline" | "archive-outline";
  titleKey: string;
  detailKey: string;
  maxKg: number;
  baseFareAmd: number;
  etaMinutes: number;
}[] = [
  {
    id: "envelope",
    icon: "mail-outline",
    titleKey: "delivery.package.envelope",
    detailKey: "delivery.packageDetail.envelope",
    maxKg: 2,
    baseFareAmd: 1500,
    etaMinutes: 20,
  },
  {
    id: "medium_box",
    icon: "cube-outline",
    titleKey: "delivery.package.medium_box",
    detailKey: "delivery.packageDetail.medium_box",
    maxKg: 10,
    baseFareAmd: 3500,
    etaMinutes: 30,
  },
  {
    id: "large_parcel",
    icon: "archive-outline",
    titleKey: "delivery.package.large_parcel",
    detailKey: "delivery.packageDetail.large_parcel",
    maxKg: 20,
    baseFareAmd: 6000,
    etaMinutes: 45,
  },
];

export function mopedPackageFareAmd(packageType: MopedPackageType): number {
  return (
    MOPED_PACKAGE_OPTIONS.find((option) => option.id === packageType)
      ?.baseFareAmd ?? 0
  );
}

export function mopedPackageEtaMinutes(packageType: MopedPackageType): number {
  return (
    MOPED_PACKAGE_OPTIONS.find((option) => option.id === packageType)
      ?.etaMinutes ?? 0
  );
}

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
}): Extract<DeliveryBookingDetails, { service: "cargo" }> {
  return {
    service: "cargo",
    vehicleClass: input.vehicleClass,
    movers: input.movers,
    packingMaterials: input.packingMaterials,
    addOnFareAmd: cargoAddOnFareAmd(input.movers, input.packingMaterials),
  };
}
