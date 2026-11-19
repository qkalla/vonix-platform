import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  getStoredPaymentMethod,
  setStoredPaymentMethod,
} from "../paymentMethod";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

describe("persistent payment method", () => {
  beforeEach(() => jest.clearAllMocks());

  it("defaults to cash when nothing is stored", async () => {
    getItem.mockResolvedValue(null);
    await expect(getStoredPaymentMethod()).resolves.toBe("cash");
  });

  it("round-trips cash, card, and business selections", async () => {
    for (const method of ["cash", "card", "business"] as const) {
      getItem.mockResolvedValue(method);
      await expect(getStoredPaymentMethod()).resolves.toBe(method);
    }
  });

  it("rejects corrupted or unknown stored values", async () => {
    for (const bad of ["bitcoin", "", "CASH", "{}", "null"]) {
      getItem.mockResolvedValue(bad);
      await expect(getStoredPaymentMethod()).resolves.toBe("cash");
    }
  });

  it("survives storage failures without throwing", async () => {
    getItem.mockRejectedValue(new Error("storage offline"));
    await expect(getStoredPaymentMethod()).resolves.toBe("cash");
    setItem.mockRejectedValue(new Error("storage offline"));
    await expect(setStoredPaymentMethod("card")).resolves.toBeUndefined();
  });
});
