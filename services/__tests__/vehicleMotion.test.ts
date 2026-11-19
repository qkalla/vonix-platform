import {
  bearingBetween,
  destinationPoint,
  getApproachZoomLevel,
  headingRelativeToMap,
  normalizeHeading,
  shortestHeadingDelta,
} from "../vehicleMotion";

describe("vehicle motion interpolation helpers", () => {
  it("takes the shortest heading path across north", () => {
    expect(shortestHeadingDelta(350, 10)).toBe(20);
    expect(shortestHeadingDelta(10, 350)).toBe(-20);
    expect(normalizeHeading(-10)).toBe(350);
  });

  it("keeps a map-following vehicle oriented relative to the map bearing", () => {
    expect(headingRelativeToMap(125, 125)).toBe(0);
    expect(headingRelativeToMap(5, 355)).toBe(10);
  });

  it("computes a bearing and a predicted point along that bearing", () => {
    const origin = { lat: 0, lng: 0 };
    expect(bearingBetween(origin, { lat: 1, lng: 0 })).toBeCloseTo(0);
    const next = destinationPoint(origin, 1000, 90);
    expect(next.lat).toBeCloseTo(0, 3);
    expect(next.lng).toBeGreaterThan(0);
  });

  it("rejects invalid dead-reckoning distances", () => {
    expect(() => destinationPoint({ lat: 0, lng: 0 }, -1, 0)).toThrow(
      "Vehicle dead-reckoning distance must be non-negative.",
    );
  });

  it("selects the requested pickup proximity zoom levels", () => {
    expect(getApproachZoomLevel(1_001)).toBe(14.5);
    expect(getApproachZoomLevel(1_000)).toBe(15.5);
    expect(getApproachZoomLevel(500)).toBe(16.5);
    expect(getApproachZoomLevel(200)).toBe(16.5);
    expect(getApproachZoomLevel(100)).toBe(17);
    expect(getApproachZoomLevel(99)).toBe(18);
  });

  it("rejects invalid pickup distances", () => {
    expect(() => getApproachZoomLevel(Number.NaN)).toThrow(
      "Pickup distance must be a finite non-negative number.",
    );
  });
});
