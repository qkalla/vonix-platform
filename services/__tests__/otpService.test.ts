import {
  sendEmailOTP,
  sendOTP,
  verifyEmailOTP,
  verifyOTP,
} from "../otpService";
import {
  markServerAvailable,
  markServerUnavailable,
} from "../connectivity";
import {
  parsePartnerSession,
  persistPartnerSession,
} from "../partnerOnboarding";
jest.mock("@/config", () => ({
  API_BASE_URL: "https://api.vonix.test",
  getApiBaseUrl: jest.fn(() => "https://api.vonix.test"),
}));

jest.mock("@/services/connectivity", () => ({
  markServerAvailable: jest.fn(),
  markServerUnavailable: jest.fn(),
}));

jest.mock("@/services/partnerOnboarding", () => ({
  parsePartnerSession: jest.fn((value) => value),
  persistPartnerSession: jest.fn(async () => undefined),
}));

const context = {
  flow: "registration" as const,
  registrationId: "registration-12345678",
  challengeId: "challenge-12345678",
  role: "ride_driver" as const,
};

const responseFor = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe("partner OTP service", () => {
  it("sends a registration-bound resend request using E.164 phone formatting", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        responseFor(200, {
          challengeId: "next-challenge-123456",
          expiresAt: "2026-10-26T20:00:00.000Z",
        }),
      );

    await expect(
      sendOTP("374 99 123 456", "Vonix Business", context),
    ).resolves.toEqual({
      challengeId: "next-challenge-123456",
      expiresAt: "2026-10-26T20:00:00.000Z",
      provider: "delivery",
    });

    const [url, init] = fetchSpy.mock.calls[0] as [RequestInfo, RequestInit];
    expect(String(url)).toBe(
      "https://api.vonix.test/v1/partner/auth/registrations/phone/resend",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      registrationId: context.registrationId,
      challengeId: context.challengeId,
      phoneNumber: "+37499123456",
    });
    expect(new Headers(init.headers).get("X-Vonix-App-Variant")).toBe(
      "Vonix Business",
    );
  });

  it("verifies a six-digit code and persists the resulting partner session", async () => {
    const session = {
      accessToken: "access-token-12345678",
      refreshToken: "refresh-token-12345678",
      applicationId: "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
      verificationStatus: "pending",
    };
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor(201, session));

    await expect(
      verifyOTP("+37499123456", "123456", context),
    ).resolves.toEqual(session);
    expect(parsePartnerSession).toHaveBeenCalledWith(session, context.role);
    expect(persistPartnerSession).toHaveBeenCalledWith(
      session,
      context.role,
    );
    const [, init] = fetchSpy.mock.calls[0] as [RequestInfo, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      registrationId: context.registrationId,
      challengeId: context.challengeId,
      role: context.role,
      phoneNumber: "+37499123456",
      code: "123456",
    });
  });

  it("sends sign-in codes through the standalone OTP endpoint by default", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        responseFor(200, {
          challengeId: "login-challenge-123456",
          expiresAt: "2026-10-26T20:00:00.000Z",
        }),
      );

    await expect(sendOTP("+37499123456")).resolves.toMatchObject({
      challengeId: "login-challenge-123456",
    });
    const [url, init] = fetchSpy.mock.calls[0] as [RequestInfo, RequestInit];
    expect(String(url)).toBe("https://api.vonix.test/v1/partner/auth/otp/send");
    expect(JSON.parse(String(init.body))).toEqual({
      phoneNumber: "+37499123456",
      appVariant: "Vonix Business",
    });
  });

  it("requests email partner OTP sign-in and normalizes the email address", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor(200, {
        challengeId: "email-challenge-123456",
        expiresAt: "2026-10-26T20:00:00.000Z",
        developmentCode: "123456",
      }));

    await expect(
      sendEmailOTP(" Driver@Example.com ", "ride_driver"),
    ).resolves.toMatchObject({
      challengeId: "email-challenge-123456",
      developmentCode: "123456",
    });
    const [url, init] = fetchSpy.mock.calls[0] as [RequestInfo, RequestInit];
    expect(String(url)).toBe(
      "https://api.vonix.test/v1/partner/auth/otp/email/send",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      email: "driver@example.com",
      role: "ride_driver",
      appVariant: "Vonix Business",
    });
  });

  it("verifies email OTP sign-in and persists the partner session", async () => {
    const session = {
      accessToken: "access-token-12345678",
      refreshToken: "refresh-token-12345678",
      applicationId: "drv_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b51",
      verificationStatus: "pending",
    };
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(responseFor(200, session));

    await expect(
      verifyEmailOTP(
        "driver@example.com",
        "123456",
        "email-challenge-123456",
        "ride_driver",
      ),
    ).resolves.toEqual(session);
    expect(persistPartnerSession).toHaveBeenCalledWith(
      session,
      "ride_driver",
    );
    const [url, init] = fetchSpy.mock.calls[0] as [RequestInfo, RequestInit];
    expect(String(url)).toBe(
      "https://api.vonix.test/v1/partner/auth/otp/email/verify",
    );
    expect(JSON.parse(String(init.body))).toEqual({
      email: "driver@example.com",
      role: "ride_driver",
      appVariant: "Vonix Business",
      challengeId: "email-challenge-123456",
      code: "123456",
    });
  });

  it("rejects malformed codes before making a request", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");

    await expect(
      verifyOTP("+37499123456", "12ab", context),
    ).rejects.toThrow("Enter the six-digit verification code.");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("marks network failures as offline and reports a friendly error", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network down"));

    await expect(
      sendOTP("+37499123456", "Vonix Business", context),
    ).rejects.toThrow("The verification service is unreachable.");
    expect(markServerUnavailable).toHaveBeenCalled();
    expect(markServerAvailable).not.toHaveBeenCalled();
  });

  it("surfaces an invalid production API configuration instead of calling it a network failure", async () => {
    const config = jest.requireMock("@/config") as {
      getApiBaseUrl: jest.Mock;
    };
    config.getApiBaseUrl.mockImplementationOnce(() => {
      throw new Error("OTP service API must use HTTPS.");
    });
    const fetchSpy = jest.spyOn(globalThis, "fetch");

    await expect(sendOTP("+37499123456")).rejects.toThrow(
      "OTP service API must use HTTPS.",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(markServerUnavailable).not.toHaveBeenCalled();
  });
});
