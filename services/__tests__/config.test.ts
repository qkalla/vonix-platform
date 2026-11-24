import {
  resolveDeviceLocalhost,
  resolveReleaseEndpoint,
} from "@/config";

describe("development API host resolution", () => {
  it("replaces loopback with the Expo host for physical devices", () => {
    expect(
      resolveDeviceLocalhost(
        "http://localhost:4000/v1",
        "192.168.1.24:8081",
        true,
      ),
    ).toBe("http://192.168.1.24:4000/v1");
  });

  describe("Release endpoint selection", () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("uses the production API instead of a private-LAN HTTP endpoint", () => {
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      expect(
        resolveReleaseEndpoint(
          "http://192.168.100.58/v1",
          "https://vonix-platform.onrender.com",
          "https:",
          "API",
        ),
      ).toBe("https://vonix-platform.onrender.com");
      expect(console.warn).toHaveBeenCalledTimes(1);
    });

    it("uses the production WebSocket instead of a private-LAN socket", () => {
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      expect(
        resolveReleaseEndpoint(
          "ws://192.168.100.58",
          "wss://vonix-platform.onrender.com",
          "wss:",
          "WebSocket",
        ),
      ).toBe("wss://vonix-platform.onrender.com");
      expect(console.warn).toHaveBeenCalledTimes(1);
    });

    it("preserves explicit secure production endpoints", () => {
      expect(
        resolveReleaseEndpoint(
          "https://api.vonix.am/v1",
          "https://vonix-platform.onrender.com",
          "https:",
          "API",
        ),
      ).toBe("https://api.vonix.am/v1");
      expect(
        resolveReleaseEndpoint(
          "wss://ws.vonix.am",
          "wss://vonix-platform.onrender.com",
          "wss:",
          "WebSocket",
        ),
      ).toBe("wss://ws.vonix.am");
    });
  });

  it("preserves loopback when the Expo host is localhost", () => {
    expect(
      resolveDeviceLocalhost("http://localhost:4000", "localhost:8081", true),
    ).toBe("http://localhost:4000");
  });

  it("does not rewrite configured hosts or production URLs", () => {
    expect(
      resolveDeviceLocalhost(
        "https://api.vonix.am/v1",
        "192.168.1.24:8081",
        true,
      ),
    ).toBe("https://api.vonix.am/v1");
    expect(
      resolveDeviceLocalhost(
        "http://localhost:4000",
        "192.168.1.24:8081",
        false,
      ),
    ).toBe("http://localhost:4000");
  });
});
