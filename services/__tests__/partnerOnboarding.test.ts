import { beginPartnerRegistration } from "../partnerOnboarding";

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock("expo-secure-store", () => ({
  setItemAsync: jest.fn(async () => undefined),
  getItemAsync: jest.fn(async () => null),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock("@/services/connectivity", () => ({
  markServerAvailable: jest.fn(),
  markServerUnavailable: jest.fn(),
}));

jest.mock("@/config", () => ({
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/driverApi", () => ({
  persistDriverSessionTokens: jest.fn(async () => undefined),
}));

describe("partner registration challenge parsing", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("accepts backend-delivered phone challenges returned by the registration API", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        registrationId: "registration-12345678",
        phoneChallenge: {
          challengeId: "challenge-12345678",
          expiresAt: "2026-10-27T18:00:00.000Z",
          provider: "delivery",
        },
      }),
    } as Response);

    await expect(
      beginPartnerRegistration({
        role: "ride_driver",
        firstName: "Test",
        lastName: "Driver",
        birthDate: "1990-01-01",
        phoneNumber: "+37499123456",
        email: "driver@example.com",
        password: "A-long-unique-password-123",
        agreementAccepted: true,
      }),
    ).resolves.toMatchObject({
      registrationId: "registration-12345678",
      phoneChallenge: {
        challengeId: "challenge-12345678",
        provider: "delivery",
      },
    });
  });

});
