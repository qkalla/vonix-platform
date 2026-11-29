import { requestRouteQuote } from "../vonixApi";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  WS_BASE_URL: "",
}));

jest.mock("@/services/api", () => {
  const actual = jest.requireActual("@/services/api");
  return {
    ...actual,
    // The quote flow opens a guest session first when no token is stored.
    getApiAccessToken: jest.fn(async () => "test-access-token"),
  };
});

describe("global route quote contract", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("requests a worldwide route and authoritative AMD fare from Vonix", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "quote-global-1",
        distanceMeters: 12000,
        durationSeconds: 1020,
        trafficDelaySeconds: 120,
        fareAmd: 3400,
        routeCoordinates: [
          [-120.2, 38.5],
          [-120.95, 40.7],
          [-126.453, 43.252],
        ],
      }),
    } as Response);
    const controller = new AbortController();
    const quote = await requestRouteQuote(
      "taxi",
      {
        location: { lat: 38.5, lng: -120.2 },
        description: "Pickup",
      },
      {
        location: { lat: 43.252, lng: -126.453 },
        description: "Destination",
      },
      controller.signal,
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.vonix.test/v1/routes/quote",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          service: "taxi",
          origin: { lat: 38.5, lng: -120.2 },
          destination: { lat: 43.252, lng: -126.453 },
          rideClass: "start",
        }),
        signal: expect.anything(),
      }),
    );
    expect(quote).toMatchObject({
      distanceMeters: 12000,
      durationSeconds: 1020,
      trafficDelaySeconds: 120,
      fareAmd: 3400,
      route: [
        { lat: 38.5, lng: -120.2 },
        { lat: 40.7, lng: -120.95 },
        { lat: 43.252, lng: -126.453 },
      ],
    });
  });

  it("requests the selected Comfort fare class", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "quote-comfort",
        distanceMeters: 1000,
        durationSeconds: 120,
        etaMinutes: 2,
        estimatedFare: true,
        fareAmd: 750,
        platformCommissionAmd: 53,
        driverEarningsAmd: 697,
        routeCoordinates: [
          [44.5151, 40.1792],
          [44.52, 40.19],
        ],
      }),
    } as Response);
    const quote = await requestRouteQuote(
      "taxi",
      { location: { lat: 40.1792, lng: 44.5151 }, description: "Pickup" },
      { location: { lat: 40.19, lng: 44.52 }, description: "Drop-off" },
      new AbortController().signal,
      undefined,
      "comfort",
    );

    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({
      service: "taxi",
      rideClass: "comfort",
    });
    expect(quote).toMatchObject({
      etaMinutes: 2,
      estimatedFare: true,
      fareAmd: 750,
      platformCommissionAmd: 53,
      driverEarningsAmd: 697,
    });
  });

  it.each(["moped", "cargo"] as const)(
    "includes ordered waypoints in the %s fare request",
    async (service) => {
      const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        json: async () => ({
          id: `quote-${service}-stops`,
          distanceMeters: 3500,
          durationSeconds: 600,
          fareAmd: 900,
          routeCoordinates: [
            [44.5151, 40.1792],
            [44.518, 40.185],
            [44.52, 40.19],
          ],
        }),
      } as Response);

      await requestRouteQuote(
        service,
        { location: { lat: 40.1792, lng: 44.5151 }, description: "Pickup" },
        { location: { lat: 40.19, lng: 44.52 }, description: "Drop-off" },
        new AbortController().signal,
        undefined,
        "start",
        [{
          location: { lat: 40.185, lng: 44.518 },
          description: "Opera Square",
        }],
      );

      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
        service,
        origin: { lat: 40.1792, lng: 44.5151 },
        stops: [{ lat: 40.185, lng: 44.518 }],
        destination: { lat: 40.19, lng: 44.52 },
      });
    },
  );

  it("includes a future scheduled pickup in the fare request", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "quote-scheduled-1",
        distanceMeters: 5000,
        durationSeconds: 600,
        fareAmd: 2200,
        routeCoordinates: [
          [44.5151, 40.1792],
          [44.52, 40.19],
        ],
      }),
    } as Response);
    const scheduledPickupAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    await requestRouteQuote(
      "taxi",
      {
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Republic Square",
      },
      {
        location: { lat: 40.19, lng: 44.52 },
        description: "Northern Avenue",
      },
      new AbortController().signal,
      scheduledPickupAt,
    );

    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      service: "taxi",
      origin: { lat: 40.1792, lng: 44.5151 },
      destination: { lat: 40.19, lng: 44.52 },
      rideClass: "start",
      scheduledPickupAt,
    });
  });

  it("rejects a past scheduled pickup before requesting a quote", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "unused",
        distanceMeters: 1,
        durationSeconds: 1,
        fareAmd: 1,
        routeCoordinates: [
          [44.5151, 40.1792],
          [44.52, 40.19],
        ],
      }),
    } as Response);
    await expect(
      requestRouteQuote(
        "taxi",
        { location: { lat: 40.1792, lng: 44.5151 }, description: "Pickup" },
        { location: { lat: 40.19, lng: 44.52 }, description: "Drop-off" },
        new AbortController().signal,
        new Date(Date.now() - 60_000).toISOString(),
      ),
    ).rejects.toThrow("Scheduled pickup time must be a valid future date.");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("includes parcel capacity details in moped fare quotes", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "quote-moped-capacity",
        dispatchCapacity: "cargo",
        distanceMeters: 1000,
        durationSeconds: 120,
        fareAmd: 350,
        routeCoordinates: [
          [44.5151, 40.1792],
          [44.52, 40.19],
        ],
      }),
    } as Response);

    const quote = await requestRouteQuote(
      "moped",
      { location: { lat: 40.1792, lng: 44.5151 }, description: "Pickup" },
      { location: { lat: 40.19, lng: 44.52 }, description: "Drop-off" },
      new AbortController().signal,
      undefined,
      "start",
      [],
      { packageType: "medium_box", packageWeightKg: 4 },
    );

    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toMatchObject({
      service: "moped",
      deliveryCapacity: {
        packageType: "medium_box",
        packageWeightKg: 4,
      },
    });
    expect(quote.dispatchCapacity).toBe("cargo");
  });
});
