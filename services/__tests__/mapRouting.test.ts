import {
  distanceToRouteMeters,
  getNavigationProgress,
  requestOSRMRoute,
} from "../mapRouting";

describe("route deviation detection", () => {
  const route = [
    { lat: 40, lng: 44.51 },
    { lat: 40, lng: 44.52 },
  ];

  it("measures distance to the nearest point on the route", () => {
    expect(
      distanceToRouteMeters(route, { lat: 40.00035, lng: 44.515 }),
    ).toBeGreaterThan(35);
    expect(
      distanceToRouteMeters(route, { lat: 40.00035, lng: 44.515 }),
    ).toBeLessThan(42);
  });

  it("detects when a courier is more than 50 meters off route", () => {
    expect(
      distanceToRouteMeters(route, { lat: 40.00055, lng: 44.515 }),
    ).toBeGreaterThan(50);
  });

  it("treats routes without a segment as unavailable for matching", () => {
    expect(distanceToRouteMeters([{ lat: 40, lng: 44.51 }], {
      lat: 40,
      lng: 44.51,
    })).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("OSRM route requests", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("uses the public driving endpoint and returns GeoJSON geometry and metrics", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [{
          distance: 2400,
          duration: 420,
          geometry: {
            coordinates: [
              [44.5151, 40.1792],
              [44.52, 40.19],
            ],
          },
        }],
      }),
    } as Response);

    await expect(
      requestOSRMRoute(
        "taxi",
        { lng: 44.5151, lat: 40.1792 },
        { lng: 44.52, lat: 40.19 },
      ),
    ).resolves.toEqual({
      coordinates: [
        { lng: 44.5151, lat: 40.1792 },
        { lng: 44.52, lat: 40.19 },
      ],
      distanceMeters: 2400,
      durationSeconds: 420,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://router.project-osrm.org/route/v1/driving/44.5151,40.1792;44.52,40.19?overview=full&geometries=geojson&steps=false",
      { signal: undefined },
    );
  });

  it("rejects malformed route geometry instead of silently drawing a straight line", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [{
          distance: 2400,
          duration: 420,
          geometry: { coordinates: [[44.5151, 40.1792]] },
        }],
      }),
    } as Response);

    await expect(
      requestOSRMRoute(
        "taxi",
        { lng: 44.5151, lat: 40.1792 },
        { lng: 44.52, lat: 40.19 },
      ),
    ).rejects.toThrow("OSRM returned invalid route metrics.");
  });

  it("requests one OSRM route through ordered intermediate stops", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [{
          distance: 4000,
          duration: 700,
          geometry: {
            coordinates: [
              [44.5151, 40.1792],
              [44.518, 40.185],
              [44.52, 40.19],
            ],
          },
        }],
      }),
    } as Response);

    await requestOSRMRoute(
      "taxi",
      { lat: 40.1792, lng: 44.5151 },
      { lat: 40.19, lng: 44.52 },
      undefined,
      [{ lat: 40.185, lng: 44.518 }],
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://router.project-osrm.org/route/v1/driving/44.5151,40.1792;44.518,40.185;44.52,40.19?overview=full&geometries=geojson&steps=false",
      { signal: undefined },
    );
  });

  it("parses OSRM turn steps and updates remaining route progress from GPS", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        code: "Ok",
        routes: [{
          distance: 1300,
          duration: 240,
          geometry: {
            coordinates: [
              [44.5151, 40.1792],
              [44.521, 40.1792],
              [44.5305, 40.1792],
            ],
          },
          legs: [{
            steps: [
              {
                distance: 500,
                name: "Erebuni Street",
                maneuver: { type: "depart", location: [44.5151, 40.1792] },
              },
              {
                distance: 800,
                name: "Abovyan Street",
                maneuver: {
                  type: "turn",
                  modifier: "left",
                location: [44.521, 40.1792],
                },
              },
            ],
          }],
        }],
      }),
    } as Response);

    const route = await requestOSRMRoute(
      "taxi",
      { lng: 44.5151, lat: 40.1792 },
      { lng: 44.5305, lat: 40.1792 },
      undefined,
      [],
      true,
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("&steps=true"),
      { signal: undefined },
    );
    expect(route?.maneuvers).toEqual([
      {
        instruction: "Head out on Erebuni Street",
        type: "depart",
        streetName: "Erebuni Street",
        distanceAlongRouteMeters: 0,
      },
      {
        instruction: "Turn left onto Abovyan Street",
        type: "turn",
        modifier: "left",
        streetName: "Abovyan Street",
        distanceAlongRouteMeters: 500,
      },
    ]);

    if (!route) throw new Error("Expected an OSRM route.");
    const progress = getNavigationProgress(route, {
      lng: 44.5198,
      lat: 40.1792,
    });
    expect(progress.remainingDistanceMeters).toBeGreaterThan(800);
    expect(progress.remainingDistanceMeters).toBeLessThan(1_000);
    expect(progress.distanceToNextManeuverMeters).toBeGreaterThan(50);
    expect(progress.distanceToNextManeuverMeters).toBeLessThan(150);
    expect(progress.nextManeuver?.instruction).toBe("Turn left onto Abovyan Street");
  });
});
