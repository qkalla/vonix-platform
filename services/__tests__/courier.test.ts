import { acceptMopedDelivery, CourierApiError } from "../courier";
import { partnerAuthenticatedFetch } from "../partnerOnboarding";

jest.mock("expo-file-system", () => ({
  File: jest.fn(),
}));

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/partnerOnboarding", () => ({
  getPartnerAccessToken: jest.fn(async () => "courier-access-token"),
  partnerAuthenticatedFetch: jest.fn(),
}));

describe("moped courier API errors", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("accepts a delivery already marked en route to pickup", async () => {
    jest.mocked(partnerAuthenticatedFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        deliveryId: "delivery-123456",
        orderNumber: "A1B2C3D4E5F6",
        status: "en_route_pickup",
        fareAmd: 1200,
        driverPayoutAmd: 1080,
        distanceMeters: 2400,
        restaurant: "Vonix Kitchen",
        packageCategory: "restaurant",
        packageWeightKg: 1.2,
        pickup: {
          label: "Northern Avenue",
          location: { lat: 40.181, lng: 44.515 },
        },
        dropoff: {
          label: "Republic Square",
          location: { lat: 40.177, lng: 44.512 },
        },
      }),
    } as Response);

    await expect(acceptMopedDelivery("delivery-123456")).resolves.toMatchObject({
      deliveryId: "delivery-123456",
      orderNumber: "A1B2C3D4E5F6",
      status: "en_route_pickup",
    });
  });

  it("uses a fresh idempotency key for each new acceptance attempt", async () => {
    jest.mocked(partnerAuthenticatedFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        deliveryId: "delivery-123456",
        orderNumber: "A1B2C3D4E5F6",
        status: "en_route_pickup",
        fareAmd: 1200,
        driverPayoutAmd: 1080,
        distanceMeters: 2400,
        restaurant: "Vonix Kitchen",
        packageCategory: "restaurant",
        packageWeightKg: 1.2,
        pickup: {
          label: "Northern Avenue",
          location: { lat: 40.181, lng: 44.515 },
        },
        dropoff: {
          label: "Republic Square",
          location: { lat: 40.177, lng: 44.512 },
        },
      }),
    } as Response);

    await acceptMopedDelivery("delivery-123456");
    await acceptMopedDelivery("delivery-123456");

    const firstKey = new Headers(
      jest.mocked(partnerAuthenticatedFetch).mock.calls[0]?.[1]?.headers,
    ).get("X-Idempotency-Key");
    const secondKey = new Headers(
      jest.mocked(partnerAuthenticatedFetch).mock.calls[1]?.[1]?.headers,
    ).get("X-Idempotency-Key");
    expect(firstKey).toMatch(/^moped-accept-[0-9]+-[a-z0-9]+$/);
    expect(secondKey).toMatch(/^moped-accept-[0-9]+-[a-z0-9]+$/);
    expect(secondKey).not.toBe(firstKey);
  });

  it("preserves the server conflict code for active delivery reconciliation", async () => {
    jest.mocked(partnerAuthenticatedFetch).mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        error: {
          code: "COURIER_BUSY",
          message: "Complete your current delivery before accepting another.",
        },
      }),
    } as Response);

    await expect(acceptMopedDelivery("delivery-123456")).rejects.toMatchObject<
      Partial<CourierApiError>
    >({
      name: "CourierApiError",
      status: 409,
      code: "COURIER_BUSY",
    });
  });
});
