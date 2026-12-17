import { api, ApiError } from "@/services/api";
import { AuthRequiredError, requireSignIn } from "@/services/authGuard";
import { getApiBaseUrl } from "@/config";
import {
  PartnerSessionExpiredError,
  getStoredPartnerAccessToken,
  partnerAuthenticatedFetch,
} from "@/services/partnerAuth";

export type Actor = "partner" | "customer";

export type TripChatPeer = {
  id: string;
  name: string | null;
  phone: string | null;
};

export type TripChatMessage = {
  id: string;
  senderId: string;
  senderRole: "CUSTOMER" | "DRIVER";
  body: string;
  readAt: string | null;
  createdAt: string;
  mine: boolean;
};

export type TripChatState = {
  orderId: string;
  status: string;
  locked: boolean;
  peer: TripChatPeer | null;
  unreadCount?: number;
  messages?: TripChatMessage[];
  message?: TripChatMessage;
};

function partnerChatUrl(orderId: string): string {
  return `${getApiBaseUrl("Trip chat")}/v1/trip/orders/${encodeURIComponent(orderId)}/chat`;
}

/** partnerAuthenticatedFetch expects a full URL (it calls `fetch(input, …)` and
 *  derives the signing path from `input`), so `partnerChatUrl` builds one. */
async function partnerRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await partnerAuthenticatedFetch(path, init);
  } catch (cause) {
    if (cause instanceof PartnerSessionExpiredError) throw cause;
    throw cause;
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const errorObj =
      body &&
      typeof body === "object" &&
      "error" in body &&
      body.error !== null &&
      typeof body.error === "object"
        ? (body as { error: { message?: unknown } }).error
        : null;
    const message =
      errorObj && typeof errorObj.message === "string"
        ? errorObj.message
        : `Vonix API returned ${response.status}.`;
    throw new ApiError(message, response.status);
  }
  return (await response.json()) as T;
}

async function partnerGet<T>(path: string): Promise<T> {
  return partnerRequest<T>(path, { method: "GET" });
}

async function partnerPost<T>(path: string, body: unknown): Promise<T> {
  return partnerRequest<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function getTripChat(
  orderId: string,
  actor: Actor = "customer",
): Promise<TripChatState> {
  if (actor === "partner") {
    return partnerGet<TripChatState>(partnerChatUrl(orderId));
  }
  return api.get<TripChatState>(`/v1/trip/orders/${orderId}/chat`);
}

export async function getTripChatUnread(
  orderId: string,
  actor: Actor = "customer",
): Promise<number> {
  if (actor === "partner") {
    const result = await partnerGet<{ unreadCount: number }>(
      partnerChatUrl(orderId) + "/unread",
    );
    return result.unreadCount;
  }
  const result = await api.get<{ unreadCount: number }>(
    `/v1/trip/orders/${orderId}/chat/unread`,
  );
  return result.unreadCount;
}

export async function sendTripChatMessage(
  orderId: string,
  body: string,
  actor: Actor = "customer",
): Promise<TripChatState> {
  if (actor === "partner") {
    // Partner sessions authenticate with the partner Bearer token and must
    // never fall through to the customer "Sign in or create account" guard.
    return partnerPost<TripChatState>(partnerChatUrl(orderId), { body });
  }
  if (
    !(await requireSignIn({
      type: "orders",
      returnTo: "/trip-chat",
      context: orderId,
    }))
  ) {
    throw new AuthRequiredError();
  }
  return api.post<TripChatState>(`/v1/trip/orders/${orderId}/chat`, { body });
}
