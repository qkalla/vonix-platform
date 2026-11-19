import * as SecureStore from "expo-secure-store";
import { getApiBaseUrl } from "@/config";
import {
  markServerAvailable,
  markServerUnavailable,
} from "@/services/connectivity";

const PARTNER_ACCESS_TOKEN_KEY = "vonix.partner.accessToken";
const PARTNER_REFRESH_TOKEN_KEY = "vonix.partner.refreshToken";
const PARTNER_ROLE_KEY = "vonix.partner.role";
const PARTNER_APPLICATION_KEY = "vonix.partner.applicationId";
const PARTNER_ACCOUNT_ID_KEY = "vonix.partner.accountId";
const PARTNER_VERIFICATION_STATUS_KEY = "vonix.partner.verificationStatus";
const DRIVER_ACCESS_TOKEN_KEY = "vonix.driver.accessToken";
const DRIVER_REFRESH_TOKEN_KEY = "vonix.driver.refreshToken";
let sessionExpiredHandled = false;

export type PartnerAuthTokens = {
  accessToken: string;
  refreshToken: string;
};

export type PartnerProfileSnapshot = {
  role:
    | "ride_driver"
    | "cargo_driver"
    | "moped_courier"
    | "restaurant"
    | "retail_shop"
    | "grocery_store";
  applicationId: string;
  verificationStatus: "not_started" | "pending" | "approved" | "rejected";
};

export class PartnerSessionExpiredError extends Error {
  constructor() {
    super("Your partner session expired. Sign in again.");
    this.name = "PartnerSessionExpiredError";
  }
}

type PartnerSessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<PartnerSessionExpiredListener>();

export function subscribeToPartnerSessionExpired(
  listener: PartnerSessionExpiredListener,
): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function isPartnerAuthTokens(value: unknown): value is PartnerAuthTokens {
  return (
    typeof value === "object" &&
    value !== null &&
    "accessToken" in value &&
    typeof value.accessToken === "string" &&
    value.accessToken.length >= 16 &&
    "refreshToken" in value &&
    typeof value.refreshToken === "string" &&
    value.refreshToken.length >= 16
  );
}

export async function getStoredPartnerAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(PARTNER_ACCESS_TOKEN_KEY);
}

export async function getStoredPartnerAccountId(): Promise<string | null> {
  return SecureStore.getItemAsync(PARTNER_ACCOUNT_ID_KEY);
}

export async function persistPartnerAccountId(accountId: string): Promise<void> {
  if (!/^VNX-(?:BIZ-)?[A-Z0-9]{5}$/.test(accountId)) {
    throw new Error("Cannot persist an invalid Vonix Account ID.");
  }
  await SecureStore.setItemAsync(PARTNER_ACCOUNT_ID_KEY, accountId);
}

export async function getStoredPartnerProfileSnapshot(): Promise<PartnerProfileSnapshot | null> {
  const [accessToken, role, applicationId, verificationStatus] =
    await Promise.all([
      SecureStore.getItemAsync(PARTNER_ACCESS_TOKEN_KEY),
      SecureStore.getItemAsync(PARTNER_ROLE_KEY),
      SecureStore.getItemAsync(PARTNER_APPLICATION_KEY),
      SecureStore.getItemAsync(PARTNER_VERIFICATION_STATUS_KEY),
    ]);
  if (
    !accessToken ||
    (role !== "ride_driver" &&
      role !== "cargo_driver" &&
      role !== "moped_courier" &&
      role !== "restaurant" &&
      role !== "retail_shop" &&
      role !== "grocery_store") ||
    !applicationId ||
    (verificationStatus !== "not_started" &&
      verificationStatus !== "pending" &&
      verificationStatus !== "approved" &&
      verificationStatus !== "rejected")
  ) {
    return null;
  }
  return { role, applicationId, verificationStatus };
}

export async function persistPartnerAuthTokens(
  tokens: PartnerAuthTokens,
  mirrorDriverTokens = false,
): Promise<void> {
  sessionExpiredHandled = false;
  const writes = [
    SecureStore.setItemAsync(PARTNER_ACCESS_TOKEN_KEY, tokens.accessToken),
    SecureStore.setItemAsync(PARTNER_REFRESH_TOKEN_KEY, tokens.refreshToken),
  ];
  if (mirrorDriverTokens) {
    writes.push(
      SecureStore.setItemAsync(DRIVER_ACCESS_TOKEN_KEY, tokens.accessToken),
      SecureStore.setItemAsync(DRIVER_REFRESH_TOKEN_KEY, tokens.refreshToken),
    );
  } else {
    writes.push(
      SecureStore.deleteItemAsync(DRIVER_ACCESS_TOKEN_KEY),
      SecureStore.deleteItemAsync(DRIVER_REFRESH_TOKEN_KEY),
    );
  }
  await Promise.all(writes);
}

