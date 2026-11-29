import { resolveOrderProgressVisual } from "../../services/orderProgressState";

function assertEqual(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

describe("resolveOrderProgressVisual", () => {
  it("maps service, status, and vehicle to the expected icon", () => {
    // Restaurant: kitchen icons while preparing, moped/car only once on the way
    assertEqual(resolveOrderProgressVisual("restaurant", "confirmed", "moped").icon, "restaurant-outline", "restaurant confirmed");
    assertEqual(resolveOrderProgressVisual("restaurant", "preparing", "car").icon, "flame-outline", "restaurant preparing");
    assertEqual(resolveOrderProgressVisual("restaurant", "on_the_way", "moped").icon, "bicycle-outline", "restaurant moped");
    assertEqual(resolveOrderProgressVisual("restaurant", "on_the_way", "car").icon, "car-sport-outline", "restaurant car");
    assertEqual(resolveOrderProgressVisual("restaurant", "arrived", "car").icon, "checkmark-circle-outline", "restaurant arrived");

    // Markets / Pharmacy / Retail
    assertEqual(resolveOrderProgressVisual("grocery", "picking").icon, "basket-outline", "grocery picking");
    assertEqual(resolveOrderProgressVisual("pharmacy", "picking").icon, "medkit-outline", "pharmacy picking");
    assertEqual(resolveOrderProgressVisual("retail", "picking").icon, "bag-handle-outline", "retail picking");
    assertEqual(resolveOrderProgressVisual("grocery", "packed").icon, "bag-handle-outline", "grocery packed");
    assertEqual(resolveOrderProgressVisual("pharmacy", "on_the_way", "car").icon, "car-sport-outline", "pharmacy car");

    // Rides, Express Moped, Cargo
    assertEqual(resolveOrderProgressVisual("ride", "searching").icon, "locate-outline", "ride searching");
    assertEqual(resolveOrderProgressVisual("ride", "in_ride").icon, "car-sport-outline", "ride in_ride");
    assertEqual(resolveOrderProgressVisual("moped", "on_the_way").icon, "bicycle-outline", "moped on_the_way");
    assertEqual(resolveOrderProgressVisual("cargo", "loading").icon, "cube-outline", "cargo loading");
    assertEqual(resolveOrderProgressVisual("cargo", "in_transit").icon, "bus-outline", "cargo in_transit");
  });
});
