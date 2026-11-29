import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  loadDriverDashboardSnapshot,
  saveDriverDashboardSnapshot,
} from "../driverDashboardStorage";
import type { DriverDashboardData } from "../driverApi";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const dashboard: DriverDashboardData = {
  driver: {
    id: "drv_123e4567-e89b-42d3-a456-426614174000",
    name: "Aram",
    vehicle: "Taxi",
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
  queuedJob: null,
  offers: [],
};

describe("driver dashboard cache", () => {
  beforeEach(() => jest.clearAllMocks());

  it("persists and restores a validated dashboard snapshot", async () => {
    const savedAt = new Date().toISOString();
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ savedAt, dashboard }),
    );

    // Optional vehicle-detail fields are normalised to null on restore.
    await expect(loadDriverDashboardSnapshot()).resolves.toEqual({
      ...dashboard,
      driver: {
        ...dashboard.driver,
        vehicleMake: null,
        vehicleModel: null,
        vehicleYear: null,
        vehicleColor: null,
      },
    });
    await saveDriverDashboardSnapshot(dashboard);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      "vonix.driver.dashboard",
      expect.stringContaining('"name":"Aram"'),
    );
  });

  it("does not restore an expired dashboard cache", async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({
        savedAt: new Date(Date.now() - 25 * 60 * 60 * 1_000).toISOString(),
        dashboard,
      }),
    );

    await expect(loadDriverDashboardSnapshot()).resolves.toBeNull();
  });
});
