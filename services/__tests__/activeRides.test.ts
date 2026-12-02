import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearActiveRides,
  loadActiveRides,
  MAX_ACTIVE_RIDES,
  removeActiveRide,
  upsertActiveRide,
  type ActiveRideEntry,
} from "../activeRides";

const mockStore = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStore.delete(key);
    }),
  },
}));

function ride(index: number, status: ActiveRideEntry["status"] = "matching"): ActiveRideEntry {
  const suffix = String(index).padStart(12, "0");
  return {
    requestId: `ord_123e4567-e89b-42d3-a456-${suffix}`,
    status,
    service: "taxi",
    origin: {
      description: `Pickup ${index}`,
      location: { lat: 40.17 + index / 1000, lng: 44.51 },
    },
    destination: {
      description: `Dropoff ${index}`,
      location: { lat: 40.18 + index / 1000, lng: 44.52 },
    },
    startedAt: "2026-11-02T18:00:00.000Z",
  };
}

function storedRides(): ActiveRideEntry[] {
  const calls = jest
    .mocked(AsyncStorage.setItem)
    .mock.calls.filter(([key]) => key === "vonix.passenger.activeRides.v1");
  const call = calls.at(-1);
  return call ? JSON.parse(call[1] as string) : [];
}

describe("active rides collection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStore.clear();
  });

  it("supports up to 5 concurrent active rides and blocks the 6th", async () => {
    for (let i = 1; i <= MAX_ACTIVE_RIDES; i += 1) {
      await expect(upsertActiveRide(ride(i))).resolves.toBe(true);
    }
    await expect(upsertActiveRide(ride(6))).resolves.toBe(false);
    expect(storedRides()).toHaveLength(MAX_ACTIVE_RIDES);
  });

  it("updates an existing ride without consuming a slot", async () => {
    await upsertActiveRide(ride(1, "matching"));
    await expect(upsertActiveRide(ride(1, "in_progress"))).resolves.toBe(true);
    const rides = storedRides();
    expect(rides).toHaveLength(1);
    expect(rides[0].status).toBe("in_progress");
  });

  it("loads only in-flight statuses for resume", async () => {
    const rides = [ride(1, "en_route"), ride(2, "completed" as never), ride(3, "matching")];
    jest
      .mocked(AsyncStorage.getItem)
      .mockResolvedValue(JSON.stringify(rides));
    // "completed" is not a valid snapshot status, so it is filtered out.
    const loaded = await loadActiveRides();
    expect(loaded.map((r) => r.requestId)).toEqual([
      rides[0].requestId,
      rides[2].requestId,
    ]);
  });

  it("removes finished rides and clears the collection", async () => {
    await upsertActiveRide(ride(1));
    await upsertActiveRide(ride(2));
    await removeActiveRide(ride(1).requestId);
    expect(storedRides()).toHaveLength(1);
    await clearActiveRides();
    expect(jest.mocked(AsyncStorage.removeItem)).toHaveBeenCalledWith(
      "vonix.passenger.activeRides.v1",
    );
  });
});