export async function clearPartnerAuthTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(PARTNER_ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(PARTNER_REFRESH_TOKEN_KEY),
    SecureStore.deleteItemAsync(PARTNER_ROLE_KEY),
    SecureStore.deleteItemAsync(PARTNER_APPLICATION_KEY),
    SecureStore.deleteItemAsync(PARTNER_ACCOUNT_ID_KEY),
    SecureStore.deleteItemAsync(PARTNER_VERIFICATION_STATUS_KEY),
    SecureStore.deleteItemAsync(DRIVER_ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(DRIVER_REFRESH_TOKEN_KEY),
  ]);
}

export async function signOutPartner(): Promise<void> {
  const refreshToken =
    (await SecureStore.getItemAsync(PARTNER_REFRESH_TOKEN_KEY)) ??
    (await SecureStore.getItemAsync(DRIVER_REFRESH_TOKEN_KEY));
  try {
    if (refreshToken) {
      const response = await fetch(
        `${getApiBaseUrl("Partner authentication")}/v1/partner/auth/logout`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        },
      );
      if (!response.ok) {
        throw new Error(`Partner logout returned ${response.status}.`);
      }
    }
  } finally {
    await clearPartnerAuthTokens();
  }
}

export async function handleExpiredPartnerSession(): Promise<void> {
  await clearPartnerAuthTokens();
  if (!sessionExpiredHandled) {
    sessionExpiredHandled = true;
    sessionExpiredListeners.forEach((listener) => listener());
  }
}

let refreshInFlight: Promise<PartnerAuthTokens> | null = null;

export async function refreshPartnerAuthTokens(
  rejectedAccessToken?: string,
): Promise<PartnerAuthTokens> {
  const currentAccessToken = await getStoredPartnerAccessToken();
  if (
    rejectedAccessToken &&
    currentAccessToken &&
    currentAccessToken !== rejectedAccessToken
  ) {
    const refreshToken = await SecureStore.getItemAsync(
      PARTNER_REFRESH_TOKEN_KEY,
    );
    if (refreshToken) {
      return { accessToken: currentAccessToken, refreshToken };
    }
  }

  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const partnerRole = await SecureStore.getItemAsync(PARTNER_ROLE_KEY);
      const partnerRefreshToken = await SecureStore.getItemAsync(
        PARTNER_REFRESH_TOKEN_KEY,
      );
      const driverRefreshToken = await SecureStore.getItemAsync(
        DRIVER_REFRESH_TOKEN_KEY,
      );
      const refreshToken = partnerRefreshToken ?? driverRefreshToken;
      if (!refreshToken) throw new PartnerSessionExpiredError();

      let response: Response;
      try {
        response = await fetch(
          `${getApiBaseUrl("Partner authentication")}/v1/partner/auth/refresh`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken }),
          },
        );
      } catch (cause) {
        markServerUnavailable();
        throw new Error(
          "Could not refresh your partner session. Check your connection and try again.",
          { cause },
        );
      }

      markServerAvailable();
      if (response.status === 401) throw new PartnerSessionExpiredError();
      if (!response.ok) {
        throw new Error(
          `Could not refresh your partner session (${response.status}).`,
        );
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!isPartnerAuthTokens(payload)) {
        throw new Error("Authentication service returned an invalid session.");
      }
      const isDriverRole =
        partnerRole === "ride_driver" ||
        partnerRole === "cargo_driver" ||
        partnerRole === "moped_courier" ||
        (!partnerRefreshToken && Boolean(driverRefreshToken));
      await persistPartnerAuthTokens(payload, isDriverRole);
      return payload;
    })().finally(() => {
      refreshInFlight = null;
    });
  }

  return refreshInFlight;
}

export async function partnerAuthenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  let token = await getStoredPartnerAccessToken();
  if (!token) {
    try {
      token = (await refreshPartnerAuthTokens()).accessToken;
    } catch (cause) {
      if (!(cause instanceof PartnerSessionExpiredError)) throw cause;
      await handleExpiredPartnerSession();
      throw cause;
    }
  }

  const request = (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    return fetch(input, {
      ...init,
      headers,
      credentials: "include",
    });
  };

  let response: Response;
  try {
    response = await request(token);
  } catch (cause) {
    markServerUnavailable();
    throw cause;
  }
  markServerAvailable();
  const shouldRefresh =
    response.status === 401 ||
    (response.status === 403 && (init.method ?? "GET").toUpperCase() === "GET");
  if (!shouldRefresh) return response;

  let refreshed: PartnerAuthTokens;
  try {
    refreshed = await refreshPartnerAuthTokens(token);
  } catch (cause) {
    if (!(cause instanceof PartnerSessionExpiredError)) throw cause;
    await handleExpiredPartnerSession();
    throw cause;
  }

  try {
    response = await request(refreshed.accessToken);
  } catch (cause) {
    markServerUnavailable();
    throw cause;
  }
  markServerAvailable();
  if (response.status === 401) {
    await handleExpiredPartnerSession();
    throw new PartnerSessionExpiredError();
  }
  return response;
}
