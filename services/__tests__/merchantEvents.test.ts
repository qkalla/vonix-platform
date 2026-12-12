jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));

jest.mock("@/services/api", () => {
  const actual = jest.requireActual("@/services/api");
  return { ...actual, getApiAccessToken: jest.fn() };
});

import { fetch as expoFetch } from "expo/fetch";
import { ApiError, getApiAccessToken } from "@/services/api";
import { streamMerchantEvents } from "@/services/merchantEvents";
import { isPermanentStreamFailure } from "@/hooks/useMerchantOrderEvents";

const mockedFetch = expoFetch as jest.Mock;
const mockedToken = getApiAccessToken as jest.Mock;

function response(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    body: null,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as unknown as Response;
}

describe("merchant event stream auth handling", () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedToken.mockReset();
  });

  it("fails fast with 401 when there is no access token", async () => {
    mockedToken.mockResolvedValue(null);
    await expect(
      streamMerchantEvents(() => undefined, new AbortController().signal),
    ).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("exposes the HTTP status and code for a 403 merchant-role denial", async () => {
    mockedToken.mockResolvedValue("token");
    mockedFetch.mockResolvedValue(
      response(403, { error: { code: "FORBIDDEN" } }),
    );
    const error = await streamMerchantEvents(
      () => undefined,
      new AbortController().signal,
    ).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("classifies 401/403/404 as terminal and 5xx as retryable", () => {
    expect(isPermanentStreamFailure(new ApiError("forbidden", 403))).toBe(true);
    expect(isPermanentStreamFailure(new ApiError("unauthorized", 401))).toBe(true);
    expect(isPermanentStreamFailure(new ApiError("missing", 404))).toBe(true);
    expect(isPermanentStreamFailure(new ApiError("timeout", 408))).toBe(false);
    expect(isPermanentStreamFailure(new ApiError("limited", 429))).toBe(false);
    expect(isPermanentStreamFailure(new ApiError("server", 500))).toBe(false);
    expect(isPermanentStreamFailure(new Error("network"))).toBe(false);
  });
});
