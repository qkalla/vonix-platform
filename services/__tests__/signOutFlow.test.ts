import AsyncStorage from "@react-native-async-storage/async-storage";
import { api, clearApiAccessToken, getApiAccessToken, setApiSignedOutLock } from "../api";
import {
  clearSignedOutState,
  getAuthState,
  initAuthState,
  isExplicitlySignedOut,
  isPersistedSignedOut,
  markSignedIn,
  markSignedOut,
  refreshAuthState,
} from "../authState";
import { loginWithPassword } from "../emailAuth";
import { signOut } from "../logout";
import { savePendingIntent } from "../pendingIntent";
import { whenAppReady } from "../startup";
import { disconnectTrackingSocket, trackingSocket } from "../trackingSocket";
import { resolveWelcomeBackDraftResume } from "../welcomeBack";

jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  WS_BASE_URL: "wss://ws.vonix.test",
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    __store: store,
  };
});

jest.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: jest.fn(() => null),
  requireNativeModule: jest.fn(() => null),
  requireNativeView: jest.fn(() => null),
  requireNativeViewManager: jest.fn(() => null),
  createPermissionHook: () => () => ({ status: "undetermined", ask: () => Promise.resolve({ status: "granted" }) }),
}));

jest.mock("expo-linking", () => ({
  Linking: {
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    openURL: jest.fn(() => Promise.resolve(true)),
    canOpenURL: jest.fn(() => Promise.resolve(true)),
    getInitialURL: jest.fn(() => Promise.resolve(null)),
    select: jest.fn(() => Promise.resolve(null)),
  },
  createURL: jest.fn((path) => path),
}));

jest.mock("expo-glass-effect", () => {
  const { View } = require("react-native");
  return {
    __esModule: true,
    GlassView: View,
    default: View,
    isLiquidGlassAvailable: () => false,
    useGlassEffect: () => ({}),
  };
});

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

jest.mock("expo-file-system", () => ({
  Paths: { document: "/tmp" },
  File: class {
    exists = false;
    async text() {
      return "en";
    }
  },
}));

const VALID_TOKEN = "valid-access-token-abcdefghijklmnopqrstuvwxyz";
const ALT_TOKEN = "second-user-token-abcdefghijklmnopqrstuvwxyz";

function secureStoreMap(): Map<string, string> {
  return (
    jest.requireMock("expo-secure-store") as {
      __store: Map<string, string>;
    }
  ).__store;
}

const responseFor = (url: string, status: number, body?: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    url,
    json: async () => body,
  }) as Response;

beforeEach(async () => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  secureStoreMap().clear();
  await AsyncStorage.clear();
  setApiSignedOutLock(false);
  await clearSignedOutState();
  await clearApiAccessToken();
  markSignedOut();
});

