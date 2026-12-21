import {
  buildCargoDeliveryDetails,
  buildMopedDeliveryDetails,
  cargoAddOnFareAmd,
  CARGO_LOADER_SURCHARGE_AMD,
  CARGO_PACKING_SURCHARGE_AMD,
  isMopedDeliveryComplete,
  MOPED_PACKAGE_OPTIONS,
} from "@/services/deliveryPricing";

describe("cargo add-on pricing", () => {
  it("recalculates live as loaders and packing change", () => {
    expect(cargoAddOnFareAmd(0, false)).toBe(0);
    expect(cargoAddOnFareAmd(1, false)).toBe(2500);
    expect(cargoAddOnFareAmd(2, false)).toBe(4500);
    expect(cargoAddOnFareAmd(0, true)).toBe(CARGO_PACKING_SURCHARGE_AMD);
    expect(cargoAddOnFareAmd(2, true)).toBe(4500 + 1500);
    expect(CARGO_LOADER_SURCHARGE_AMD[2]).toBe(4500);
  });

  it("builds contract-shaped cargo details with the recomputed add-on fare", () => {
    const details = buildCargoDeliveryDetails({
      vehicleClass: "heavy_mover",
      movers: 2,
      packingMaterials: true,
      contactName: "Anna",
      contactPhone: "+37499123456",
      scope: "inCity",
      floor: "",
      entrance: "",
      freightElevator: false,
    });
    expect(details).toEqual({
      service: "cargo",
      vehicleClass: "heavy_mover",
      movers: 2,
      packingMaterials: true,
      addOnFareAmd: 6000,
      contactName: "Anna",
      contactPhone: "+37499123456",
      scope: "inCity",
      floor: "",
      entrance: "",
      freightElevator: false,
    });
  });
});

describe("moped package options", () => {
  it("only exposes package types accepted by the booking API", () => {
    expect(MOPED_PACKAGE_OPTIONS.map(({ id }) => id)).toEqual([
      "envelope",
      "small_box",
      "thermal_bag",
    ]);
  });

  it("builds contract-shaped moped details", () => {
    expect(
      buildMopedDeliveryDetails({
        packageType: "small_box",
        recipientName: "  Anna  ",
        recipientPhone: "+37499123456",
        note: " Door code 12 ",
      }),
    ).toEqual({
      service: "moped",
      packageType: "small_box",
      recipientName: "Anna",
      recipientPhone: "+37499123456",
      apartment: "Door code 12",
      doorToDoor: true,
    });
  });
});

describe("moped details gating", () => {
  it("blocks send orders until name and phone are present", () => {
    expect(isMopedDeliveryComplete("send", "", "+37499123456")).toBe(false);
    expect(isMopedDeliveryComplete("send", "A", "+37499123456")).toBe(false);
    expect(isMopedDeliveryComplete("send", "Anna", "")).toBe(false);
    expect(isMopedDeliveryComplete("send", "Anna", "+37499123456")).toBe(true);
  });

  it("never blocks receive orders", () => {
    expect(isMopedDeliveryComplete("receive", "", "")).toBe(true);
  });
});
