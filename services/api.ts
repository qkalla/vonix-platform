import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import "react-native-get-random-values";
import { API_BASE_URL } from "@/config";
import {
  createAttestationToken,
  hmacSha256Hex,
  sha256Bytes,
  sha256Hex,
} from "@/services/deviceAttestation";
import {
  assertServerAvailable,
  markServerAvailable,
  markServerUnavailable,
} from "@/services/connectivity";
import { emitAccountEvent } from "@/services/accountEvents";
import { getDeviceHeaders } from "@/services/deviceHeaders";

const ACCESS_TOKEN_KEY = "vonix.api.accessToken";
const REFRESH_TOKEN_KEY = "vonix.api.refreshToken";
const INSTALL_ID_KEY = "vonix.api.installId";
const INSTALL_ID_HEADER = "X-Vonix-Install-Id";

let installIdPromise: Promise<string> | null = null;

function createInstallId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

async function getInstallId(): Promise<string> {
  if (!installIdPromise) {
    installIdPromise = (async () => {
      try {
        const existing = await AsyncStorage.getItem(INSTALL_ID_KEY);
        if (existing) return existing;
        const created = createInstallId();
        await AsyncStorage.setItem(INSTALL_ID_KEY, created);
        return created;
      } catch (cause) {
        throw cause instanceof Error
          ? cause
          : new Error("App installation storage is unavailable.", { cause });
      }
    })().catch((error: unknown) => {
      installIdPromise = null;
      throw error;
    });
  }
  return installIdPromise;
}

export function getApiInstallId(): Promise<string> {
  return getInstallId();
}

export async function getMobileClientHeaders(): Promise<Record<string, string>> {
  const installId = await getInstallId();
  const attestation = await createAttestationToken(installId);
  return {
    [INSTALL_ID_HEADER]: installId,
    "X-Vonix-Mobile-Client": "vonix-app",
    [attestation.header]: attestation.value,
  };
}

/**
 * HMAC-SHA256 request signature matching backend requestSecurity.ts:
 *   sig = HMAC_SHA256(sha256("vonix-req-sig:v1:" + installId),
 *                     "{ts}.{nonce}.{METHOD}.{path}.{sha256(body)}")
 * `path` must be the exact URL path the server sees (e.g. "/v1/orders/...").
 */
