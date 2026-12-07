import { fetchFleetDashboard } from "../fleetApi";
import { partnerAuthenticatedFetch } from "../partnerOnboarding";

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/partnerOnboarding", () => ({
  partnerAuthenticatedFetch: jest.fn(),
}));

const mockedPartnerFetch = jest.mocked(partnerAuthenticatedFetch);

describe("fleet portal API client", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("uses the authenticated tenant-scoped endpoints without accepting a fleet ID", async () => {
    mockedPartnerFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          fleet: {
            id: "fleet-1",
            name: "Yerevan Fleet",
            sector: "Rides",
            isActive: true,
            payoutSharePercent: 85,
            agencySharePercent: 15,
          },
          drivers: [],
          stats: {
            totalDrivers: 0,
            onlineNow: 0,
            verified: 0,
            tripsCompleted: 0,
            activeOrders: 0,
          },
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ vehicles: [] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ vehicles: [] }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          days: 30,
          totals: { trips: 0, grossAmd: 0, driverAmd: 0, fleetAmd: 0 },
          drivers: [],
        }),
      } as Response);

    await expect(fetchFleetDashboard()).resolves.toMatchObject({
      overview: { fleet: { name: "Yerevan Fleet" } },
      vehicles: [],
      mapVehicles: [],
      earnings: { days: 30 },
    });

    expect(mockedPartnerFetch).toHaveBeenCalledTimes(4);
    expect(mockedPartnerFetch).toHaveBeenNthCalledWith(
      1,
      "https://api.vonix.test/v1/partner/fleet/overview",
      undefined,
    );
    expect(mockedPartnerFetch).toHaveBeenNthCalledWith(
      4,
      "https://api.vonix.test/v1/partner/fleet/earnings?days=30",
      undefined,
    );
  });

  it("rejects malformed fleet payloads instead of fabricating data", async () => {
    mockedPartnerFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ vehicles: [] }),
    } as Response);

    await expect(fetchFleetDashboard()).rejects.toThrow(
      "Fleet API returned an invalid fleet profile.",
    );
  });
});
