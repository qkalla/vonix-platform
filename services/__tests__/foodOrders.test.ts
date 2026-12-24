import {
  canCancelFoodOrder,
  FOOD_ORDER_CANCELLATION_WINDOW_MS,
  foodOrderStatusTranslationKey,
  foodOrderStatusFromApi,
  getCuratedRestaurants,
  getCustomerFoodOrderHistory,
  getFoodCheckoutQuote,
  isStandaloneServiceOrder,
  isFoodCheckoutQuoteExpired,
  getRestaurantMenu,
  placeFoodOrder,
} from "../foodOrders";

const mockFoodCache = new Map<string, string>();

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///documents/",
  getInfoAsync: async (path: string) => ({ exists: mockFoodCache.has(path) }),
  makeDirectoryAsync: async () => undefined,
  readAsStringAsync: async (path: string) => {
    const value = mockFoodCache.get(path);
    if (value === undefined) throw new Error("Cached food file is missing.");
    return value;
  },
  writeAsStringAsync: async (path: string, contents: string) => {
    mockFoodCache.set(path, contents);
  },
}));

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
}));

jest.mock("react-native-reanimated", () => {
  const { View, Text, ScrollView, Image } = require("react-native");
  return {
    __esModule: true,
    default: {
      View,
      Text,
      ScrollView,
      Image,
      createAnimatedComponent: (c: any) => c,
      useSharedValue: (value: any) => ({ value }),
      useAnimatedStyle: () => ({}),
      withSpring: (value: any) => value,
      withTiming: (value: any) => value,
      withRepeat: (value: any) => value,
      cancelAnimation: () => undefined,
      Easing: new Proxy({}, { get: () => () => 0 }),
    },
  };
});

const responseFor = (body: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => body,
  }) as Response;

const restaurant = (id: string, region: "Yerevan" | "Regional Armenia") => ({
  id,
  name: `Store ${id}`,
  town: region === "Yerevan" ? "Yerevan" : "Gyumri",
  region,
  address: "Armenia",
  photoUrl: `https://cdn.vonix.test/${id}.jpg`,
  rating: 4.8,
  deliveryMinutes: 25,
  minimumOrderAmd: 2000,
});

afterEach(() => jest.restoreAllMocks());
beforeEach(() => mockFoodCache.clear());

