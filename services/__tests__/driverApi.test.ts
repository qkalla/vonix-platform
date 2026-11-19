import {
  acceptDriverOffer,
  DriverAuthorizationError,
  DriverApiError,
  parseDriverApplication,
  parseDriverEvent,
  fetchDriverDashboard,
  fetchDriverWallet,
  setDriverAvailability,
  updateDriverOrderStatus,
  verifyDriverStorePickup,
} from "../driverApi";
import * as Location from "expo-location";
import {
  driverLocationErrorMessage,
  getDriverPosition,
} from "../driverLocation";

jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  hasServicesEnabledAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock("@/config", () => ({
  API_BASE_URL: "http://api.vonix.test",
  WS_BASE_URL: "ws://api.vonix.test",
  getApiBaseUrl: jest.fn(() => "http://api.vonix.test"),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

const offer = {
  requestId: "request-1",
  service: "moped",
  serviceTier: "MOPED_EXPRESS",
  pickup: {
    label: "Baixa, Lisbon",
    location: { lat: 40.1792, lng: 44.4991 },
  },
  dropoff: {
    label: "Belém, Lisbon",
    location: { lat: 40.2, lng: 44.51 },
  },
  fareAmd: 1800,
  driverPayoutAmd: 1620,
  distanceMeters: 2400,
  pickupEtaSeconds: 180,
  createdAt: "2026-10-20T10:00:00.000Z",
};

describe("driver event contract", () => {
  describe("driver GPS fallback", () => {
    it("uses a recent cached fix when a fresh GPS fix is not immediately available", async () => {
      const cachedPosition = {
        coords: { latitude: 40.1792, longitude: 44.5151 },
      };
      jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
      jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(
        cachedPosition as Location.LocationObject,
      );

      await expect(getDriverPosition()).resolves.toBe(cachedPosition);
      expect(Location.getLastKnownPositionAsync).toHaveBeenCalledWith(
        expect.objectContaining({ maxAge: 30_000 }),
      );
      expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    });

    it("waits for the first iOS location update when one-shot GPS lookup fails", async () => {
      const livePosition = {
        coords: { latitude: 40.18, longitude: 44.51 },
      };
      jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValue(true);
      jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValue(null);
      jest.mocked(Location.getCurrentPositionAsync).mockRejectedValue(
        new Error("LocationUnavailable: Cannot obtain current location"),
      );
      jest.mocked(Location.watchPositionAsync).mockImplementation(
        async (_options, onLocation) => {
          onLocation(livePosition as Location.LocationObject);
          return { remove: jest.fn() } as unknown as Location.LocationSubscription;
        },
      );

      await expect(getDriverPosition()).resolves.toBe(livePosition);
      expect(Location.watchPositionAsync).toHaveBeenCalledWith(
        expect.objectContaining({ timeInterval: 2_000 }),
        expect.any(Function),
      );
    });

    it("converts native location exceptions into a useful driver message", () => {
      expect(
        driverLocationErrorMessage(
          new Error(
            "FunctionCallException: LocationUnavailable: Cannot obtain current location (kCLErrorDomain error 0)",
          ),
        ),
      ).toMatch(/Location Services/);
    });
  });

  it("parses a live offer feed snapshot", () => {
    expect(
      parseDriverEvent({ type: "driver.ready", offers: [offer] })
    ).toEqual({
      type: "driver.ready",
      offers: [offer],
    });
  });

  it("preserves tier and dual-route metadata in queued jobs", () => {
    expect(
      parseDriverEvent({
        type: "driver.ready",
        offers: [],
        queuedJob: {
          ...offer,
          status: "accepted",
          orderStatus: "ARRIVED_AT_PICKUP",
          pickupArrivedAt: "2026-10-20T10:04:00.000Z",
          routeCoordinates: [
            { lat: 40.1792, lng: 44.5151 },
            { lat: 40.2, lng: 44.51 },
          ],
          chainRoutes: {
            currentTrip: [
              { lat: 40.18, lng: 44.51 },
              { lat: 40.19, lng: 44.52 },
            ],
            approach: [
              { lat: 40.19, lng: 44.52 },
              { lat: 40.2, lng: 44.53 },
            ],
            dropoffToPickupMeters: 1800,
            approachEtaSeconds: 240,
            currentTripEtaSeconds: 360,
          },
        },
      }),
    ).toMatchObject({
      type: "driver.ready",
      queuedJob: {
        serviceTier: "MOPED_EXPRESS",
        pickupArrivedAt: "2026-10-20T10:04:00.000Z",
        chainRoutes: {
          dropoffToPickupMeters: 1800,
          approachEtaSeconds: 240,
        },
      },
    });
  });

  it("parses server driver errors and control events", () => {
    expect(
      parseDriverEvent({
        type: "driver.error",
        code: "LOCATION_UPDATE_REJECTED",
        message: "The location update could not be accepted.",
      }),
    ).toEqual({
      type: "driver.error",
      code: "LOCATION_UPDATE_REJECTED",
      message: "The location update could not be accepted.",
    });
    expect(parseDriverEvent({ type: "driver.authenticated" })).toEqual({
      type: "driver.authenticated",
    });
    expect(parseDriverEvent({ type: "ping" })).toEqual({ type: "ping" });
    expect(parseDriverEvent({ type: "pong" })).toEqual({ type: "pong" });
  });

  it("rejects malformed arrival timestamps and driver errors", () => {
    const job = {
      ...offer,
      status: "accepted",
      routeCoordinates: [
        { lat: 40.1792, lng: 44.5151 },
        { lat: 40.2, lng: 44.51 },
      ],
      pickupArrivedAt: "not-a-date",
    };
    expect(() =>
      parseDriverEvent({ type: "job.updated", job }),
    ).toThrow("Driver API returned an invalid pickup arrival time.");
    expect(() =>
      parseDriverEvent({
        type: "driver.error",
        code: "",
        message: "Error",
      }),
    ).toThrow("Vonix sent an invalid driver error event.");
  });

  it("rejects invalid fare or coordinates instead of showing fake request data", () => {
    expect(() =>
      parseDriverEvent({
        type: "offer.created",
        offer: { ...offer, fareAmd: "1800" },
      })
    ).toThrow("Driver API returned an invalid job offer.");

    expect(() =>
      parseDriverEvent({
        type: "offer.created",
        offer: {
          ...offer,
          pickup: {
            ...offer.pickup,
            location: { lat: 95, lng: 44.4991 },
          },
        },
      })
    ).toThrow("Driver API returned invalid coordinates.");
  });

  it("parses completed trip earnings updates", () => {
    expect(
      parseDriverEvent({
        type: "job.completed",
        requestId: "request-1",
        earningsTodayAmd: 7200,
        completedTripsToday: 4,
        trip: {
          requestId: "request-1",
          service: "moped",
          fareAmd: 1800,
          completedAt: "2026-10-20T10:10:00.000Z",
          pickupLabel: "Baixa, Lisbon",
          dropoffLabel: "Belém, Lisbon",
        },
      })
    ).toMatchObject({
      type: "job.completed",
      earningsTodayAmd: 7200,
      completedTripsToday: 4,
    });
  });

  describe("driver session recovery", () => {
    it("accepts an offer through the authenticated idempotent driver endpoint", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) =>
        key === "vonix.driver.accessToken" ? "driver-access-token" : null,
      );
      const requestId = "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52";
      const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          ...offer,
          requestId,
          status: "accepted",
          orderStatus: "ACCEPTED",
          routeCoordinates: [
            offer.pickup.location,
            offer.dropoff.location,
          ],
        }),
      } as Response);

      await expect(acceptDriverOffer(requestId)).resolves.toMatchObject({
        requestId,
        status: "accepted",
      });
      await expect(acceptDriverOffer(requestId)).resolves.toMatchObject({
        requestId,
        status: "accepted",
      });
      const firstIdempotencyKey = new Headers(
        fetch.mock.calls[0]?.[1]?.headers,
      ).get("x-idempotency-key");
      const secondIdempotencyKey = new Headers(
        fetch.mock.calls[1]?.[1]?.headers,
      ).get("x-idempotency-key");
      expect(fetch).toHaveBeenCalledWith(
        `http://api.vonix.test/v1/driver/requests/${requestId}/accept`,
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            "x-idempotency-key": expect.stringMatching(
              new RegExp(`^${requestId}:\\d+:[a-z0-9]+$`),
            ),
          }),
        }),
      );
      expect(secondIdempotencyKey).not.toBe(firstIdempotencyKey);
    });

    it("accepts a driver cancellation that the server requeues", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) =>
        key === "vonix.driver.accessToken" ? "driver-access-token" : null,
      );
      const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ status: "REQUESTED" }),
      } as Response);

      await expect(
        updateDriverOrderStatus(
          "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52",
          "CANCELLED",
        ),
      ).resolves.toBeUndefined();
      expect(fetch).toHaveBeenCalledWith(
        "http://api.vonix.test/v1/orders/ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52/status",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "CANCELLED" }),
        }),
      );
    });

    it("preserves the server reason when a pickup QR belongs to another order", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) =>
        key === "vonix.driver.accessToken" ? "driver-access-token" : null,
      );
      jest.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: {
            code: "PICKUP_QR_ORDER_MISMATCH",
            message: "This pickup QR code belongs to a different order.",
          },
        }),
      } as Response);

      await expect(
        verifyDriverStorePickup(
          "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
          JSON.stringify({
            orderId: "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b52",
            orderVerificationPin: "12345678",
          }),
        ),
      ).rejects.toMatchObject<Partial<DriverApiError>>({
        name: "DriverApiError",
        status: 400,
        code: "PICKUP_QR_ORDER_MISMATCH",
      });
    });

    it("clears expired development credentials when access and refresh both fail", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
        deleteItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) =>
        key === "vonix.driver.accessToken" ? "expired-access-token" : null,
      );
      jest.spyOn(globalThis, "fetch").mockImplementation(async () =>
        ({
          ok: false,
          status: 401,
          json: async () => ({ message: "Unauthorized" }),
        }) as Response,
      );

      await expect(fetchDriverDashboard()).rejects.toThrow(
        "Driver session expired. Sign in again.",
      );
      expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(
        "vonix.driver.accessToken",
      );
      expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(
        "vonix.driver.refreshToken",
      );
    });

    it("sends the fresh GPS fix with the online transition", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockResolvedValue("driver-access-token");
      const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ online: true }),
      } as Response);

      await expect(
        setDriverAvailability(true, {
          lat: 40.1792,
          lng: 44.5151,
          mocked: false,
          accuracyM: 8,
          recordedAt: "2026-11-02T18:00:00.000Z",
        }),
      ).resolves.toBe(true);

      expect(fetch).toHaveBeenCalledWith(
        "http://api.vonix.test/v1/driver/availability",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            online: true,
            location: {
              lat: 40.1792,
              lng: 44.5151,
              mocked: false,
              accuracyM: 8,
              recordedAt: "2026-11-02T18:00:00.000Z",
            },
          }),
        }),
      );
    });

    it("clears a customer session when the driver API rejects its role", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
        setItemAsync: jest.Mock;
        deleteItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) => {
        if (key === "vonix.driver.accessToken" || key === "vonix.partner.accessToken") {
          return "customer-access-token";
        }
        if (key === "vonix.driver.refreshToken" || key === "vonix.partner.refreshToken") {
          return "customer-refresh-token-123456";
        }
        return null;
      });
      const forbidden = () => ({
        ok: false,
        status: 403,
        json: async () => ({
          error: {
            code: "DRIVER_ACCESS_REQUIRED",
            message: "Driver access is required.",
          },
        }),
        clone() {
          return this;
        },
      }) as Response;
      const fetchSpy = jest
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input) => {
          const url = String(input);
          if (url.endsWith("/v1/partner/auth/refresh")) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                accessToken: "refreshed-customer-access-token",
                refreshToken: "rotated-customer-refresh-token",
              }),
            } as Response;
          }
          return forbidden();
        });

      await expect(fetchDriverDashboard()).rejects.toBeInstanceOf(
        DriverAuthorizationError,
      );
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(
        "vonix.driver.accessToken",
      );
      expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(
        "vonix.driver.refreshToken",
      );
    });

    it("refreshes a stale driver token after a dashboard polling 403", async () => {
      const secureStore = jest.requireMock("expo-secure-store") as {
        getItemAsync: jest.Mock;
      };
      secureStore.getItemAsync.mockImplementation(async (key: string) =>
        key === "vonix.driver.accessToken" || key === "vonix.partner.accessToken"
          ? "stale-driver-access-token"
          : key === "vonix.driver.refreshToken" ||
              key === "vonix.partner.refreshToken"
            ? "driver-refresh-token-123456"
            : null,
      );
      const fetchSpy = jest
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input, init) => {
          const url = String(input);
          if (url.endsWith("/v1/partner/auth/refresh")) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                accessToken: "fresh-driver-access-token",
                refreshToken: "rotated-driver-refresh-token",
              }),
            } as Response;
          }
          if (
            new Headers(init?.headers).get("Authorization") ===
            "Bearer fresh-driver-access-token"
          ) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                driver: {
                  id: "driver-1",
                  name: "Driver",
                  vehicle: "Car",
                  vehicleType: "CAR",
                  vehicleRegistration: null,
                  serviceTier: "START",
                  online: false,
                  verificationStatus: "VERIFIED",
                  livenessStatus: "PASSED",
                },
                earningsTodayAmd: 0,
                completedTripsToday: 0,
                recentTrips: [],
                activeJob: null,
                offers: [],
              }),
            } as Response;
          }
          return {
            ok: false,
            status: 403,
            json: async () => ({ code: "STALE_SESSION" }),
          } as Response;
        });

      await expect(fetchDriverDashboard()).resolves.toMatchObject({
        driver: { id: "driver-1" },
      });
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(
        new Headers(fetchSpy.mock.calls[2]?.[1]?.headers).get("Authorization"),
      ).toBe("Bearer fresh-driver-access-token");
    });
  });

  it("parses server-provided route maneuvers for active navigation", () => {
    expect(
      parseDriverEvent({
        type: "job.updated",
        job: {
          ...offer,
          status: "en_route_pickup",
          orderStatus: "DRIVER_EN_ROUTE",
          routeCoordinates: [
            { lat: 40.1792, lng: 44.5151 },
            { lat: 40.2, lng: 44.51 },
          ],
          maneuvers: [
            { instruction: "Turn left onto Abovyan Street", distanceMeters: 250 },
          ],
          trafficDelaySeconds: 120,
        },
      }),
    ).toMatchObject({
      type: "job.updated",
      job: {
        orderStatus: "DRIVER_EN_ROUTE",
        maneuvers: [
          { instruction: "Turn left onto Abovyan Street", distanceMeters: 250 },
        ],
        trafficDelaySeconds: 120,
      },
    });
  });

  it("loads the cash debt limit and blocked dispatch state from the driver wallet", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      getItemAsync: jest.Mock;
    };
    secureStore.getItemAsync.mockResolvedValue("driver-access-token");
    const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        cashDebtAmd: 10_000,
        escrowBalanceAmd: 4_200,
        cashDebtLimitAmd: 10_000,
        dispatchStatus: "BLOCKED_PENDING_CASH_SETTLEMENT",
        dispatchBlocked: true,
        settlementEnabled: false,
        dispatchBlockedUntil: null,
        updatedAt: "2026-11-06T12:00:00.000Z",
      }),
    } as Response);

    await expect(fetchDriverWallet()).resolves.toMatchObject({
      cashDebtAmd: 10_000,
      dispatchStatus: "BLOCKED_PENDING_CASH_SETTLEMENT",
      dispatchBlocked: true,
      settlementEnabled: false,
    });
    expect(fetch).toHaveBeenCalledWith(
      "http://api.vonix.test/v1/driver/wallet",
      expect.objectContaining({
        credentials: "include",
        headers: expect.objectContaining({
          Authorization: expect.any(String),
        }),
      }),
    );
  });

  it("rejects malformed navigation instructions", () => {
    expect(() =>
      parseDriverEvent({
        type: "job.updated",
        job: {
          ...offer,
          status: "en_route_pickup",
          routeCoordinates: [
            { lat: 40.1792, lng: 44.5151 },
            { lat: 40.2, lng: 44.51 },
          ],
          maneuvers: [{ instruction: "", distanceMeters: -1 }],
        },
      }),
    ).toThrow("Driver API returned invalid navigation maneuvers.");
  });

  it("rejects unsupported workflow statuses from the driver API", () => {
    expect(() =>
      parseDriverEvent({
        type: "job.updated",
        job: {
          ...offer,
          status: "in_progress",
          orderStatus: "REQUESTED",
          routeCoordinates: [
            { lat: 40.1792, lng: 44.5151 },
            { lat: 40.2, lng: 44.51 },
          ],
        },
      }),
    ).toThrow("Driver API returned an invalid order status.");
  });

  describe("driver onboarding contract", () => {
    it("accepts only a confirmed application response", () => {
      expect(
        parseDriverApplication({
          applicationId: "application-1",
          status: "received",
        }),
      ).toEqual({
        applicationId: "application-1",
        status: "received",
      });
      expect(() =>
        parseDriverApplication({
          applicationId: "",
          status: "received",
        }),
      ).toThrow("Onboarding service returned an invalid application.");
    });
  });
});
