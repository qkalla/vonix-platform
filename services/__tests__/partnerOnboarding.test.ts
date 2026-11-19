import {
  beginPartnerRegistration,
  PartnerOnboardingApiError,
  signInPartnerDemo,
} from "../partnerOnboarding";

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

  it("requests and persists a server-authenticated live demo session", async () => {
    const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        accessToken: "server-issued-access-token-123",
        refreshToken: "server-issued-refresh-token-123",
        applicationId: "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
        accountId: "VNX-ABCDE",
        verificationStatus: "approved",
      }),
    } as Response);

    await expect(signInPartnerDemo("ride_driver")).resolves.toMatchObject({
      accessToken: "server-issued-access-token-123",
      applicationId: "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
      verificationStatus: "approved",
    });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.vonix.test/v1/partner/auth/demo-session",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ role: "ride_driver" }),
      }),
    );
  });

  it("rejects stale CUID or role-mismatched partner application IDs", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        accessToken: "server-issued-access-token-123",
        refreshToken: "server-issued-refresh-token-123",
        applicationId: "mrt_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
        accountId: "VNX-ABCDE",
        verificationStatus: "approved",
      }),
    } as Response);

    await expect(signInPartnerDemo("ride_driver")).rejects.toThrow(
      "Onboarding API returned an invalid partner session.",
    );
  });

  it("preserves structured demo sign-in error status and code", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        error: {
          code: "DEMO_ACCOUNT_UNAVAILABLE",
          message: "Seed the development demo accounts and try again.",
        },
      }),
    } as Response);

    await expect(signInPartnerDemo("ride_driver")).rejects.toMatchObject<
      Partial<PartnerOnboardingApiError>
    >({
      name: "PartnerOnboardingApiError",
      status: 503,
      code: "DEMO_ACCOUNT_UNAVAILABLE",
      message: "Seed the development demo accounts and try again.",
    });
  });
});
