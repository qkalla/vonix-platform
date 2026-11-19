import { queryAssistantCatalog } from "@/services/VonixAssistantEngine";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const validResponse = {
  merchant: {
    id: "merchant-1",
    name: "Yerevan Market",
    category: "GROCERY",
    address: "Northern Avenue, Yerevan",
    location: { lat: 40.18, lng: 44.51 },
  },
  items: [
    {
      menuItemId: "item-1",
      name: "Milk",
      quantity: 2,
      unitPriceAmd: 500,
      lineTotalAmd: 1_000,
      selectedAddons: [],
    },
  ],
  subtotalAmd: 1_000,
  distanceMeters: 450,
  currency: "AMD",
  languageCode: "hy",
  checkout: { ready: true, quoteRequired: true },
};

afterEach(() => {
  jest.restoreAllMocks();
});

describe("Vonix assistant engine", () => {
  it("sends Armenian queries to the authenticated backend catalog route", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => validResponse,
    } as Response);

    await expect(
      queryAssistantCatalog({
        text: "կաթ",
        language: "hy",
        location: { lat: 40.18, lng: 44.51 },
      }),
    ).resolves.toMatchObject({
      merchant: { id: "merchant-1" },
      subtotalAmd: 1_000,
      languageCode: "hy",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://api.vonix.test/v1/assistant/query");
    expect(JSON.parse(String(init?.body))).toEqual({
      text: "կաթ",
      languageCode: "hy",
      location: { lat: 40.18, lng: 44.51 },
    });
  });

  it("rejects inconsistent item totals instead of staging an invalid basket", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ...validResponse,
        subtotalAmd: 1_500,
        languageCode: "en",
      }),
    } as Response);

    await expect(
      queryAssistantCatalog({ text: "milk", language: "en" }),
    ).rejects.toThrow("inconsistent basket total");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
