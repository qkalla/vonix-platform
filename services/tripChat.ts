import { api } from "@/services/api";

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

export async function getTripChat(orderId: string): Promise<TripChatState> {
  return api.get<TripChatState>(`/v1/trip/orders/${orderId}/chat`);
}

export async function getTripChatUnread(orderId: string): Promise<number> {
  const result = await api.get<{ unreadCount: number }>(
    `/v1/trip/orders/${orderId}/chat/unread`,
  );
  return result.unreadCount;
}

export async function sendTripChatMessage(
  orderId: string,
  body: string,
): Promise<TripChatState> {
  return api.post<TripChatState>(`/v1/trip/orders/${orderId}/chat`, { body });
}
