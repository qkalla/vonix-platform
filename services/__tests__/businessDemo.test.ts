import {
  activateBusinessDemo,
  deactivateBusinessDemo,
  getBusinessDemoRole,
  isBusinessDemoMode,
} from "@/services/businessDemo";

jest.mock("@react-native-async-storage/async-storage", () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => values.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        values.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        values.delete(key);
      }),
    },
  };
});

describe("live Business demo session marker", () => {
  it("persists the selected role only as a UI session marker", async () => {
    await activateBusinessDemo("restaurant");

    await expect(isBusinessDemoMode()).resolves.toBe(true);
    await expect(getBusinessDemoRole()).resolves.toBe("restaurant");

    await deactivateBusinessDemo();
    await expect(isBusinessDemoMode()).resolves.toBe(false);
    await expect(getBusinessDemoRole()).resolves.toBeNull();
  });
});