describe("Vonix food ordering API", () => {
  it("uses merchant progress when normalizing customer order history", () => {
    expect(foodOrderStatusFromApi("REQUESTED", "ACCEPTED")).toBe("confirmed");
    expect(foodOrderStatusFromApi("REQUESTED", "PREPARING")).toBe("preparing");
    expect(foodOrderStatusFromApi("REQUESTED", "READY_FOR_PICKUP")).toBe("preparing");
    expect(foodOrderStatusFromApi("REQUESTED", "PENDING")).toBe("placed");
  });

  it("uses the actual merchant category for order status labels", () => {
    expect(foodOrderStatusTranslationKey("confirmed", "pharmacy")).toBe(
      "food.status.confirmed.pharmacy",
    );
    expect(foodOrderStatusTranslationKey("confirmed", "grocery")).toBe(
      "food.status.confirmed.grocery",
    );
    expect(foodOrderStatusTranslationKey("preparing", "shop")).toBe(
      "food.status.preparing.shop",
    );
    expect(foodOrderStatusTranslationKey("confirmed", "restaurant")).toBe(
      "food.status.confirmed",
    );
  });

  it("keeps merchant deliveries out of the standalone rides and courier orders page", () => {
    expect(
      isStandaloneServiceOrder({
        serviceType: "moped",
        storeCategory: "pharmacy",
      }),
    ).toBe(false);
    expect(
      isStandaloneServiceOrder({
        serviceType: "moped",
      }),
    ).toBe(true);
    expect(
      isStandaloneServiceOrder({
        storeCategory: "grocery",
      }),
    ).toBe(false);
  });

  it("allows cancellation for 60 seconds while awaiting acceptance and later during preparation", () => {
    const now = Date.parse("2026-11-05T00:00:20.000Z");
    const newOrder = {
      status: "placed" as const,
      createdAt: new Date(now - 5_000).toISOString(),
    };
    expect(canCancelFoodOrder(newOrder, now)).toBe(true);
    expect(
      canCancelFoodOrder(
        { ...newOrder, createdAt: new Date(now - FOOD_ORDER_CANCELLATION_WINDOW_MS + 1).toISOString() },
        now,
      ),
    ).toBe(true);
    expect(
      canCancelFoodOrder(
        { ...newOrder, createdAt: new Date(now - FOOD_ORDER_CANCELLATION_WINDOW_MS).toISOString() },
        now,
      ),
    ).toBe(false);
    expect(canCancelFoodOrder({ ...newOrder, status: "confirmed" }, now)).toBe(true);
    expect(canCancelFoodOrder({ ...newOrder, status: "preparing" }, now)).toBe(true);
  });

  it("includes direct moped and cargo orders with courier details in tracking history", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        orders: [
          {
            id: "ord-moped",
            type: "EXPRESS_MOPED",
            status: "DRIVER_EN_ROUTE",
            storeStatus: null,
            pickupLabel: "Republic Square",
            dropoffLabel: "Cascade",
            fareAmd: 1800,
            createdAt: "2026-01-01T10:00:00.000Z",
            updatedAt: "2026-01-01T10:02:00.000Z",
            merchant: null,
            pricingReceipt: {
              lines: [{ label: "Delivery fare", amountAmd: 1800 }],
            },
            courierProfile: {
              fullName: "Ani Avetisyan",
              rating: 4.9,
              vehicleType: "MOPED",
              vehicleRegistration: "AM-123",
            },
            items: [],
          },
          {
            id: "ord-cargo",
            type: "CARGO",
            status: "REQUESTED",
            storeStatus: null,
            pickupLabel: "Kentron",
            dropoffLabel: "Arabkir",
            fareAmd: 5200,
            createdAt: "2026-01-01T09:00:00.000Z",
            updatedAt: "2026-01-01T09:00:00.000Z",
            merchant: null,
            items: [],
          },
          {
            id: "ord-grocery",
            type: "GROCERY_PICKUP",
            status: "REQUESTED",
            storeStatus: "ACCEPTED",
            pickupLabel: "Kentron",
            dropoffLabel: "Arabkir",
            fareAmd: 2400,
            createdAt: "2026-01-01T08:00:00.000Z",
            updatedAt: "2026-01-01T08:01:00.000Z",
            merchant: { businessName: "Yerevan City", category: "GROCERY" },
            items: [],
          },
          {
            id: "ord-pharmacy",
            type: "PHARMA_PRESCRIPTION",
            status: "REQUESTED",
            storeStatus: "ACCEPTED",
            pickupLabel: "Cascade Pharmacy",
            dropoffLabel: "Kentron",
            fareAmd: 2700,
            createdAt: "2026-01-01T07:00:00.000Z",
            updatedAt: "2026-01-01T07:01:00.000Z",
            merchant: { businessName: "Vonix Cascade Pharmacy", category: "PHARMACY" },
            merchantPhone: "+37410123456",
            merchantImageUrl: "https://cdn.vonix.test/cascade-pharmacy.png",
            items: [],
          },
        ],
      }),
    );

    await expect(getCustomerFoodOrderHistory()).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "ord-moped",
          serviceType: "moped",
          status: "confirmed",
          restaurantName: "Republic Square",
          courierProfile: expect.objectContaining({
            fullName: "Ani Avetisyan",
            rating: 4.9,
            vehicleType: "MOPED",
          }),
          receiptLines: [{ label: "Delivery fare", amountAmd: 1800 }],
        }),
        expect.objectContaining({
          id: "ord-cargo",
          serviceType: "cargo",
          restaurantName: "Kentron",
        }),
        expect.objectContaining({
          id: "ord-grocery",
          storeCategory: "grocery",
          status: "confirmed",
          createdAt: "2026-01-01T08:00:00.000Z",
        }),
        expect.objectContaining({
          id: "ord-pharmacy",
          storeCategory: "pharmacy",
          status: "confirmed",
          merchantPhone: "+37410123456",
          merchantImageUrl: "https://cdn.vonix.test/cascade-pharmacy.png",
        }),
      ]),
    );
  });

  it("accepts live stores alongside the bundled retail catalog", async () => {
    const restaurants = [
      ...Array.from({ length: 5 }, (_, index) =>
        restaurant(`y-${index}`, "Yerevan"),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        restaurant(`r-${index}`, "Regional Armenia"),
      ),
    ];
    jest.spyOn(globalThis, "fetch").mockResolvedValue(responseFor({ restaurants }));

    const result = await getCuratedRestaurants("hy");
    expect(result.source).toBe("network");
    expect(result.restaurants).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: "y-0" })]),
    );
    expect(result.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "yerevan-city-grocery", category: "grocery" }),
        expect.objectContaining({ id: "sas-grocery", category: "grocery" }),
      ]),
    );
    expect(String(jest.mocked(fetch).mock.calls[0]?.[0])).toContain(
      "languageCode=hy",
    );
  });

  it("requests delivery-location estimates and parses merchant distance", async () => {
    const nearbyRestaurant = {
      ...restaurant("nearby-store", "Yerevan"),
      distanceMeters: 1280,
      deliveryMinutes: 24,
    };
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor({ restaurants: [nearbyRestaurant] }));

    const result = await getCuratedRestaurants(
      "en",
      undefined,
      { lat: 40.1815, lng: 44.5143 },
    );

    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("lat=40.1815");
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain("lng=44.5143");
    expect(result.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "nearby-store",
          distanceMeters: 1280,
          deliveryMinutes: 24,
        }),
      ]),
    );
  });

  it("preserves active OPS pin state from the store catalog", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        restaurants: [{ ...restaurant("pinned-store", "Yerevan"), isPinned: true }],
      }),
    );

    const result = await getCuratedRestaurants("en");

    expect(result.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "pinned-store", isPinned: true }),
      ]),
    );
  });

  it("bypasses HTTP caching when refreshing the live store catalog", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor({ restaurants: [] }));

    await getCuratedRestaurants("en", undefined, undefined, { fresh: true });

    expect(fetchSpy.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("returns the bundled restaurant and retail catalog when the API is offline", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network unavailable"));

    const result = await getCuratedRestaurants("hy");

    expect(result.source).toBe("bundled_catalog");
    expect(result.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "lavash-yerevan", category: "restaurant" }),
        expect.objectContaining({ id: "yerevan-city-grocery", category: "grocery" }),
        expect.objectContaining({ id: "sas-grocery", category: "grocery" }),
      ]),
    );
    expect(result.restaurants.some((store) => Boolean(store.retailCategory))).toBe(true);
  });

  it("parses the nearest active branch selected by the storefront API", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        restaurants: [{
          ...restaurant("branch-store", "Yerevan"),
          nearestBranch: {
            id: "branch-1",
            name: "Kentron branch",
            address: "Northern Avenue",
            location: { lat: 40.18, lng: 44.515 },
          },
        }],
      }),
    );
    const result = await getCuratedRestaurants(
      "en",
      undefined,
      { lat: 40.18, lng: 44.516 },
    );
    expect(result.restaurants.find(({ id }) => id === "branch-store")).toMatchObject({
      nearestBranch: {
        id: "branch-1",
        name: "Kentron branch",
        location: { lat: 40.18, lng: 44.515 },
      },
    });
  });

  it("rejects catalogs with duplicates or invalid regional counts", async () => {
    const duplicateCatalog = Array.from({ length: 10 }, (_, index) =>
      restaurant(index === 9 ? "y-0" : `y-${index}`, "Yerevan"),
    );
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor({ restaurants: duplicateCatalog }));

    await expect(getCuratedRestaurants("en")).rejects.toThrow(
      "Food catalog returned duplicate restaurants.",
    );
  });

  it("accepts dynamic merchant counts instead of requiring a fixed regional split", async () => {
    const catalog = Array.from({ length: 10 }, (_, index) =>
      restaurant(`y-${index}`, "Yerevan"),
    );
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({ restaurants: catalog }),
    );
    await expect(getCuratedRestaurants("en")).resolves.toMatchObject({
      source: "network",
      restaurants: expect.arrayContaining([
        expect.objectContaining({ id: "y-0", region: "Yerevan" }),
      ]),
    });
  });

  it("shows bundled grocery merchants when no live stores are registered", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({ restaurants: [] }),
    );

    const result = await getCuratedRestaurants("en");

    expect(result.source).toBe("network");
    expect(result.restaurants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "yerevan-city-grocery", category: "grocery" }),
        expect.objectContaining({ id: "sas-grocery", category: "grocery" }),
      ]),
    );
  });

  it("returns localized menu items with server-priced add-on selectors", async () => {
    const menuResponse = {
      items: [{
        id: "dish-1",
        sectionName: "Desserts",
        name: "Khachapuri",
        description: "Freshly baked",
        photoUrl: "https://cdn.vonix.test/khachapuri.jpg",
        priceAmd: 2400,
        requiresPrescription: false,
        optionGroups: [{
          id: "sauce",
          label: "Sauce",
          required: true,
          minSelections: 1,
          maxSelections: 1,
          options: [
            { id: "garlic", label: "Garlic", priceAmd: 200 },
            { id: "tomato", label: "Tomato", priceAmd: 0 },
          ],
        }],
      }],
    };
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(responseFor(menuResponse))
      .mockRejectedValueOnce(new Error("network unavailable"));

    await expect(getRestaurantMenu("place / one", "ru")).resolves.toMatchObject({
      items: menuResponse.items,
      source: "network",
    });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain(
      "place%20%2F%20one/menu?languageCode=ru",
    );
    await expect(getRestaurantMenu("place / one", "ru")).resolves.toEqual({
      items: menuResponse.items,
      source: "offline_cache",
    });
  });

  it("uses only previously validated server catalog data while offline", async () => {
    const restaurants = [
      ...Array.from({ length: 5 }, (_, index) =>
        restaurant(`y-${index}`, "Yerevan"),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        restaurant(`r-${index}`, "Regional Armenia"),
      ),
    ];
    jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(responseFor({ restaurants }))
      .mockRejectedValueOnce(new Error("network unavailable"));

    await expect(getCuratedRestaurants("en")).resolves.toMatchObject({
      source: "network",
      restaurants: expect.arrayContaining([
        ...restaurants.map((item) => ({
          ...item,
          category: "restaurant",
        })),
      ]),
    });
    const cached = await getCuratedRestaurants("en");
    expect(cached.source).toBe("offline_cache");
    expect(cached.restaurants).toEqual(
      expect.arrayContaining([
        ...restaurants.map((item) =>
          expect.objectContaining({ id: item.id, category: "restaurant" }),
        ),
        expect.objectContaining({ id: "yerevan-city-grocery", category: "grocery" }),
        expect.objectContaining({ id: "sas-grocery", category: "grocery" }),
      ]),
    );
  });

  it("requires a fresh valid quote and submits its ID with the order payload", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    const orderInput = {
      restaurantId: "store-1",
      deliveryLocation: { lat: 40.18, lng: 44.51 },
      deliveryAddress: "Kentron",
      language: "en" as const,
      items: [{
        menuItemId: "dish-1",
        quantity: 2,
        selectedAddons: [{ groupId: "sauce", optionIds: ["garlic"] }],
      }],
    };
    const quote = {
      quoteId: "quote-1",
      itemSubtotalAmd: 5200,
      deliveryFeeAmd: 470,
      deliveryDistanceMeters: 3_200,
      surge: {
        zone: "Kentron",
        baseFeeAmd: 470,
        weatherCondition: "clear",
        weatherSurchargeAmd: 0,
        demandMultiplier: 1,
        totalMultiplier: 1,
      },
      serviceFeeAmd: 100,
      totalAmd: 5800,
      coinRedemptionAmd: 0,
      maxCoinRedemptionAmd: 0,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      expiresInSeconds: 300,
    };
    fetchSpy.mockResolvedValueOnce(responseFor(quote));
    await expect(getFoodCheckoutQuote(orderInput)).resolves.toMatchObject({
      quoteId: "quote-1",
      deliveryFeeAmd: 470,
      deliveryDistanceMeters: 3_200,
      totalAmd: 5800,
    });

    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      restaurantId: "store-1",
      deliveryLocation: { lat: 40.18, lng: 44.51 },
      deliveryAddress: "Kentron",
      languageCode: "en",
      vonixCoinsToRedeem: 0,
      items: orderInput.items,
    });

    fetchSpy.mockResolvedValueOnce(responseFor({
      id: "order-1",
      status: "placed",
      restaurantName: "Store",
      deliveryAddress: "Kentron",
      totalAmd: 5800,
      updatedAt: new Date().toISOString(),
    }));
    await expect(
      placeFoodOrder({
        ...orderInput,
        quoteId: "quote-1",
        specialInstructions: "No cutlery. Allergies: peanuts",
      }),
    ).resolves.toMatchObject({ id: "order-1", totalAmd: 5800 });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toMatchObject({
      quoteId: "quote-1",
      restaurantId: "store-1",
      specialInstructions: "No cutlery. Allergies: peanuts",
    });
    const idempotencyKey = new Headers(
      fetchSpy.mock.calls[1]?.[1]?.headers,
    ).get("X-Idempotency-Key");
    expect(idempotencyKey).toMatch(/^food-order-quote-1-[A-Za-z0-9-]+$/);
  });

  it("accepts the no-surge multiplier returned for standard OTC delivery quotes", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        quoteId: "quote-no-surge",
        itemSubtotalAmd: 1200,
        deliveryFeeAmd: 350,
        deliveryDistanceMeters: 1_500,
        surge: {
          zone: "Yerevan",
          baseFeeAmd: 350,
          weatherCondition: "clear",
          weatherSurchargeAmd: 0,
          demandMultiplier: 1,
          totalMultiplier: 1,
        },
        serviceFeeAmd: 100,
        totalAmd: 1700,
        coinRedemptionAmd: 0,
        maxCoinRedemptionAmd: 0,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        expiresInSeconds: 300,
      }),
    );
    await expect(
      getFoodCheckoutQuote({
        restaurantId: "pharmacy-1",
        deliveryLocation: { lat: 40.18, lng: 44.51 },
        deliveryAddress: "Kentron",
        language: "en",
        items: [{ menuItemId: "otc-item", quantity: 1, selectedAddons: [] }],
      }),
    ).resolves.toMatchObject({
      deliveryFeeAmd: 350,
      totalAmd: 1700,
      surge: { demandMultiplier: 1, totalMultiplier: 1 },
    });
  });

  it("accepts the backend's nearest-100 AMD total rounding", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        quoteId: "quote-rounded-amd",
        itemSubtotalAmd: 1200,
        deliveryFeeAmd: 350,
        deliveryDistanceMeters: 2_000,
        surge: {
          zone: "Yerevan",
          baseFeeAmd: 350,
          weatherCondition: "clear",
          weatherSurchargeAmd: 0,
          demandMultiplier: 1,
          totalMultiplier: 1,
        },
        serviceFeeAmd: 120,
        totalAmd: 1700,
        coinRedemptionAmd: 0,
        maxCoinRedemptionAmd: 0,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        expiresInSeconds: 300,
      }),
    );

    await expect(
      getFoodCheckoutQuote({
        restaurantId: "pharmacy-1",
        deliveryLocation: { lat: 40.18, lng: 44.51 },
        deliveryAddress: "Kentron",
        language: "en",
        items: [{ menuItemId: "otc-item", quantity: 1, selectedAddons: [] }],
      }),
    ).resolves.toMatchObject({ totalAmd: 1700 });
  });

  it("includes a bounded Vonix Coin redemption in the checkout quote", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        quoteId: "quote-with-coins",
        itemSubtotalAmd: 1200,
        deliveryFeeAmd: 350,
        deliveryDistanceMeters: 2_000,
        surge: {
          zone: "Yerevan",
          baseFeeAmd: 350,
          weatherCondition: "clear",
          weatherSurchargeAmd: 0,
          demandMultiplier: 1,
          totalMultiplier: 1,
        },
        serviceFeeAmd: 100,
        totalAmd: 1400,
        coinRedemptionAmd: 300,
        maxCoinRedemptionAmd: 500,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        expiresInSeconds: 300,
      }),
    );
    await expect(
      getFoodCheckoutQuote({
        restaurantId: "store-1",
        deliveryLocation: { lat: 40.18, lng: 44.51 },
        deliveryAddress: "Kentron",
        language: "en",
        vonixCoinsToRedeem: 300,
        items: [{ menuItemId: "dish-1", quantity: 1, selectedAddons: [] }],
      }),
    ).resolves.toMatchObject({
      totalAmd: 1400,
      coinRedemptionAmd: 300,
      maxCoinRedemptionAmd: 500,
    });
  });

  it("uses the server quote lifetime instead of the device wall clock", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        quoteId: "quote-clock-skew",
        itemSubtotalAmd: 1200,
        deliveryFeeAmd: 350,
        deliveryDistanceMeters: 2_000,
        surge: {
          zone: "Yerevan",
          baseFeeAmd: 350,
          weatherCondition: "clear",
          weatherSurchargeAmd: 0,
          demandMultiplier: 1,
          totalMultiplier: 1,
        },
        serviceFeeAmd: 100,
        totalAmd: 1700,
        coinRedemptionAmd: 0,
        maxCoinRedemptionAmd: 0,
        expiresAt: new Date(0).toISOString(),
        expiresInSeconds: 300,
      }),
    );
    const quote = await getFoodCheckoutQuote({
      restaurantId: "pharmacy-1",
      deliveryLocation: { lat: 40.18, lng: 44.51 },
      deliveryAddress: "Kentron",
      language: "en",
      items: [{ menuItemId: "otc-item", quantity: 1, selectedAddons: [] }],
    });

    expect(quote.quoteId).toBe("quote-clock-skew");
    expect(isFoodCheckoutQuoteExpired(quote, quote.receivedAtMs + 299_999)).toBe(false);
    expect(isFoodCheckoutQuoteExpired(quote, quote.receivedAtMs + 300_000)).toBe(true);
  });

  it("rejects inconsistent quotes", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        quoteId: "stale",
        itemSubtotalAmd: 1000,
        deliveryFeeAmd: 500,
        deliveryDistanceMeters: 4_000,
        surge: {
          zone: "Kentron",
          baseFeeAmd: 500,
          weatherCondition: "clear",
          weatherSurchargeAmd: 0,
          demandMultiplier: 1.1,
          totalMultiplier: 1.1,
        },
        serviceFeeAmd: 100,
        totalAmd: 1,
        coinRedemptionAmd: 0,
        maxCoinRedemptionAmd: 0,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        expiresInSeconds: 300,
      }),
    );
    await expect(
      getFoodCheckoutQuote({
        restaurantId: "store-1",
        deliveryLocation: { lat: 40.18, lng: 44.51 },
        deliveryAddress: "Kentron",
        language: "en",
        items: [{ menuItemId: "dish-1", quantity: 1, selectedAddons: [] }],
      }),
    ).rejects.toThrow("Food service returned an invalid or expired checkout quote.");
  });

  it("preserves the merchant prescription flag for pharmacy menu items", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor({
        items: [{
          id: "rx-item",
          name: "Prescription medicine",
          description: "Medicine",
          priceAmd: 1500,
          requiresPrescription: true,
          optionGroups: [],
        }],
      }),
    );
    await expect(getRestaurantMenu("pharmacy-1", "en")).resolves.toMatchObject({
      items: [expect.objectContaining({ id: "rx-item", requiresPrescription: true })],
    });
  });
});