describe("atomic hard signOut lifecycle and Welcome back gating", () => {
  it("wipes tokens, Keychain/AsyncStorage drafts, disconnects socket, and blocks late /auth/me races", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    let resolveInFlightMe!: (res: Response) => void;

    let meCalls = 0;
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return responseFor(url, 200, {
          accessToken: VALID_TOKEN,
          tokenType: "Bearer",
          expiresIn: 900,
        });
      }
      if (url.includes("/auth/logout")) {
        return responseFor(url, 200, { ok: true });
      }
      if (url.includes("/auth/me")) {
        meCalls += 1;
        if (meCalls === 1) {
          return responseFor(url, 200, {
            user: { id: "user-1" },
            guest: false,
          });
        }
        return new Promise<Response>((resolve) => {
          resolveInFlightMe = resolve;
        });
      }
      if (url.includes("/auth/refresh")) {
        return responseFor(url, 200, {
          accessToken: VALID_TOKEN,
        });
      }
      return responseFor(url, 404, {});
    });

    await loginWithPassword("user@vonix.am", "CorrectHorseBattery1");

    // Seed drafts, Keychain items, pending intent, and active rides
    secureStoreMap().set("vonix.api.refreshToken", "refresh-token-1234567890");
    secureStoreMap().set("vonix.passenger.profile", JSON.stringify({ name: "Aram" }));
    await AsyncStorage.setItem(
      "vonix.food.draftBaskets.v1",
      JSON.stringify([{ id: "basket-1", itemCount: 2 }]),
    );
    await AsyncStorage.setItem(
      "vonix.passenger.activeRides.v1",
      JSON.stringify([{ id: "ride-1" }]),
    );
    await AsyncStorage.setItem("vonix.passenger.activeTrip", JSON.stringify({ id: "trip-1" }));
    await savePendingIntent({
      type: "ride",
      returnTo: "/booking",
      userId: "user-1",
    });

    const disconnectSpy = jest.spyOn(trackingSocket, "disconnectAndClear");

    // Start an in-flight /auth/me hydration that hasn't settled yet
    const inFlightRefresh = refreshAuthState();
    await new Promise((r) => setTimeout(r, 0));

    // Sign out atomically before /auth/me returns
    await signOut();

    // Now resolve the stale in-flight /auth/me with user-1 payload
    resolveInFlightMe(
      responseFor("https://api.vonix.test/auth/me", 200, {
        user: { id: "user-1" },
        guest: false,
      }),
    );
    const settledState = await inFlightRefresh;

    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(settledState).toEqual({
      status: "signedOut",
      isGuest: true,
      deactivated: false,
    });
    expect(getAuthState()).toEqual({
      status: "signedOut",
      isGuest: true,
      deactivated: false,
    });
    expect(isExplicitlySignedOut()).toBe(true);
    expect(await isPersistedSignedOut()).toBe(true);
    expect(await getApiAccessToken()).toBeNull();

    expect(secureStoreMap().get("vonix.api.accessToken")).toBeUndefined();
    expect(secureStoreMap().get("vonix.api.refreshToken")).toBeUndefined();
    expect(secureStoreMap().get("vonix.passenger.profile")).toBeUndefined();
    expect(await AsyncStorage.getItem("vonix.food.draftBaskets.v1")).toBeNull();
    expect(await AsyncStorage.getItem("vonix.passenger.activeRides.v1")).toBeNull();
    expect(await AsyncStorage.getItem("vonix.passenger.activeTrip")).toBeNull();
    expect(await AsyncStorage.getItem("vonix.pendingIntent.v1")).toBeNull();

    // Subsequent API call while signed out must never trigger /auth/refresh
    const fetchCallsBeforeOrders = fetchSpy.mock.calls.length;
    await expect(api.get("/orders")).rejects.toBeTruthy();
    const callsSince = fetchSpy.mock.calls
      .slice(fetchCallsBeforeOrders)
      .map(([u]) => String(u));
    expect(callsSince.some((u) => u.includes("/auth/refresh"))).toBe(false);
  });

  it("stays strictly unauthenticated across startup, sign-in flow entry, and Keychain remnants", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      responseFor("https://api.vonix.test/auth/me", 200, {
        user: { id: "user-1" },
        guest: false,
      }),
    );

    await signOut();
    fetchSpy.mockClear();

    // Simulate an OS Keychain sync / stale token reappearing without explicit sign-in
    secureStoreMap().set("vonix.api.accessToken", VALID_TOKEN);

    await whenAppReady();
    await initAuthState();
    const afterRefresh = await refreshAuthState();

    expect(afterRefresh).toEqual({
      status: "signedOut",
      isGuest: true,
      deactivated: false,
    });
    expect(getAuthState().status).toBe("signedOut");
    expect(isExplicitlySignedOut()).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    disconnectTrackingSocket();
  });

  it("only triggers Welcome back banner + draft resume on explicit login matching userId", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/login")) {
        return responseFor(url, 200, {
          accessToken: ALT_TOKEN,
          tokenType: "Bearer",
          expiresIn: 900,
        });
      }
      if (url.includes("/auth/me")) {
        return responseFor(url, 200, {
          user: { id: "user-B" },
          guest: false,
        });
      }
      return responseFor(url, 404, {});
    });

    // 1. Logged out or guest state never resumes or shows banner
    await savePendingIntent({
      type: "ride",
      returnTo: "/booking",
      userId: "user-A",
    });
    expect(
      await resolveWelcomeBackDraftResume({
        auth: { status: "signedOut", isGuest: true, deactivated: false },
      }),
    ).toEqual({ showBanner: false, returnTo: null });

    // 2. Passive signedIn state WITHOUT explicit login does not show Welcome back
    markSignedOut();
    expect(
      await resolveWelcomeBackDraftResume({
        auth: { status: "signedIn", isGuest: false, deactivated: false },
      }),
    ).toEqual({ showBanner: false, returnTo: null });

    // 3. Explicit sign-in as user-B must NOT resume user-A's pending draft
    await loginWithPassword("b@vonix.am", "Password12345");
    await refreshAuthState();
    expect(
      await resolveWelcomeBackDraftResume({
        auth: getAuthState(),
      }),
    ).toEqual({ showBanner: false, returnTo: null });
    expect(await AsyncStorage.getItem("vonix.pendingIntent.v1")).toBeNull();

    // 4. Explicit login for user-B WITH user-B's pending intent shows banner once, then consumes
    await savePendingIntent({
      type: "ride",
      returnTo: "/booking",
      userId: "user-B",
    });
    markSignedIn("user-B");
    expect(
      await resolveWelcomeBackDraftResume({
        auth: getAuthState(),
      }),
    ).toEqual({ showBanner: true, returnTo: "/booking" });

    // Consumed: second check stays false
    expect(
      await resolveWelcomeBackDraftResume({
        auth: getAuthState(),
      }),
    ).toEqual({ showBanner: false, returnTo: null });
  });
});
