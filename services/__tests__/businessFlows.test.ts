import {
  updateRestaurantOrder,
  type KitchenOrder,
} from "../restaurant";
import { partnerAuthenticatedFetch } from "../partnerOnboarding";
import {
  updateDriverOrderStatus,
  verifyDriverStorePickup,
} from "../driverApi";

jest.mock("expo-file-system", () => ({
  File: jest.fn(() => ({})),
  Paths: { document: "/tmp", cache: "/tmp" },
}));
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  hasServicesEnabledAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));
jest.mock("@/config", () => ({
  API_BASE_URL: "http://api.vonix.test",
  WS_BASE_URL: "ws://api.vonix.test",
  getApiBaseUrl: jest.fn(() => "http://api.vonix.test"),
}));
jest.mock("@/services/partnerOnboarding", () => ({
  getPartnerAccessToken: jest.fn(async () => "restaurant-access-token"),
  partnerAuthenticatedFetch: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => "driver-access-token"),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const kitchenOrderPayload = {
  id: "order-1",
  status: "preparing",
  isOnHold: false,
  canEdit: true,
  canCancel: true,
  pendingRefundAmd: 0,
  receiptLines: [],
  lines: [{ name: "Meal", quantity: 1, unitPriceAmd: 1200, options: [] }],
  totalAmd: 1200,
  deliveryAddress: "Republic Square",
  notes: null,
  createdAt: "2026-11-02T00:00:00.000Z",
  prepMinutes: 15,
  courierName: null,
  courierEtaMinutes: null,
  courierPosition: null,
  pickupPosition: null,
  courierAssigned: false,
  courierDispatchCalls: 0,
  dispatchScheduledAt: null,
  handoverRequired: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("merchant KDS order transitions", () => {
  it("accept requires a prep time between 5 and 120 minutes", async () => {
    await expect(updateRestaurantOrder("o1", "accept", 4)).rejects.toThrow(
      /preparation time/,
    );
    await expect(updateRestaurantOrder("o1", "accept", 121)).rejects.toThrow(
      /preparation time/,
    );
    expect(partnerAuthenticatedFetch).not.toHaveBeenCalled();
  });

  it("accept posts prepMinutes and dispatch fraction, returning the order", async () => {
    jest
      .mocked(partnerAuthenticatedFetch)
      .mockResolvedValue(jsonResponse(kitchenOrderPayload));
    const order = await updateRestaurantOrder("order-1", "accept", 15);
    expect(order.status).toBe("preparing");
    const [path, init] = jest.mocked(partnerAuthenticatedFetch).mock.calls[0];
    expect(path).toBe("http://api.vonix.test/v1/merchants/me/orders/order-1/accept");
    expect(JSON.parse(String(init?.body))).toEqual({
      prepMinutes: 15,
      courierDispatchAtFraction: 0.5,
    });
  });

  it("walks the KDS lifecycle incoming -> preparing -> ready", async () => {
    const statuses = ["preparing", "ready", "picked_up"] as const;
    for (const status of statuses) {
      jest
        .mocked(partnerAuthenticatedFetch)
        .mockResolvedValue(
          jsonResponse({ ...kitchenOrderPayload, status }),
        );
      const action = status === "picked_up" ? "dispatch" : status;
      const order: KitchenOrder = await updateRestaurantOrder("order-1", action);
      expect(order.status).toBe(status);
      const [path] = jest.mocked(partnerAuthenticatedFetch).mock.calls.at(-1)!;
      expect(path).toBe(`http://api.vonix.test/v1/merchants/me/orders/order-1/${action}`);
    }
  });
});

describe("driver trip transitions", () => {
  it("sends ARRIVED_AT_PICKUP then COMPLETED status patches", async () => {
    const fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(
      async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        return jsonResponse({ status: body.status });
      },
    );
    await updateDriverOrderStatus("req-1", "ARRIVED_AT_PICKUP");
    await updateDriverOrderStatus("req-1", "COMPLETED");
    const statuses = fetchMock.mock.calls.map(
      (call) => JSON.parse(String(call[1]?.body)).status,
    );
    expect(statuses).toEqual(["ARRIVED_AT_PICKUP", "COMPLETED"]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://api.vonix.test/v1/orders/req-1/status",
    );
  });

  it("rejects a store pickup verification that does not confirm READY_FOR_DELIVERY", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({ orderId: "req-1", status: "PICKED_UP" }),
    );
    await expect(
      verifyDriverStorePickup("req-1", "vonix-pickup-qr"),
    ).rejects.toThrow(/did not confirm/);
  });
});
