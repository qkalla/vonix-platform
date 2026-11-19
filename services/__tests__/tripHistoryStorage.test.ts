import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  loadStoredTripHistory,
  saveStoredTripHistory,
} from "../tripHistoryStorage";
import type { TripHistoryItem } from "@/type";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const trip = (
  requestId: string,
  completedAt: string,
): TripHistoryItem => ({
  requestId,
  status: "completed",
  service: "taxi",
  origin: {
    description: "Pickup",
    location: { lat: 40.18, lng: 44.51 },
  },
  destination: {
    description: "Destination",
    location: { lat: 40.19, lng: 44.52 },
  },
  fareAmd: 1800,
  completedAt,
});

describe("passenger trip history storage", () => {
  beforeEach(() => jest.clearAllMocks());

  it("loads saved trips from device storage", async () => {
    const trips = [trip("request-1", "2026-01-01T12:00:00.000Z")];
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify(trips));

    await expect(loadStoredTripHistory()).resolves.toEqual(trips);
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      "vonix.passenger.tripHistory",
    );
  });

  it("sorts newest-first and caps persisted entries", async () => {
    const trips = Array.from({ length: 24 }, (_, index) =>
      trip(
        `request-${index}`,
        new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      ),
    );

    await saveStoredTripHistory(trips);
    const saved = JSON.parse(
      String(jest.mocked(AsyncStorage.setItem).mock.calls[0]?.[1]),
    ) as TripHistoryItem[];

    expect(saved).toHaveLength(20);
    expect(saved[0]?.requestId).toBe("request-23");
    expect(saved[19]?.requestId).toBe("request-4");
  });

  it("rejects malformed persisted records rather than silently presenting them", async () => {
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify([{ requestId: "broken" }]));

    await expect(loadStoredTripHistory()).rejects.toThrow(
      "Stored trip history has an invalid format.",
    );
  });
});
