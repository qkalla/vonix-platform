import {
  cargoClassForVehicle,
  serviceTypeForOrder,
} from "../orderVehicle";

describe("active order vehicle selection", () => {
  it("uses the backend order category rather than an unrelated selected service", () => {
    expect(serviceTypeForOrder("CARGO", "moped")).toBe("cargo");
    expect(serviceTypeForOrder("RIDE", "cargo")).toBe("taxi");
    expect(serviceTypeForOrder("EXPRESS_MOPED", "taxi")).toBe("moped");
  });

  it("selects cargo artwork from the assigned vehicle class", () => {
    expect(cargoClassForVehicle("SPRINTER", "small_van")).toBe("heavy_mover");
    expect(cargoClassForVehicle("TRUCK", "small_van")).toBe("medium_truck");
    expect(cargoClassForVehicle("VAN", "medium_truck")).toBe("small_van");
    expect(cargoClassForVehicle(null, "medium_truck")).toBe("medium_truck");
  });
});
