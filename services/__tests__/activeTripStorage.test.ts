import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  isActiveTripSnapshot,
  loadActiveTripSnapshot,
  saveActiveTripSnapshot,
  type ActiveTripSnapshot,
} from "../activeTripStorage";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

const activeTrip: ActiveTripSnapshot = {
  requestId: "ord_123e4567-e89b-42d3-a456-426614174000",
  status: "en_route",
  service: "moped",
  origin: {
    description: "Republic Square",
    location: { lat: 40.1776, lng: 44.5126 },
  },
  destination: {
    description: "Northern Avenue",
    location: { lat: 40.1814, lng: 44.5152 },
  },
  startedAt: "2026-11-02T18:00:00.000Z",
  etaAt: "2026-11-02T18:05:00.000Z",
  routeDurationSeconds: 300,
};

describe("active passenger trip storage", () => {
  beforeEach(() => jest.clearAllMocks());

  it("restores a validated snapshot and persists its order ID and route", async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify(activeTrip));

    await expect(loadActiveTripSnapshot()).resolves.toEqual(activeTrip);
    await saveActiveTripSnapshot(activeTrip);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      "vonix.passenger.activeTrip",
      JSON.stringify(activeTrip),
    );
  });

  it("removes the snapshot when an order becomes terminal", async () => {
    await saveActiveTripSnapshot(null);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
      "vonix.passenger.activeTrip",
    );
  });

  it("rejects malformed or legacy entity identifiers", async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(
      JSON.stringify({ ...activeTrip, requestId: "legacy-order-id" }),
    );

    await expect(loadActiveTripSnapshot()).rejects.toThrow(
      "Stored active trip has an invalid format.",
    );
  });

  it("validates stored quote IDs and fares independently", () => {
    const lockedTrip = {
      ...activeTrip,
      service: "taxi" as const,
      quoteId: "route-quote-1",
      fareAmd: 900,
      fareTier: "start" as const,
    };

    expect(isActiveTripSnapshot(lockedTrip)).toBe(true);
    expect(isActiveTripSnapshot({ ...lockedTrip, quoteId: undefined })).toBe(true);
    expect(isActiveTripSnapshot({ ...lockedTrip, quoteId: "" })).toBe(false);
    expect(isActiveTripSnapshot({ ...lockedTrip, fareAmd: 900.5 })).toBe(false);
  });
});
