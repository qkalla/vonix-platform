import { fetch } from "expo/fetch";
import { API_BASE_URL } from "@/config";
import { ApiError, getApiAccessToken } from "./api";

export type MerchantOrderEvent = {
  type?: string;
  orderId?: string;
  status?: string;
  merchantId?: string | null;
  storeStatus?: string | null;
  recordedAt?: string;
};

const HANDSHAKE_TIMEOUT_MS = 15_000;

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

async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as { error?: { code?: string } };
    return typeof parsed?.error?.code === "string" ? parsed.error.code : undefined;
  } catch {
    return undefined;
  }
}

export async function streamMerchantEvents(
  onEvent: (event: MerchantOrderEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const token = await getApiAccessToken();
  if (!token) {
    throw new ApiError(
      "Merchant sign-in is required for live updates.",
      401,
      "UNAUTHORIZED",
    );
  }

  // The caller's signal aborts the whole stream; the timer covers only the
  // handshake so a hung connect can never leave the dashboard spinning. Once
  // headers arrive the timer is cleared and the stream stays open.
  const control = new AbortController();
  const onAbort = () => control.abort(signal.reason);
  if (signal.aborted) control.abort(signal.reason);
  else signal.addEventListener("abort", onAbort, { once: true });
  const handshakeTimer = setTimeout(
    () => control.abort(new Error("Merchant event stream connect timed out.")),
    HANDSHAKE_TIMEOUT_MS,
  );

  let response: Response;
  try {
    response = await fetch(merchantEventsUrl(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "text/event-stream",
      },
      signal: control.signal,
    });
  } catch (error) {
    signal.removeEventListener("abort", onAbort);
    throw error;
  } finally {
    clearTimeout(handshakeTimer);
  }

  try {
    if (!response.ok || !response.body) {
      throw new ApiError(
        `Merchant event stream failed (${response.status}).`,
        response.status,
        await readErrorCode(response),
      );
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
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
