import { fetchRestaurantDashboard } from "../restaurantPortal";
import { partnerAuthenticatedFetch } from "../partnerOnboarding";

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/partnerOnboarding", () => ({
  getPartnerAccessToken: jest.fn(async () => "merchant-access-token"),
  partnerAuthenticatedFetch: jest.fn(),
}));

describe("retail merchant dashboard", () => {
  afterEach(() => jest.clearAllMocks());

  it("preserves the pickup QR payload for pharmacy, beauty, and shop order cards", async () => {
    jest.mocked(partnerAuthenticatedFetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        restaurantName: "Vonix Pharmacy",
        online: true,
        verificationStatus: "VERIFIED",
        verificationBadges: {
          businessLicense: "APPROVED",
          taxRegistration: "APPROVED",
          healthPermit: "APPROVED",
          ownerId: "APPROVED",
        },
        earningsTodayAmd: 0,
        ordersToday: 0,
        orders: [{
          id: "order-123456",
          status: "preparing",
          isOnHold: false,
          canCancel: true,
          canEdit: false,
          pendingRefundAmd: 0,
          itemSummary: "1 × Bandages",
          lines: [{
            id: "line-1",
            catalogItemId: "catalog-1",
            name: "Bandages",
            quantity: 1,
            unitPriceAmd: 1200,
          }],
          receiptLines: [
            { label: "Items", amountAmd: 1200 },
            { label: "Delivery", amountAmd: 0 },
          ],
          totalAmd: 1200,
          deliveryAddress: "Northern Avenue",
          createdAt: "2026-11-05T00:00:00.000Z",
          pickupVerificationPayload:
            '{"orderId":"order-123456","orderVerificationPin":"12345678"}',
        }],
      }),
    } as Response);

    await expect(fetchRestaurantDashboard()).resolves.toMatchObject({
      orders: [{
        id: "order-123456",
        pickupVerificationPayload:
          '{"orderId":"order-123456","orderVerificationPin":"12345678"}',
      }],
    });
  });
});
