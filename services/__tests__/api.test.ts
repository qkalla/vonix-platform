import { api, getApiAccessToken, setApiAccessToken } from "../api";
import {
  assertServerAvailable,
  checkServerConnection,
  markServerAvailable,
  markServerUnavailable,
  ServerUnavailableError,
} from "../connectivity";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock(
  "@react-native-async-storage/async-storage",
  () =>
    jest.requireActual(
      "@react-native-async-storage/async-storage/jest/async-storage-mock",
    ),
);

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

const responseFor = (
  url: string,
  status: number,
  body?: unknown,
): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    url,
    json: async () => body,
  }) as Response;

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  markServerAvailable();
});

describe("central API client", () => {
  it("updates the connection state from server health checks", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    fetchSpy
      .mockResolvedValueOnce(responseFor("https://api.vonix.test/health/live", 503))
      .mockResolvedValueOnce(responseFor("https://api.vonix.test/health/live", 503))
      .mockResolvedValueOnce(responseFor("https://api.vonix.test/health/live", 200));

    // A single failed probe must not flip the app to offline — cold starts and
    // transient timeouts get a grace window via the failure threshold.
    await expect(checkServerConnection()).resolves.not.toBe("offline");
    await expect(checkServerConnection()).resolves.toBe("offline");
    expect(() => assertServerAvailable()).toThrow(ServerUnavailableError);
    await expect(checkServerConnection()).resolves.toBe("online");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("blocks server-backed requests while the server is known to be offline", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    markServerUnavailable();
    markServerUnavailable();

    await expect(
      api.get("/orders", { authenticated: false }),
    ).rejects.toBeInstanceOf(ServerUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("marks the connection offline only after consecutive request failures", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network down"));

    await expect(
      api.get("/orders", { authenticated: false }),
    ).rejects.toThrow("Network down");
    expect(() => assertServerAvailable()).not.toThrow();

    await expect(
      api.get("/orders", { authenticated: false }),
    ).rejects.toThrow("Network down");
    expect(() => assertServerAvailable()).toThrow(ServerUnavailableError);
  });

  it("falls back from /v1 to /api/v1 when the primary route is missing", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        return url === "https://api.vonix.test/v1/orders"
          ? responseFor(url, 404)
          : responseFor(url, 200, { orders: [] });
      });

    await expect(
      api.get<{ orders: unknown[] }>("/orders", { authenticated: false }),
    ).resolves.toEqual({ orders: [] });
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toEqual([
      "https://api.vonix.test/v1/orders",
      "https://api.vonix.test/api/v1/orders",
    ]);
  });

  it("retries transient GET failures with a bounded delay", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        responseFor("https://api.vonix.test/v1/orders", 503, {
          message: "Temporarily unavailable",
        }),
      )
      .mockResolvedValueOnce(
        responseFor("https://api.vonix.test/v1/orders", 200, { orders: [] }),
      );

    await expect(
      api.get<{ orders: unknown[] }>("/orders", { authenticated: false }),
    ).resolves.toEqual({ orders: [] });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("does not automatically retry state-changing POST requests", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        responseFor("https://api.vonix.test/v1/requests", 503, {
          message: "Temporarily unavailable",
        }),
      );

    await expect(
      api.post("/requests", { quoteId: "quote-1" }, { authenticated: false }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("refreshes once after 401 and retries with the rotated bearer token", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      getItemAsync: jest.Mock;
      setItemAsync: jest.Mock;
    };
    secureStore.getItemAsync.mockResolvedValue("old-access-token-123456");
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/v1/auth/refresh")) {
          return responseFor(url, 200, {
            accessToken: "fresh-access-token-123456",
          });
        }
        const headers = new Headers(init?.headers);
        return headers.get("Authorization") ===
          "Bearer fresh-access-token-123456"
          ? responseFor(url, 200, { order: { id: "order-1" } })
          : responseFor(url, 401, { message: "Unauthorized" });
      });

    await expect(api.get("/orders/order-1")).resolves.toEqual({
      order: { id: "order-1" },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(
      new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("Authorization"),
    ).not.toBeNull();
    expect(
      new Headers(fetchSpy.mock.calls[1]?.[1]?.headers).get("Authorization"),
    ).toBeNull();
    expect(fetchSpy.mock.calls[1]?.[1]?.credentials).toBe("include");
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      "vonix.api.accessToken",
      "fresh-access-token-123456",
    );
  });

  it("refreshes and retries background GETs after a stale-token 403", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      getItemAsync: jest.Mock;
      setItemAsync: jest.Mock;
    };
    secureStore.getItemAsync.mockResolvedValue("old-access-token-123456");
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith("/v1/auth/refresh")) {
          return responseFor(url, 200, {
            accessToken: "fresh-access-token-123456",
          });
        }
        const authorization = new Headers(init?.headers).get("Authorization");
        return authorization === "Bearer fresh-access-token-123456"
          ? responseFor(url, 200, { dashboard: true })
          : responseFor(url, 403, { code: "STALE_SESSION" });
      });

    await expect(api.get("/driver/dashboard")).resolves.toEqual({
      dashboard: true,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(
      new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("Authorization"),
    ).not.toBeNull();
    expect(
      new Headers(fetchSpy.mock.calls[2]?.[1]?.headers).get("Authorization"),
    ).not.toBeNull();
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      "vonix.api.accessToken",
      "fresh-access-token-123456",
    );
  });

  it("does not automatically replay state-changing requests after a 403", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        responseFor("https://api.vonix.test/v1/orders", 403, {
          code: "FORBIDDEN",
          message: "Not permitted.",
        }),
      );

    await expect(api.post("/orders", { fareAmd: 1_000 })).rejects.toMatchObject({
      status: 403,
      code: "FORBIDDEN",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("stores API access tokens in SecureStore", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      setItemAsync: jest.Mock;
    };
    await setApiAccessToken("backend-access-token-123456");
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      "vonix.api.accessToken",
      "backend-access-token-123456",
    );
  });

  it("clears the session and returns an explicit auth error when the refreshed token is rejected", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      getItemAsync: jest.Mock;
      setItemAsync: jest.Mock;
      deleteItemAsync: jest.Mock;
    };
    secureStore.getItemAsync.mockResolvedValue("old-access-token-123456");
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith("/v1/auth/refresh")) {
          return responseFor(url, 200, {
            accessToken: "fresh-access-token-123456",
          });
        }
        return responseFor(url, 401, { message: "Unauthorized" });
      });

    await expect(api.get("/account")).rejects.toMatchObject({
      message: "Session expired. Sign in again.",
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(secureStore.deleteItemAsync).toHaveBeenCalledWith(
      "vonix.api.accessToken",
    );
  });

  it("reports Keychain entitlement failures without exposing native stack details", async () => {
    const secureStore = jest.requireMock("expo-secure-store") as {
      getItemAsync: jest.Mock;
    };
    secureStore.getItemAsync.mockRejectedValue(
      new Error(
        "FunctionCallException: KeyChainException: A required entitlement isn't present.",
      ),
    );

    await expect(getApiAccessToken()).rejects.toThrow(
      "Secure credential storage is unavailable because this iOS build is missing its Keychain access entitlement.",
    );
  });
});
