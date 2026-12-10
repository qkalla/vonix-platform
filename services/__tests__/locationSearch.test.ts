import {
  cleanAddressText,
  cleanPlaceSearchResult,
  reverseGeocode,
  searchPlaces,
  searchRestaurants,
} from "../locationSearch";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
}));

jest.mock(
  "@react-native-async-storage/async-storage",
  () => require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

const responseFor = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => body,
  }) as Response;

describe("Vonix global place search", () => {
  it("collapses repeated address phrases and duplicate subtitle components", () => {
    expect(
      cleanAddressText(
        "Komitas State Conservatory of Yerevan Komitas State Conservatory of Yerevan Komitas State Conservatory of Yerevan",
      ),
    ).toBe("Komitas State Conservatory of Yerevan");
    expect(
      cleanAddressText(
        "Mark Grigoryan street, Kentron, Yerevan, Mark Grigoryan street, Kentron, Yerevan",
      ),
    ).toBe("Mark Grigoryan street, Kentron, Yerevan");
    expect(
      cleanPlaceSearchResult({
        id: "location",
        placeId: "location",
        label: "Komitas State Conservatory of Yerevan",
        subtitle:
          "Komitas State Conservatory of Yerevan, Mark Grigoryan street, Kentron, Yerevan",
        location: { lat: 40.18, lng: 44.51 },
      }),
    ).toMatchObject({
      label: "Komitas State Conservatory of Yerevan",
      subtitle: "Mark Grigoryan street, Kentron, Yerevan",
    });
  });

  it("cleans repeated provider address fragments in autocomplete results", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        suggestions: [{
          placeId: "conservatory",
          label: "Komitas State Conservatory of Yerevan Komitas State Conservatory of Yerevan",
          subtitle: "Mark Grigoryan street, Kentron, Yerevan, Kentron, Yerevan",
          location: { lat: 40.18, lng: 44.51 },
        }],
      }),
    );

    await expect(searchPlaces("Komitas Conservatory")).resolves.toMatchObject([
      {
        label: "Komitas State Conservatory of Yerevan",
        subtitle: "Mark Grigoryan street, Kentron, Yerevan",
      },
    ]);
  });

  it("sends Armenian input with Armenian labels requested and preserves exact coordinates", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        suggestions: [{
          placeId: "place-1",
          label: "Գյումրի",
          subtitle: "Շիրակի մարզ, Հայաստան",
          location: { lat: 40.7894, lng: 43.8473 },
        }],
      }),
    );

    await expect(searchPlaces("Գյումրի", undefined, "en")).resolves.toEqual([
      {
        id: "place-1",
        placeId: "place-1",
        label: "Գյումրի",
        subtitle: "Շիրակի մարզ, Հայաստան",
        location: { lat: 40.7894, lng: 43.8473 },
      },
    ]);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.vonix.test/v1/places/autocomplete",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ input: "Գյումրի", languageCode: "hy" }),
      }),
    );
  });

  it("uses the input script and selected language for localized labels", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({ suggestions: [] }),
    );
    await searchPlaces("Дилижан", undefined, "en");
    await searchPlaces("Dilijan", undefined, "en");

    expect(
      fetchSpy.mock.calls.map((call) =>
        JSON.parse(String(call[1]?.body)).languageCode,
      ),
    ).toEqual(["ru", "en"]);
  });

  it("returns cached results while offline", async () => {
    const cached = [{
      id: "cached-place",
      placeId: "cached-place",
      label: "Dilijan",
      subtitle: "Armenia",
      location: { lat: 40.7407, lng: 44.8639 },
    }];
    const AsyncStorage = jest.requireMock(
      "@react-native-async-storage/async-storage",
    ) as { getItem: jest.Mock };
    AsyncStorage.getItem.mockImplementation(async (name: string) =>
      name.startsWith("vonix.locationSearch.query.")
        ? JSON.stringify(cached)
        : null,
    );
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("offline"));

    await expect(searchPlaces("Dilijan")).resolves.toEqual(cached);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("validates reverse-geocoded coordinates and localized descriptions", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        location: { lat: 40.1792, lng: 44.5151 },
        description: "Հանրապետության հրապարակ, Երևան",
      }),
    );
    await expect(
      reverseGeocode({ lat: 40.1792, lng: 44.5151 }, "hy"),
    ).resolves.toEqual({
      location: { lat: 40.1792, lng: 44.5151 },
      description: "Հանրապետության հրապարակ, Երևան",
    });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("languageCode=hy");
  });

  it("uses a localized map-point label rather than exposing coordinates when unresolved", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        location: { lat: 40.5484, lng: 44.9482 },
        description: "",
      }),
    );

    await expect(
      reverseGeocode({ lat: 40.5484, lng: 44.9482 }, "hy"),
    ).resolves.toEqual({
      location: { lat: 40.5484, lng: 44.9482 },
      description: "Քարտեզում ընտրված վայր",
    });
  });

  it("searches restaurants through the Vonix service with optional global bias", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        places: [{
          id: "restaurant-1",
          name: "Cafe",
          address: "Paris, France",
          location: { lat: 48.86, lng: 2.3 },
          rating: 4.7,
        }],
      }),
    );
    await expect(
      searchRestaurants("coffee", undefined, "en", { lat: 48.85, lng: 2.35 }),
    ).resolves.toEqual([{
      id: "restaurant-1",
      name: "Cafe",
      address: "Paris, France",
      location: { lat: 48.86, lng: 2.3 },
      rating: 4.7,
    }]);
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      input: "coffee",
      languageCode: "en",
      locationBias: { lat: 48.85, lng: 2.35 },
    });
  });
});
