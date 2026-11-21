import { fetch } from "expo/fetch";
import { API_BASE_URL } from "@/config";
import { getApiAccessToken } from "./api";

export type MerchantOrderEvent = {
  type?: string;
  orderId?: string;
  status?: string;
  merchantId?: string | null;
  storeStatus?: string | null;
  recordedAt?: string;
};

export function merchantEventsUrl(): string {
  return `${API_BASE_URL}/v1/merchants/events`;
}

function parseSsePayload(chunk: string): unknown[] {
  const events: unknown[] = [];
  for (const line of chunk.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw) continue;
    try {
      events.push(JSON.parse(raw));
    } catch {
      // Heartbeat/comments and partial frames are ignored.
    }
  }
  return events;
}

export async function streamMerchantEvents(
  onEvent: (event: MerchantOrderEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const token = await getApiAccessToken();
  if (!token) throw new Error("Merchant sign-in is required for live updates.");
  const response = await fetch(merchantEventsUrl(), {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "text/event-stream",
    },
    signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`Merchant event stream failed (${response.status}).`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      for (const payload of parseSsePayload(chunk)) {
        onEvent(payload as MerchantOrderEvent);
      }
      boundary = buffer.indexOf("\n\n");
    }
  }
}
