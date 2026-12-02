import { api, setApiAccessToken } from "../api";
import { sendWhatsAppOtp, verifyWhatsAppOtp } from "../whatsappOtp";

jest.mock("../api", () => ({
  api: {
    post: jest.fn(),
  },
  setApiAccessToken: jest.fn(),
  bumpSessionEpoch: jest.fn(),
}));

jest.mock("../authState", () => ({
  markSignedIn: jest.fn(),
  refreshAuthState: jest.fn(async () => undefined),
}));

afterEach(() => {
  jest.clearAllMocks();
});

describe("WhatsApp OTP service", () => {
  it("sends a normalized phone number and the selected app source", async () => {
    jest.mocked(api.post).mockResolvedValue({
      success: true,
      cooldown: 60,
      message: "OTP sent via WhatsApp",
    });

    await expect(
      sendWhatsAppOtp("+374 99 123 456", "vonix"),
    ).resolves.toEqual({
      success: true,
      cooldown: 60,
      message: "OTP sent via WhatsApp",
    });
    expect(api.post).toHaveBeenCalledWith(
      "/auth/whatsapp/send-otp",
      { phoneNumber: "+37499123456", appSource: "vonix" },
      { authenticated: false },
    );
  });

  it("verifies and securely stores the returned bearer access token", async () => {
    jest.mocked(api.post).mockResolvedValue({
      success: true,
      accessToken: "a-valid-access-token-123456",
      tokenType: "Bearer",
      expiresIn: 900,
      appSource: "business",
    });

    await expect(
      verifyWhatsAppOtp("+374 99 123 456", "123456"),
    ).resolves.toEqual({
      accessToken: "a-valid-access-token-123456",
      tokenType: "Bearer",
      expiresIn: 900,
      appSource: "business",
    });
    expect(api.post).toHaveBeenCalledWith(
      "/auth/whatsapp/verify-otp",
      { phoneNumber: "+37499123456", code: "123456" },
      { authenticated: false },
    );
    expect(setApiAccessToken).toHaveBeenCalledWith(
      "a-valid-access-token-123456",
    );
  });

  it("rejects malformed verification codes before making a request", async () => {
    await expect(
      verifyWhatsAppOtp("+37499123456", "123"),
    ).rejects.toThrow("Enter the six-digit verification code.");
    expect(api.post).not.toHaveBeenCalled();
  });
});