export async function getRequestSignatureHeaders(
  method: string,
  path: string,
  body: string,
): Promise<Record<string, string>> {
  const installId = await getInstallId();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonceBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(nonceBytes);
  const nonce = Array.from(nonceBytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const bodyHash = sha256Hex(body);
  const payload = `${timestamp}.${nonce}.${method.toUpperCase()}.${path}.${bodyHash}`;
  const key = sha256Bytes(
    new TextEncoder().encode(`vonix-req-sig:v1:${installId}`),
  );
  return {
    "X-Vonix-Timestamp": timestamp,
    "X-Vonix-Nonce": nonce,
    "X-Vonix-Signature": hmacSha256Hex(key, payload),
  };
}

type ApiRequestOptions = Omit<RequestInit, "body" | "credentials"> & {
  body?: unknown;
  authenticated?: boolean;
  retryOnUnauthorized?: boolean;
  /** Total budget for the request including read retries. Defaults to 20 s. */
  timeoutMs?: number;
  /** Internal: set on the challenge-verify call itself to avoid recursion. */
  skipAccessChallenge?: boolean;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class SessionEpochError extends Error {
  constructor() {
    super("The session changed while the request was in flight.");
    this.name = "SessionEpochError";
  }
}

let sessionEpoch = 0;
let signedOutLock = false;
let blockKeychainToken = false;
let refreshInFlight: Promise<string> | null = null;
let refreshAbortController: AbortController | null = null;
const inflightControllers = new Set<AbortController>();

export function getSessionEpoch(): number {
  return sessionEpoch;
}

export function bumpSessionEpoch(): void {
  sessionEpoch += 1;
  refreshInFlight = null;
  if (refreshAbortController) {
    refreshAbortController.abort(new SessionEpochError());
    refreshAbortController = null;
  }
  for (const controller of inflightControllers) {
    controller.abort(new SessionEpochError());
  }
  inflightControllers.clear();
}

export function setApiSignedOutLock(locked: boolean): void {
  signedOutLock = locked;
  if (locked) {
    blockKeychainToken = true;
    refreshInFlight = null;
    if (refreshAbortController) {
      refreshAbortController.abort(new SessionEpochError());
      refreshAbortController = null;
    }
  } else {
    blockKeychainToken = false;
  }
}

export function isApiSignedOutLocked(): boolean {
  return signedOutLock;
}

export function clearApiAuthorizationHeader(): void {
  blockKeychainToken = true;
  refreshInFlight = null;
  if (refreshAbortController) {
    refreshAbortController.abort(new SessionEpochError());
    refreshAbortController = null;
  }
}

export function isSessionEpochError(error: unknown): boolean {
  return error instanceof SessionEpochError;
}

/**
 * Guest sessions cannot refresh — a 401 on a guest token means the short-lived
 * JWT simply expired. Registered by services/vonixApi.ts so a failed guest
 * request silently mints a fresh guest token and retries once instead of
 * surfacing "Session expired" to someone who never signed in. Signed-in
 * sessions never match the probe, so their refresh-failure path is unchanged.
 */
export type GuestSessionRecovery = {
  isGuestSession: () => boolean;
  recover: () => Promise<boolean>;
};

let guestSessionRecovery: GuestSessionRecovery | null = null;

export function registerGuestSessionRecovery(
  handler: GuestSessionRecovery | null,
): void {
  guestSessionRecovery = handler;
}

async function tryRecoverGuestSession(epoch: number): Promise<boolean> {
  if (signedOutLock || !guestSessionRecovery) return false;
  if (!guestSessionRecovery.isGuestSession()) return false;
  const recovered = await guestSessionRecovery.recover().catch(() => false);
  return recovered && epoch === sessionEpoch && !signedOutLock;
}

function secureStoreFailure(cause: unknown): Error {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/KeyChainException|entitlement|-34018/i.test(message)) {
    return new Error(
      "Secure credential storage is unavailable because this iOS build is missing its Keychain access entitlement. Rebuild the iOS app with the updated native configuration.",
      { cause },
    );
  }
  return cause instanceof Error
    ? cause
    : new Error("Secure credential storage operation failed.", { cause });
}

function apiRoot(): string {
  const configured = API_BASE_URL.trim();
  const root = (configured || (__DEV__ ? "http://localhost:4000" : "")).replace(
    /\/+$/,
    "",
  );
  if (!root) {
    throw new Error(
      "Vonix API is not configured. Set EXPO_PUBLIC_API_BASE_URL to the API origin.",
    );
  }

  let endpoint: URL;
  try {
    endpoint = new URL(root);
  } catch {
    throw new Error("Vonix API URL must be a valid absolute URL.");
  }
  if (
    endpoint.username ||
    endpoint.password ||
    (endpoint.protocol !== "https:" &&
      !(endpoint.protocol === "http:" && __DEV__))
  ) {
    throw new Error("Vonix API must use HTTPS outside development.");
  }
  if (endpoint.search || endpoint.hash) {
    throw new Error("Vonix API URL must not include a query or fragment.");
  }
  return root.replace(/\/(?:api\/)?v1$/i, "");
}

/**
 * Strip any API prefix a caller may have included so `/v1/x`, `/api/v1/x`,
 * or `/api/x` all resolve to the same `x` before `endpoint()` re-adds the
 * canonical prefix. Prevents the `/v1/v1/...` double-prefix bug.
 */
function normalizeApiPath(path: string): string {
  let normalized = path.trim().replace(/^\/+/, "");
  for (;;) {
    const next = normalized.replace(/^(?:api\/v1|v1|api)\//i, "");
    if (next === normalized) return normalized;
    normalized = next;
  }
}

function endpoint(path: string, prefix: "/v1" | "/api/v1"): string {
  const normalizedPath = normalizeApiPath(path);
  if (!normalizedPath || normalizedPath.includes("..")) {
    throw new Error("API path must be a non-empty relative path.");
  }
  return `${apiRoot()}${prefix}/${normalizedPath}`;
}

function retryDelay(response: Response | undefined, retryIndex: number): number {
  const retryAfter = response?.headers?.get("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const retryAt = Number.isFinite(seconds)
      ? Date.now() + seconds * 1_000
      : Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) {
      return Math.max(0, Math.min(30_000, retryAt - Date.now()));
    }
  }
  return Math.min(4_000, 500 * 2 ** retryIndex) + Math.floor(Math.random() * 250);
}

function waitBeforeRetry(
  delayMs: number,
  signal?: AbortSignal | null,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new Error("The API request was aborted."),
    );
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new Error("The API request was aborted."),
      );
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function getApiAccessToken(): Promise<string | null> {
  if (blockKeychainToken) return null;
  try {
    return await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
  } catch (cause) {
    throw secureStoreFailure(cause);
  }
}

