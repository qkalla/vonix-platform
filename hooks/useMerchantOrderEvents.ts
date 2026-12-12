import { useEffect, useRef, useState } from "react";
import {
  streamMerchantEvents,
  type MerchantOrderEvent,
} from "@/services/merchantEvents";
import { getPartnerRole } from "@/services/partnerOnboarding";

const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const EVENT_DEBOUNCE_MS = 400;

const MERCHANT_PARTNER_ROLES = new Set([
  "restaurant",
  "grocery_store",
  "pharmacy",
  "beauty",
  "shop",
]);

export function useMerchantOrderEvents(
  onOrderEvent: (event: MerchantOrderEvent) => void,
  enabled = true,
): void {
  const callbackRef = useRef(onOrderEvent);
  callbackRef.current = onOrderEvent;
  const [isMerchant, setIsMerchant] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    getPartnerRole()
      .then((role) => {
        if (active) setIsMerchant(MERCHANT_PARTNER_ROLES.has(role as string));
      })
      .catch(() => {
        if (active) setIsMerchant(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !isMerchant) return;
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
        // Stream ended normally (server closed). Don't reconnect unless
        // it was a transient network error; a 401/403 means we should stop.
      } catch (err) {
        if (!active) return;
        // 401/403 means the client is not authorized to listen; stop retrying.
        if (err && typeof err === "object" && "status" in err && (err.status === 401 || err.status === 403)) {
          active = false;
          controller?.abort();
          return;
        }
        // Transient network error — retry with backoff.
        scheduleRetry();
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
