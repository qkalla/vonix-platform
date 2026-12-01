import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  getSavedPlaces,
  removeSavedPlace,
  renameSavedPlace,
  savePlace,
} from "../savedPlaces";
import type { SavedPlace } from "../savedPlaces";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

jest.mock("@/services/api", () => ({
  ApiError: class ApiError extends Error {
    status = 0;
    code?: string;
  },
  api: {
    get: jest.fn().mockRejectedValue(new Error("offline")),
    post: jest.fn().mockRejectedValue(new Error("offline")),
    patch: jest.fn().mockRejectedValue(new Error("offline")),
    delete: jest.fn().mockRejectedValue(new Error("offline")),
  },
}));

const place: SavedPlace = {
  id: "home",
  label: "Home",
  place: {
    description: "Yerevan",
    location: { lat: 40.18, lng: 44.51 },
  },
};

describe("saved places storage", () => {
  beforeEach(() => jest.clearAllMocks());

  it("loads saved places from device storage", async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify([place]));

    await expect(getSavedPlaces()).resolves.toEqual([place]);
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      "vonix.passenger.savedPlaces",
    );
  });

  it("saves a normalized place and caps the list at eight entries", async () => {
    const existing = Array.from({ length: 8 }, (_, index) => ({
      ...place,
      id: `place-${index}`,
      label: `Place ${index}`,
    }));
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify(existing));

    const saved = await savePlace("  Work  ", place.place);

    expect(saved).toHaveLength(8);
    expect(saved[0]).toEqual({
      id: "work",
      label: "Work",
      place: place.place,
    });
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      "vonix.passenger.savedPlaces",
      JSON.stringify(saved),
    );
  });

  it("removes and renames saved places", async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify([place]));

    await expect(renameSavedPlace("home", "My Home")).resolves.toEqual([
      { ...place, id: "my home", label: "My Home" },
    ]);
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith(
      "vonix.passenger.savedPlaces",
      JSON.stringify([{ ...place, id: "my home", label: "My Home" }]),
    );

    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify([place]));
    await expect(removeSavedPlace("home")).resolves.toEqual([]);
  });
});