export async function setApiAccessToken(token: string): Promise<void> {
  if (!token.trim()) throw new Error("Access token cannot be empty.");
  try {
    await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token);
  } catch (cause) {
    throw secureStoreFailure(cause);
  }
  blockKeychainToken = false;
}

/** Read the stored refresh token (used by the single-flight refresh). */
export async function getApiRefreshToken(): Promise<string | null> {
  if (blockKeychainToken) return null;
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Persist the rotated refresh token returned by /auth/refresh. */
export async function setApiRefreshToken(token: string | null): Promise<void> {
  try {
    if (token) {
      await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    }
  } catch {
    // Refresh-token persistence is best-effort; the in-memory access token
    // still works until the next cold start.
  }
}

export async function clearApiAccessToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
  } catch (cause) {
    throw secureStoreFailure(cause);
  }
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // Secondary refresh-token cleanup is best-effort.
  }
}

export async function refreshApiAccessToken(): Promise<string> {
  if (signedOutLock) {
    throw new ApiError("Session expired. Sign in again.", 401, "UNAUTHORIZED");
  }
  // Single-flight mutex: concurrent 401s all await this one promise, so two
  // parallel responses can never race the refresh-token rotation.
  if (!refreshInFlight) {
    const epoch = sessionEpoch;
    const controller = new AbortController();
    refreshAbortController = controller;
    // 60s timeout: the hosted API can be asleep on cold start. Abort only on
    // that timeout or a new session epoch — never treat it as a logout.
    const timeout = setTimeout(
      () => controller.abort(new Error("Session refresh timed out.")),
      60_000,
    );
    refreshInFlight = (async () => {
      const refreshToken = await getApiRefreshToken();
      if (!refreshToken) {
        throw new ApiError("Session expired. Sign in again.", 401, "UNAUTHORIZED");
      }
      const response = await requestResponse(
        "POST",
        "/auth/refresh",
        { refreshToken },
        false,
        false,
        { signal: controller.signal, headers: getDeviceHeaders() },
      );
      if (epoch !== sessionEpoch || signedOutLock) {
        throw new SessionEpochError();
      }
      const payload: unknown = await readJson(response);
      if (epoch !== sessionEpoch || signedOutLock) {
        throw new SessionEpochError();
      }
      if (response.status === 401 || response.status === 403) {
        // Definitive server rejection (SESSION_REVOKED / invalid token): the
        // only case where the refresh token is discarded.
        throw new ApiError("Session expired. Sign in again.", 401, "SESSION_REVOKED");
      }
      if (!response.ok) {
        // 5xx / 429 / network — transient. Keep tokens; the caller surfaces a
        // soft error and the next attempt retries silently.
        throw new ApiError(
          `Auth service is temporarily unavailable (${response.status}).`,
          503,
          "REFRESH_UNAVAILABLE",
        );
      }
      if (
        typeof payload !== "object" ||
        payload === null ||
        !("accessToken" in payload) ||
        typeof payload.accessToken !== "string" ||
        payload.accessToken.length < 16
      ) {
        throw new ApiError("Auth service returned an invalid refresh response.", 502);
      }
      const rotated = (payload as { refreshToken?: unknown }).refreshToken;
      if (typeof rotated === "string" && rotated.length >= 16) {
        await setApiRefreshToken(rotated);
      }
      await setApiAccessToken(payload.accessToken);
      return payload.accessToken;
    })().finally(() => {
      clearTimeout(timeout);
      if (refreshAbortController === controller) {
        refreshAbortController = null;
      }
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  // Read as text first: a 502/503 HTML error page must never reach JSON.parse
  // as a SyntaxError — it surfaces as a typed ApiError instead.
  const text = await response.text().catch(() => "");
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError("API returned an invalid JSON response.", response.status);
  }
}

function parseError(response: Response, body: unknown): ApiError {
  const root =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const nested =
    typeof root.error === "object" && root.error !== null
      ? (root.error as Record<string, unknown>)
      : root;
  const fields =
    Array.isArray(nested.fields) &&
    nested.fields.every((field) => typeof field === "string")
      ? nested.fields
      : [];
  const message =
    typeof nested.message === "string"
      ? nested.message
      : `Vonix API returned ${response.status}.`;
  return new ApiError(
    fields.length > 0 ? `${message} Fields: ${fields.join(", ")}.` : message,
    response.status,
    typeof nested.code === "string" ? nested.code : undefined,
  );
}

async function requestResponse(
  method: string,
  path: string,
  options: ApiRequestOptions["body"],
  authenticated: boolean,
  retryOnUnauthorized: boolean,
  init: Omit<ApiRequestOptions, "body" | "authenticated" | "retryOnUnauthorized" | "timeoutMs"> = {},
  timeoutMs = 20_000,
): Promise<Response> {
  assertServerAvailable();
  const token = authenticated ? await getApiAccessToken() : null;
  const headers = new Headers(init.headers);
  const installId = await getInstallId();
  headers.set(INSTALL_ID_HEADER, installId);
  headers.set("X-Vonix-Mobile-Client", "vonix-app");
  const attestation = await createAttestationToken(installId);
  headers.set(attestation.header, attestation.value);
  if (options !== undefined) headers.set("Content-Type", "application/json");
  if (authenticated && token) headers.set("Authorization", `Bearer ${token}`);
  else headers.delete("Authorization");
  const body = options === undefined ? undefined : JSON.stringify(options);

  const epoch = sessionEpoch;
  const controller = new AbortController();
  inflightControllers.add(controller);
  const upstreamSignal = init.signal;
  const onUpstreamAbort = () => controller.abort(upstreamSignal?.reason);
  if (upstreamSignal) {
    if (upstreamSignal.aborted) controller.abort(upstreamSignal.reason);
    else upstreamSignal.addEventListener("abort", onUpstreamAbort, { once: true });
  }
  const timeoutTimer = timeoutMs > 0
    ? setTimeout(
        () => controller.abort(new Error("API request timed out.")),
        timeoutMs,
      )
    : null;
  const finish = () => {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    inflightControllers.delete(controller);
    upstreamSignal?.removeEventListener("abort", onUpstreamAbort);
  };

  const send = async (prefix: "/v1" | "/api/v1") => {
    const requestHeaders = new Headers(headers);
    if (!["GET", "HEAD"].includes(method.toUpperCase())) {
      const signedPath = `${prefix}/${normalizeApiPath(path).split("?")[0] ?? ""}`;
      const signature = await getRequestSignatureHeaders(
        method,
        signedPath,
        body ?? "",
      );
      for (const [key, value] of Object.entries(signature)) {
        requestHeaders.set(key, value);
      }
    }
    return fetch(endpoint(path, prefix), {
      ...init,
      method,
      headers: requestHeaders,
      ...(body === undefined ? {} : { body }),
      credentials: "include",
      signal: controller.signal,
    });
  };

  const sendWithReadRetry = async (
    prefix: "/v1" | "/api/v1",
  ): Promise<Response> => {
    const mayRetry = ["GET", "HEAD"].includes(method.toUpperCase());
    for (let attempt = 0; ; attempt += 1) {
      let response: Response;
      try {
        response = await send(prefix);
      } catch (cause) {
        if (!mayRetry || attempt >= 2 || init.signal?.aborted || controller.signal.aborted) throw cause;
        await waitBeforeRetry(retryDelay(undefined, attempt), init.signal);
        continue;
      }
      const retryableStatus =
        response.status === 408 ||
        response.status === 429 ||
        response.status >= 500;
      if (!mayRetry || !retryableStatus || attempt >= 2) return response;
      await waitBeforeRetry(retryDelay(response, attempt), init.signal);
    }
  };

  let response: Response;
  try {
    response = await sendWithReadRetry("/v1");
    if (response.status === 404) {
      response = await sendWithReadRetry("/api/v1");
    }
  } catch (cause) {
    if (epoch !== sessionEpoch) throw new SessionEpochError();
    if (!init.signal?.aborted && !controller.signal.aborted) markServerUnavailable();
    finish();
    throw cause;
  }
  markServerAvailable();
  if (epoch !== sessionEpoch) throw new SessionEpochError();

  // Only a genuine 401 triggers the refresh+retry path. A 403 means the
  // session is valid but forbidden — refreshing cannot fix it and would turn
  // every forbidden poll into a token-refresh storm.
  const shouldRetryAuth =
    authenticated &&
    retryOnUnauthorized &&
    Boolean(token) &&
    !signedOutLock &&
    response.status === 401;
  if (shouldRetryAuth) {
    try {
      const latestToken = await getApiAccessToken();
      const refreshedToken =
        token && latestToken && latestToken !== token
          ? latestToken
          : await refreshApiAccessToken();
      headers.set("Authorization", `Bearer ${refreshedToken}`);
      try {
        response = await sendWithReadRetry(
          response.url.includes("/api/v1/") ? "/api/v1" : "/v1",
        );
        if (response.status === 404) {
          response = await sendWithReadRetry(
            response.url.includes("/api/v1/") ? "/v1" : "/api/v1",
          );
        }
        markServerAvailable();
      } catch (cause) {
        if (epoch !== sessionEpoch) throw new SessionEpochError();
        if (!init.signal?.aborted && !controller.signal.aborted) markServerUnavailable();
        finish();
        throw cause;
      }
    } catch (cause) {
      if (epoch !== sessionEpoch) throw new SessionEpochError();
      // Only a definitive auth rejection (401/403 from the refresh endpoint or
      // an explicit SESSION_REVOKED) clears tokens. AbortError, offline, and
      // 5xx/502/503/504 must never wipe the session.
      const definitive =
        cause instanceof ApiError &&
        (cause.code === "SESSION_REVOKED" ||
          cause.code === "INVALID_REFRESH_TOKEN" ||
          (cause.status === 401 && cause.code !== "REFRESH_UNAVAILABLE"));
      if (definitive) {
        if (await tryRecoverGuestSession(epoch)) {
          finish();
          return requestResponse(method, path, options, authenticated, false, init, timeoutMs);
        }
        await clearApiAccessToken();
        finish();
        throw cause instanceof ApiError
          ? cause
          : new ApiError("Session expired. Sign in again.", 401, "UNAUTHORIZED");
      }
      finish();
      throw cause;
    }
  }
  if (epoch !== sessionEpoch) throw new SessionEpochError();
  if (response.status === 401 && authenticated) {
    if (await tryRecoverGuestSession(epoch)) {
      finish();
      return requestResponse(method, path, options, authenticated, false, init, timeoutMs);
    }
    // Preserve an explicit SESSION_REVOKED code so the auth state can show the
    // localized "device signed out" notice after wiping local tokens.
    const revokedBody = await response.clone().json().catch(() => null);
    const revokedCode =
      revokedBody &&
      typeof revokedBody === "object" &&
      "error" in revokedBody &&
      typeof (revokedBody as { error?: { code?: unknown } }).error === "object"
        ? (revokedBody as { error?: { code?: unknown } }).error?.code
        : undefined;
    await clearApiAccessToken();
    finish();
    if (revokedCode === "SESSION_REVOKED") {
      throw new ApiError("This device was signed out. Sign in again.", 401, "SESSION_REVOKED");
    }
    throw new ApiError("Session expired. Sign in again.", 401, "UNAUTHORIZED");
  }
  finish();
  return response;
}

export async function request<T>(
  method: string,
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const {
    body,
    authenticated = true,
    retryOnUnauthorized = true,
    skipAccessChallenge = false,
    timeoutMs = 20_000,
    ...init
  } = options;
  const response = await requestResponse(
    method,
    path,
    body,
    authenticated,
    retryOnUnauthorized,
    init,
    timeoutMs,
  );
  const payload = await readJson(response);
  if (!response.ok) {
    const error = parseError(response, payload);
    // 429 IP_BLOCKED dead-end: run the biometric/Turnstile self-unlock, then
    // transparently retry the blocked request once.
    if (
      !skipAccessChallenge &&
      error.status === 429 &&
      error.code === "IP_BLOCKED"
    ) {
      const { requestSecurityClearance } = await import(
        "@/services/securityChallenge"
      );
      const cleared = await requestSecurityClearance().catch(() => false);
      if (cleared) {
        const retryResponse = await requestResponse(
          method,
          path,
          body,
          authenticated,
          retryOnUnauthorized,
          init,
          timeoutMs,
        );
        const retryPayload = await readJson(retryResponse);
        if (retryResponse.ok) return retryPayload as T;
        const retryError = parseError(retryResponse, retryPayload);
        if (
          authenticated !== false &&
          !path.startsWith("/auth") &&
          (retryError.code === "ACCOUNT_SUSPENDED" ||
            retryError.code === "ACCOUNT_DEACTIVATED" ||
            (retryError.status === 401 && retryError.code === "UNAUTHORIZED"))
        ) {
          emitAccountEvent(retryError.code ?? "UNAUTHORIZED");
        }
        throw retryError;
      }
    }
    if (
      authenticated !== false &&
      !path.startsWith("/auth") &&
      (error.code === "ACCOUNT_SUSPENDED" ||
        error.code === "ACCOUNT_DEACTIVATED" ||
        (error.status === 401 && error.code === "UNAUTHORIZED"))
    ) {
      emitAccountEvent(error.code ?? "UNAUTHORIZED");
    }
    throw error;
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, "body">) =>
    request<T>("GET", path, options),
  post: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "body">,
  ) => request<T>("POST", path, { ...options, body }),
  patch: <T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, "body">,
  ) => request<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: Omit<ApiRequestOptions, "body">) =>
    request<T>("DELETE", path, options),
};
