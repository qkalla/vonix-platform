import {
  createBooking,
  parseBookingEvent,
  requestRouteQuote,
  submitRideReview,
} from "../vonixApi";
import {
  ApiError,
  api,
  clearApiAccessToken,
  getApiAccessToken,
  setApiAccessToken,
} from "../api";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  WS_BASE_URL: "",
}));

jest.mock("@/services/api", () => ({
  ApiError: class extends Error {
    status: number;
    code?: string;

    constructor(
      message: string,
      responseStatus: number,
      code?: string,
    ) {
      super(message);
      this.status = responseStatus;
      this.code = code;
    }
  },
  api: { post: jest.fn() },
  clearApiAccessToken: jest.fn(),
  getApiAccessToken: jest.fn(),
  setApiAccessToken: jest.fn(),
  registerGuestSessionRecovery: jest.fn(),
}));

describe("delivery booking metadata", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getApiAccessToken).mockResolvedValue("existing-access-token");
    jest.mocked(api.post).mockResolvedValue({
      requestId: "req-test",
      status: "matching",
    });
  });

  it("sends the selected moped package and recipient details to dispatch", async () => {
    await createBooking({
      service: "moped",
      origin: {
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Sender",
      },
      destination: {
        location: { lat: 40.2, lng: 44.51 },
        description: "Recipient",
      },
      quoteId: "quote-1",
      paymentMethod: "cash",
      deliveryDetails: {
        service: "moped",
        packageType: "thermal_bag",
        recipientName: "Ani",
        recipientPhone: "+374 (99) 123-456",
        apartment: "12 / 3",
        doorToDoor: true,
      },
    });

    expect(api.post).toHaveBeenCalledWith("/requests", expect.objectContaining({
      service: "moped",
      pickupLabel: "Sender",
      dropoffLabel: "Recipient",
      deliveryDetails: {
        service: "moped",
        packageType: "thermal_bag",
        recipientName: "Ani",
        recipientPhone: "+37499123456",
        apartment: "12 / 3",
        doorToDoor: true,
      },
    }), { headers: { "X-Idempotency-Key": "quote-1" } });
  });

  it("sends cargo capacity, labor, packing, and disclosed add-on fare", async () => {
    await createBooking({
      service: "cargo",
      origin: {
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Pickup",
      },
      destination: {
        location: { lat: 40.2, lng: 44.51 },
        description: "Drop-off",
      },
      quoteId: "quote-2",
      paymentMethod: "cash",
      deliveryDetails: {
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
      },
    });

    expect(api.post).toHaveBeenCalledWith("/requests", expect.objectContaining({
      service: "cargo",
      deliveryDetails: {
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
      },
    }), { headers: { "X-Idempotency-Key": "quote-2" } });
  });

  it("sends the selected scheduled pickup time to booking dispatch", async () => {
    const scheduledPickupAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    await createBooking({
      service: "taxi",
      origin: {
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Pickup",
      },
      destination: {
        location: { lat: 40.2, lng: 44.51 },
        description: "Drop-off",
      },
      quoteId: "quote-scheduled-1",
      paymentMethod: "cash",
      scheduledPickupAt,
    });
    expect(api.post).toHaveBeenCalledWith("/requests", expect.objectContaining({
      scheduledPickupAt,
    }), { headers: { "X-Idempotency-Key": "quote-scheduled-1" } });
  });

  it("sends ordered intermediate stops and ride options with a taxi request", async () => {
      await createBooking({
        service: "taxi",
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Pickup",
        },
        stops: [{
          location: { lat: 40.185, lng: 44.518 },
          description: "Opera Square",
        }],
        destination: {
          location: { lat: 40.19, lng: 44.52 },
          description: "Cascade",
        },
        quoteId: "quote-stops",
        paymentMethod: "cash",
        rideOptions: {
          childSeat: true,
          petTransport: false,
          driverInstructions: "Use the side entrance",
          bookForSomeoneElse: false,
          passengerName: "",
          passengerPhone: "",
          accessibilityOptions: [],
        },
      });

      expect(api.post).toHaveBeenCalledWith(
        "/requests",
        expect.objectContaining({
          stops: [{
            location: { lat: 40.185, lng: 44.518 },
            label: "Opera Square",
          }],
          rideOptions: expect.objectContaining({
            childSeat: true,
            driverInstructions: "Use the side entrance",
          }),
        }),
        { headers: { "X-Idempotency-Key": "quote-stops" } },
      );
  });

  it("sends intermediate stops with moped and cargo booking requests", async () => {
    for (const service of ["moped", "cargo"] as const) {
      await createBooking({
        service,
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Pickup",
        },
        stops: [{
          location: { lat: 40.185, lng: 44.518 },
          description: "Opera Square",
        }],
        destination: {
          location: { lat: 40.19, lng: 44.52 },
          description: "Drop-off",
        },
        quoteId: `quote-stops-${service}`,
        paymentMethod: "cash",
        deliveryDetails: service === "moped"
          ? {
              service: "moped",
              packageType: "small_box",
              recipientName: "Ani",
              recipientPhone: "+37499123456",
              apartment: "",
              doorToDoor: true,
            }
          : {
              service: "cargo",
              vehicleClass: "small_van",
              movers: 0,
              packingMaterials: false,
              addOnFareAmd: 0,
              contactName: "Anna",
              contactPhone: "+37499123456",
              scope: "inCity",
              floor: "",
              entrance: "",
              freightElevator: false,
            },
      });
    }

    expect(api.post).toHaveBeenNthCalledWith(
      1,
      "/requests",
      expect.objectContaining({
        service: "moped",
        stops: [{
          location: { lat: 40.185, lng: 44.518 },
          label: "Opera Square",
        }],
      }),
      { headers: { "X-Idempotency-Key": "quote-stops-moped" } },
    );
    expect(api.post).toHaveBeenNthCalledWith(
      2,
      "/requests",
      expect.objectContaining({
        service: "cargo",
        stops: [{
          location: { lat: 40.185, lng: 44.518 },
          label: "Opera Square",
        }],
      }),
      { headers: { "X-Idempotency-Key": "quote-stops-cargo" } },
    );
  });

  it("submits a driver rating, comment tags, and tip", async () => {
      await submitRideReview({
        requestId: "ride-completed",
        rating: 5,
        tipAmd: 200,
        tags: ["Friendly", "On time"],
        comment: "Great trip",
      });

      expect(api.post).toHaveBeenCalledWith(
        "/orders/ride-completed/reviews",
        {
          subject: "driver",
          rating: 5,
          tipAmd: 200,
          comment: "Great trip · Friendly · On time",
        },
      );
  });

  it("sends the ordered intermediate stops with the OSRM fare quote", async () => {
      jest.mocked(api.post).mockResolvedValueOnce({
          id: "quote-with-stops",
          distanceMeters: 3500,
          durationSeconds: 600,
          fareAmd: 900,
          routeCoordinates: [
            [44.5151, 40.1792],
            [44.518, 40.185],
            [44.52, 40.19],
          ],
      });

      await requestRouteQuote(
        "taxi",
        {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Pickup",
        },
        {
          location: { lat: 40.19, lng: 44.52 },
          description: "Cascade",
        },
        new AbortController().signal,
        undefined,
        "start",
        [{
          location: { lat: 40.185, lng: 44.518 },
          description: "Opera Square",
        }],
      );

      expect(api.post).toHaveBeenCalledWith(
        "/routes/quote",
        {
            service: "taxi",
            origin: { lat: 40.1792, lng: 44.5151 },
            stops: [{ lat: 40.185, lng: 44.518 }],
            destination: { lat: 40.19, lng: 44.52 },
            rideClass: "start",
        },
        { signal: expect.any(AbortSignal) },
      );
  });

  it("creates and persists a guest session before submitting the request", async () => {
    jest.mocked(getApiAccessToken).mockResolvedValueOnce(null);
    jest.mocked(api.post).mockImplementation(async (path) => {
      if (path === "/auth/guest") return { accessToken: "guest-access-token-123456" };
      return { requestId: "req-guest-1", status: "matching" };
    });

    await createBooking({
      service: "taxi",
      origin: {
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Pickup",
      },
      destination: {
        location: { lat: 40.2, lng: 44.51 },
        description: "Drop-off",
      },
      quoteId: "quote-guest",
      paymentMethod: "cash",
    });

    expect(api.post).toHaveBeenNthCalledWith(
      1,
      "/auth/guest",
      {},
      { authenticated: false, retryOnUnauthorized: false },
    );
    expect(setApiAccessToken).toHaveBeenCalledWith("guest-access-token-123456");
    expect(api.post).toHaveBeenNthCalledWith(
      2,
      "/requests",
      expect.objectContaining({ quoteId: "quote-guest" }),
      { headers: { "X-Idempotency-Key": "quote-guest" } },
    );
  });

  it("replaces an expired signed-in session with a guest session for test bookings", async () => {
    jest.mocked(getApiAccessToken)
      .mockResolvedValueOnce("expired-access-token")
      .mockResolvedValueOnce(null);
    jest.mocked(api.post)
      .mockRejectedValueOnce(new ApiError("Session expired. Sign in again.", 401, "UNAUTHORIZED"))
      .mockImplementationOnce(async (path) => {
        if (path === "/auth/guest") {
          return { accessToken: "guest-access-token-123456" };
        }
        throw new Error(`Unexpected API request: ${path}`);
      })
      .mockResolvedValueOnce({
        requestId: "req-guest-retry",
        status: "matching",
      });

    await expect(
      createBooking({
        service: "taxi",
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: "Pickup",
        },
        destination: {
          location: { lat: 40.2, lng: 44.51 },
          description: "Drop-off",
        },
        quoteId: "quote-guest-retry",
        paymentMethod: "cash",
      }),
    ).resolves.toEqual({
      requestId: "req-guest-retry",
      status: "matching",
    });

    expect(clearApiAccessToken).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenNthCalledWith(
      3,
      "/requests",
      expect.objectContaining({ quoteId: "quote-guest-retry" }),
      { headers: { "X-Idempotency-Key": "quote-guest-retry" } },
    );
  });

  it("accepts the forward-route status and rejects the retired arrival state", () => {
    expect(
      parseBookingEvent({ type: "request.status", status: "en_route" })
    ).toEqual({ type: "status", status: "en_route" });
    expect(() =>
      parseBookingEvent({ type: "request.status", status: "driver_arriving" })
    ).toThrow("Vonix sent an unknown booking status.");
  });

  it("normalizes and bounds passenger pickup labels to backend validation limits", async () => {
    await createBooking({
      service: "taxi",
      origin: {
        location: { lat: 40.1792, lng: 44.5151 },
        description: `  ${"Republic Square <Yerevan>\n".repeat(12)}  `,
      },
      destination: {
        location: { lat: 40.2, lng: 44.51 },
        description: "  Cascade\tYerevan  ",
      },
      quoteId: "00000000-0000-4000-8000-000000000001",
      paymentMethod: "cash",
    });

    const [, body] = jest.mocked(api.post).mock.calls[0]!;
    expect(body).toEqual(expect.objectContaining({
      pickupLabel: expect.any(String),
      dropoffLabel: "Cascade Yerevan",
    }));
    expect((body as { pickupLabel: string }).pickupLabel.length).toBeLessThanOrEqual(200);
    expect((body as { pickupLabel: string }).pickupLabel).not.toMatch(/[<>\n]/);
  });

  it("rejects a blank normalized passenger label before making a request", async () => {
    await expect(
      createBooking({
        service: "taxi",
        origin: {
          location: { lat: 40.1792, lng: 44.5151 },
          description: " \n\t ",
        },
        destination: {
          location: { lat: 40.2, lng: 44.51 },
          description: "Cascade",
        },
        quoteId: "00000000-0000-4000-8000-000000000002",
        paymentMethod: "cash",
      }),
    ).rejects.toThrow("Choose a valid pickup address before booking.");
    expect(api.post).not.toHaveBeenCalled();
  });
});
