import { useEffect, useRef } from "react";
import {
  streamMerchantEvents,
  type MerchantOrderEvent,
} from "@/services/merchantEvents";

const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const EVENT_DEBOUNCE_MS = 400;

export function useMerchantOrderEvents(
  onOrderEvent: (event: MerchantOrderEvent) => void,
  enabled = true,
): void {
  const callbackRef = useRef(onOrderEvent);
  callbackRef.current = onOrderEvent;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingEvent: MerchantOrderEvent | null = null;
    let controller: AbortController | null = null;

    const flush = () => {
      debounceTimer = null;
      if (pendingEvent) {
        const event = pendingEvent;
        pendingEvent = null;
        callbackRef.current(event);
      }
    };

    const scheduleRetry = () => {
      if (!active) return;
      attempt += 1;
      const delay = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * 2 ** Math.min(attempt - 1, 4),
      );
      retryTimer = setTimeout(() => void connect(), delay);
    };

    const connect = async () => {
      if (!active) return;
      controller = new AbortController();
      try {
        await streamMerchantEvents((event) => {
          if (!active) return;
          if (event.type !== "order.status") return;
          pendingEvent = event;
          if (!debounceTimer) {
            debounceTimer = setTimeout(flush, EVENT_DEBOUNCE_MS);
          }
        }, controller.signal);
      } catch {
        // Stream ended or failed — reconnect below.
      } finally {
        controller = null;
      }
      if (active) scheduleRetry();
    };

    void connect();
    return () => {
      active = false;
      controller?.abort();
      if (retryTimer) clearTimeout(retryTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      pendingEvent = null;
    };
  }, [enabled]);
}
