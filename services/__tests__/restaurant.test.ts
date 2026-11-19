import { fetchKitchenDashboard } from "../restaurant";
import { partnerAuthenticatedFetch } from "../partnerOnboarding";

jest.mock("expo-file-system", () => ({
  File: jest.fn(),
}));

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/partnerOnboarding", () => ({
  getPartnerAccessToken: jest.fn(async () => "restaurant-access-token"),
  partnerAuthenticatedFetch: jest.fn(),
}));

describe("restaurant courier tracking response", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("parses assigned courier location, pickup location, and dispatch call count", async () => {
    jest.mocked(partnerAuthenticatedFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        restaurantName: "Vonix Kitchen",
        online: true,
        verificationStatus: "VERIFIED",
        verificationBadges: {
          businessLicense: "APPROVED",
          healthPermit: "APPROVED",
        },
        earningsTodayAmd: 0,
        ordersToday: 0,
        orders: [{
          id: "order-1",
          status: "preparing",
          itemSummary: "1 × Meal",
          totalAmd: 1200,
          deliveryAddress: "Republic Square",
          createdAt: "2026-11-02T00:00:00.000Z",
          lines: [{ name: "Meal", quantity: 1, options: [] }],
          prepMinutes: 15,
          courierName: "Courier One",
          courierEtaMinutes: null,
          courierPosition: {
            latitude: 40.18,
            longitude: 44.51,
            updatedAt: "2026-11-02T00:01:00.000Z",
          },
          pickupPosition: { latitude: 40.1792, longitude: 44.5151 },
          courierAssigned: true,
          courierDispatchCalls: 1,
          dispatchScheduledAt: "2026-11-02T00:00:30.000Z",
          handoverRequired: false,
        }],
      }),
    } as Response);

    await expect(fetchKitchenDashboard()).resolves.toMatchObject({
      orders: [{
        id: "order-1",
        courierAssigned: true,
        courierDispatchCalls: 1,
        courierPosition: { latitude: 40.18, longitude: 44.51 },
        pickupPosition: { latitude: 40.1792, longitude: 44.5151 },
      }],
    });
  });
});
