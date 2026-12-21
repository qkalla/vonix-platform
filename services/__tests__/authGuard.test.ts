import { api } from "@/services/api";
import {
  getAuthState,
  refreshAuthState,
} from "@/services/authState";
import { savePendingIntent } from "@/services/pendingIntent";
import {
  AuthRequiredError,
  dismissAuthGuard,
  getPendingGuardRequest,
  requireSignIn,
  subscribeAuthGuard,
} from "@/services/authGuard";
import { createBooking } from "@/services/vonixApi";

jest.mock("@/services/api", () => ({
  ApiError: class ApiError extends Error {},
  api: { get: jest.fn(), post: jest.fn() },
  clearApiAccessToken: jest.fn(),
  getApiAccessToken: jest.fn(),
  setApiAccessToken: jest.fn(),
  registerGuestSessionRecovery: jest.fn(),
}));

jest.mock("@/services/authState", () => ({
  getAuthState: jest.fn(),
  refreshAuthState: jest.fn(),
}));

jest.mock("@/services/pendingIntent", () => ({
  savePendingIntent: jest.fn(),
}));

const mockedGetAuthState = jest.mocked(getAuthState);
const mockedRefreshAuthState = jest.mocked(refreshAuthState);
const mockedSavePendingIntent = jest.mocked(savePendingIntent);
const mockedPost = jest.mocked(api.post);

const prevNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  process.env.NODE_ENV = "development";
  jest.clearAllMocks();
  dismissAuthGuard();
  mockedGetAuthState.mockReturnValue({
    status: "signedOut",
    user: null,
    isGuest: false,
  } as never);
  mockedRefreshAuthState.mockResolvedValue({
    status: "signedOut",
    user: null,
    isGuest: false,
  } as never);
});

afterEach(() => {
  process.env.NODE_ENV = prevNodeEnv;
  dismissAuthGuard();
});

describe("requireSignIn guest gate", () => {
  it("blocks a signed-out user, saves the pending intent, and notifies listeners", async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeAuthGuard(listener);

    const allowed = await requireSignIn({
      type: "ride",
      returnTo: "/ride-selection",
      context: "Republic Square",
    });

    expect(allowed).toBe(false);
    expect(listener).toHaveBeenCalledWith({
      type: "ride",
      returnTo: "/ride-selection",
      context: "Republic Square",
    });
    expect(mockedSavePendingIntent).toHaveBeenCalledWith({
      type: "ride",
      returnTo: "/ride-selection",
      context: "Republic Square",
    });
    expect(getPendingGuardRequest()?.type).toBe("ride");
    unsubscribe();
  });

  it("allows a signed-in user without notifying listeners", async () => {
    mockedGetAuthState.mockReturnValue({
      status: "signedIn",
      user: { id: "u1" },
      isGuest: false,
    } as never);
    const listener = jest.fn();
    const unsubscribe = subscribeAuthGuard(listener);

    await expect(
      requireSignIn({ type: "ride", returnTo: "/ride-selection" }),
    ).resolves.toBe(true);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("keeps guest tokens signed out and blocks createBooking before any API call", async () => {
    // Guest session tokens hydrate as signedOut with isGuest — never signedIn.
    mockedGetAuthState.mockReturnValue({
      status: "signedOut",
      user: null,
      isGuest: true,
    } as never);

    await expect(
      createBooking({
        service: "taxi",
        origin: {
          location: { lat: 40.18, lng: 44.5 },
          description: "Pickup",
        },
        destination: {
          location: { lat: 40.19, lng: 44.51 },
          description: "Dropoff",
        },
        quoteId: "quote-1",
        paymentMethod: "cash",
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);

    expect(mockedPost).not.toHaveBeenCalled();
    expect(mockedGetAuthState).toHaveBeenCalled();
  });

  it("blocks cargo and moped bookings for signed-out users before any API call", async () => {
    mockedGetAuthState.mockReturnValue({
      status: "signedOut",
      user: null,
      isGuest: true,
    } as never);

    const base = {
      origin: {
        location: { lat: 40.18, lng: 44.5 },
        description: "Pickup",
      },
      destination: {
        location: { lat: 40.19, lng: 44.51 },
        description: "Dropoff",
      },
      quoteId: "quote-1",
      paymentMethod: "cash" as const,
    };

    await expect(
      createBooking({
        ...base,
        service: "cargo",
        deliveryDetails: {
          service: "cargo",
          vehicleClass: "small_van",
          movers: 1,
          packingMaterials: false,
          addOnFareAmd: 2500,
          contactName: "Anna",
          contactPhone: "+37499123456",
          scope: "inCity",
          floor: "",
          entrance: "",
          freightElevator: false,
        },
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);

    await expect(
      createBooking({
        ...base,
        service: "moped",
        deliveryDetails: {
          service: "moped",
          packageType: "envelope",
          recipientName: "Anna",
          recipientPhone: "+37499123456",
          apartment: "",
          doorToDoor: true,
        },
      }),
    ).rejects.toBeInstanceOf(AuthRequiredError);

    expect(mockedPost).not.toHaveBeenCalled();
  });
});
