import { getApiBaseUrl } from "@/config";
import {
  getPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerOnboarding";

export type QuickDispatchPackage = "MOPED" | "CAR" | "CARGO";

export type QuickDispatchInput = {
  pickup: { lat: number; lng: number; label?: string };
  dropoff: { lat: number; lng: number; label: string };
  recipientName?: string;
  recipientPhone?: string;
  packageSize: QuickDispatchPackage;
  codAmountAmd?: number;
  notes?: string;
};

export type QuickDispatchResult = {
  orderId: string;
  status: string;
  fareAmd: number;
  trackingUrl: string;
  trackingToken: string;
  recipientLinked: boolean;
  expiresAt: string;
};

export type MerchantApiKeyInfo = {
  id: string;
  label: string;
  keyPrefix: string;
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
};

async function merchantRequest(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = await getPartnerAccessToken();
  if (!token) throw new Error("Sign in as a merchant partner to continue.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await partnerAuthenticatedFetch(
    `${getApiBaseUrl("Restaurant")}${path}`,
    { ...init, headers },
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error: unknown }).error === "object" &&
      (body as { error: { message?: unknown } }).error !== null &&
      typeof (body as { error: { message?: unknown } }).error?.message === "string"
        ? (body as { error: { message: string } }).error.message
        : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return response.json();
}

export async function requestCourierDelivery(
  input: QuickDispatchInput,
): Promise<QuickDispatchResult> {
  const data = (await merchantRequest("/v1/merchant/quick-dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })) as Record<string, unknown>;
  if (
    typeof data.orderId !== "string" ||
    typeof data.trackingUrl !== "string" ||
    typeof data.trackingToken !== "string" ||
    typeof data.fareAmd !== "number"
  ) {
    throw new Error("Vonix returned an invalid dispatch response.");
  }
  return {
    orderId: data.orderId,
    status: typeof data.status === "string" ? data.status : "REQUESTED",
    fareAmd: data.fareAmd,
    trackingUrl: data.trackingUrl,
    trackingToken: data.trackingToken,
    recipientLinked: data.recipientLinked === true,
    expiresAt: typeof data.expiresAt === "string" ? data.expiresAt : "",
  };
}

export async function fetchMerchantApiKeys(): Promise<MerchantApiKeyInfo[]> {
  const data = (await merchantRequest("/v1/merchant/api-keys")) as {
    keys?: MerchantApiKeyInfo[];
  };
  return Array.isArray(data.keys) ? data.keys : [];
}

export async function createMerchantApiKey(
  label: string,
): Promise<{ key: MerchantApiKeyInfo; apiKey: string }> {
  const data = (await merchantRequest("/v1/merchant/api-keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  })) as { key?: MerchantApiKeyInfo & { apiKey?: string } };
  if (!data.key?.apiKey) throw new Error("Vonix did not return the new API key.");
  const { apiKey, ...key } = data.key;
  return { key: key as MerchantApiKeyInfo, apiKey };
}

export async function revokeMerchantApiKey(id: string): Promise<void> {
  await merchantRequest(`/v1/merchant/api-keys/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
