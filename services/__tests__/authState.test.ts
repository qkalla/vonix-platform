import { loginWithPassword } from "../emailAuth";
import {
  getAuthState,
  markSignedOut,
  noteGuestSessionToken,
  refreshAuthState,
} from "../authState";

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

jest.mock("expo-secure-store", () => {
  let stored: string | null = null;
  return {
    getItemAsync: jest.fn(async (key: string) =>
      key === "vonix.api.accessToken" ? stored : null,
    ),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      if (key === "vonix.api.accessToken") stored = value;
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      if (key === "vonix.api.accessToken") stored = null;
    }),
    __setStored: (value: string | null) => {
      stored = value;
    },
  };
});

function secureStoreMock() {
  return jest.requireMock("expo-secure-store") as {
    getItemAsync: jest.Mock;
    setItemAsync: jest.Mock;
    deleteItemAsync: jest.Mock;
    __setStored: (value: string | null) => void;
  };
}

const responseFor = (url: string, status: number, body?: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    url,
    json: async () => body,
  }) as Response;

const VALID_TOKEN = "a".repeat(48);

function mockFetch(meBody: unknown) {
  return jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/auth/login")) {
      return responseFor(url, 200, {
        accessToken: VALID_TOKEN,
        tokenType: "Bearer",
        expiresIn: 900,
      });
    }
    if (url.includes("/auth/me")) {
      return responseFor(url, 200, meBody);
    }
    return responseFor(url, 404, { error: { code: "NOT_FOUND" } });
  });
}

beforeEach(() => {
  markSignedOut();
  secureStoreMock().__setStored(null);
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("post-login auth state", () => {
  it("email/password login stores the token and flips authState to signedIn", async () => {
    mockFetch({
      user: {
        id: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50",
        firstName: "Ada",
        email: "ada@example.com",
        isGuest: false,
      },
    });

    const session = await loginWithPassword("ada@example.com", "correct-horse");

    expect(session.accessToken).toBe(VALID_TOKEN);
    expect(secureStoreMock().setItemAsync).toHaveBeenCalledWith(
      expect.any(String),
      VALID_TOKEN,
    );
    // Account tab + Orders tab key off this state: signedIn renders the full
    // profile instead of "Sign in or create account".
    expect(getAuthState()).toEqual({
      status: "signedIn",
      isGuest: false,
      deactivated: false,
    });
  });

  it("treats a backend that omits isGuest as a registered user", async () => {
    // Regression: pre-Part-A backends do not return user.isGuest. Missing
    // field must NOT be read as guest, or every login looks signed-out.
    mockFetch({
      user: {
        id: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50",
        firstName: "Ada",
        email: "ada@example.com",
      },
    });

    await loginWithPassword("ada@example.com", "correct-horse");

    expect(getAuthState().status).toBe("signedIn");
    expect(getAuthState().isGuest).toBe(false);
  });

  it("keeps guests signed out after refreshAuthState", async () => {
    secureStoreMock().__setStored(VALID_TOKEN);
    mockFetch({
      user: {
        id: "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50",
        isGuest: true,
      },
    });

    await refreshAuthState();

    expect(getAuthState().status).toBe("signedOut");
    expect(getAuthState().isGuest).toBe(true);
  });

  it("noteGuestSessionToken keeps guests signed out and flags the cache", async () => {
    // Regression: fetching a fare quote mints a guest token via
    // /auth/guest. That must NEVER promote authState to signedIn or the
    // account tab shows a phantom "Vonix member" profile.
    await noteGuestSessionToken();

    expect(getAuthState()).toEqual({
      status: "signedOut",
      isGuest: true,
      deactivated: false,
    });
  });

  it("stays signed in when /auth/me fails transiently after login", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return responseFor(url, 200, {
          accessToken: VALID_TOKEN,
          tokenType: "Bearer",
          expiresIn: 900,
        });
      }
      if (url.includes("/auth/me")) {
        return responseFor(url, 503, { error: { code: "UNAVAILABLE" } });
      }
      return responseFor(url, 404, {});
    });

    await loginWithPassword("ada@example.com", "correct-horse");

    expect(getAuthState().status).toBe("signedIn");
  });
});
