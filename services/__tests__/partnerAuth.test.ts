import {
  PartnerSessionExpiredError,
  partnerAuthenticatedFetch,
  subscribeToPartnerSessionExpired,
} from "../partnerAuth";
import {
  markServerAvailable,
  markServerUnavailable,
} from "../connectivity";

jest.mock("../connectivity", () => ({
  markServerAvailable: jest.fn(),
  markServerUnavailable: jest.fn(),
}));

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const secureStore = jest.requireMock("expo-secure-store") as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
  deleteItemAsync: jest.Mock;
};
const storedValues = new Map<string, string>();

function responseFor(url: string, status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    json: async () => body,
  } as Response;
}

beforeEach(() => {
  jest.clearAllMocks();
  storedValues.clear();
  secureStore.getItemAsync.mockImplementation(
    async (key: string) => storedValues.get(key) ?? null,
  );
  secureStore.setItemAsync.mockImplementation(async (key: string, value: string) => {
    storedValues.set(key, value);
  });
  secureStore.deleteItemAsync.mockImplementation(async (key: string) => {
    storedValues.delete(key);
  });
});

describe("partner authenticated requests", () => {
  it("attaches the bearer token and refreshes once before retrying a GET", async () => {
    storedValues.set("vonix.partner.accessToken", "expired-access-token-123");
    storedValues.set("vonix.partner.refreshToken", "refresh-token-12345678");
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/v1/partner/auth/refresh")) {
          return responseFor(url, 200, {
            accessToken: "refreshed-access-token-123",
            refreshToken: "rotated-refresh-token-123456",
          });
        }
        const authorization = new Headers(init?.headers).get("Authorization");
        return authorization === "Bearer refreshed-access-token-123"
          ? responseFor(url, 200, { dashboard: true })
          : responseFor(url, 401, { message: "Unauthorized" });
      });

    const response = await partnerAuthenticatedFetch(
      "https://api.vonix.test/v1/merchants/me/dashboard",
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("Authorization"))
      .toBe("Bearer expired-access-token-123");
    expect(new Headers(fetchSpy.mock.calls[2]?.[1]?.headers).get("Authorization"))
      .toBe("Bearer refreshed-access-token-123");
    expect(fetchSpy.mock.calls[0]?.[1]?.credentials).toBe("include");
    expect(fetchSpy.mock.calls[2]?.[1]?.credentials).toBe("include");
    expect(storedValues.get("vonix.partner.refreshToken")).toBe(
      "rotated-refresh-token-123456",
    );
  });

  it("refreshes and retries a partner dashboard GET after a stale-token 403", async () => {
    storedValues.set("vonix.partner.accessToken", "expired-access-token-123");
    storedValues.set("vonix.partner.refreshToken", "refresh-token-12345678");
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/v1/partner/auth/refresh")) {
          return responseFor(url, 200, {
            accessToken: "refreshed-access-token-123",
            refreshToken: "rotated-refresh-token-123456",
          });
        }
        return new Headers(init?.headers).get("Authorization") ===
          "Bearer refreshed-access-token-123"
          ? responseFor(url, 200, { dashboard: true })
          : responseFor(url, 403, {
              error: { code: "STALE_SESSION", message: "Refresh required." },
            });
      });

    const response = await partnerAuthenticatedFetch(
      "https://api.vonix.test/v1/merchants/me/dashboard",
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(
      new Headers(fetchSpy.mock.calls[2]?.[1]?.headers).get("Authorization"),
    ).toBe("Bearer refreshed-access-token-123");
  });

  it("clears the expired session and redirects to partner sign-in after refresh is rejected", async () => {
    storedValues.set("vonix.partner.accessToken", "expired-access-token-123");
    storedValues.set("vonix.partner.refreshToken", "revoked-refresh-token-1234");
    const onExpired = jest.fn();
    const unsubscribe = subscribeToPartnerSessionExpired(onExpired);
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      return responseFor(url, 401, { message: "Unauthorized" });
    });

    await expect(
      partnerAuthenticatedFetch(
        "https://api.vonix.test/v1/courier/moped/dashboard",
      ),
    ).rejects.toBeInstanceOf(PartnerSessionExpiredError);

    expect(storedValues.has("vonix.partner.accessToken")).toBe(false);
    expect(storedValues.has("vonix.partner.refreshToken")).toBe(false);
    expect(onExpired).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("marks the API offline when a partner background request cannot connect", async () => {
    storedValues.set("vonix.partner.accessToken", "valid-access-token-123");
    jest.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Could not connect to the server."),
    );

    await expect(
      partnerAuthenticatedFetch(
        "https://api.vonix.test/v1/verification/status",
      ),
    ).rejects.toThrow("Could not connect to the server.");

    expect(markServerUnavailable).toHaveBeenCalledTimes(1);
    expect(markServerAvailable).not.toHaveBeenCalled();
  });
});
