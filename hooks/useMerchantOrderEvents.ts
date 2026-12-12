import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  streamMerchantEvents,
  type MerchantOrderEvent,
} from "@/services/merchantEvents";
import { getPartnerRole } from "@/services/partnerOnboarding";
import { ApiError } from "@/services/api";

const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
const EVENT_DEBOUNCE_MS = 400;
const STABLE_STREAM_MS = 5_000;

const MERCHANT_PARTNER_ROLES = new Set([
  "restaurant",
  "grocery_store",
  "pharmacy",
  "beauty",
  "shop",
]);

/**
 * A 4xx response (other than timeout/rate-limit) means this account will never
 * be allowed to listen — retrying it only produces a 401/403 loop. 401 and 403
 * are the common cases: expired session or a non-merchant account.
 */
export function isPermanentStreamFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status >= 400 && error.status < 500 &&
    error.status !== 408 && error.status !== 429;
}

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
    let paused = AppState.currentState !== "active";
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingEvent: MerchantOrderEvent | null = null;
    let controller: AbortController | null = null;

    const flush = () => {
      debounceTimer = null;
      if (!active || !pendingEvent) return;
      const event = pendingEvent;
      pendingEvent = null;
      callbackRef.current(event);
    };

    const scheduleRetry = () => {
      if (!active || paused || retryTimer) return;
      attempt += 1;
      const delay = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * 2 ** Math.min(attempt - 1, 4),
      );
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, delay);
    };

    const connect = async () => {
      if (!active || paused || controller) return;
      controller = new AbortController();
      const startedAt = Date.now();
      try {
        await streamMerchantEvents((event) => {
          if (!active || paused) return;
          // Ignore malformed frames instead of refreshing on null payloads.
          if (event.type !== "order.status") return;
          if (typeof event.orderId !== "string" || !event.orderId) return;
          attempt = 0;
          pendingEvent = event;
          if (!debounceTimer) {
            debounceTimer = setTimeout(flush, EVENT_DEBOUNCE_MS);
          }
        }, controller.signal);
        // The server closed a stream that was healthy for a while: reset the
        // backoff so the next reconnect stays fast.
        if (Date.now() - startedAt >= STABLE_STREAM_MS) attempt = 0;
      } catch (error) {
        if (!active || paused) return;
        if (isPermanentStreamFailure(error)) {
          // 401/403 (and other 4xx) are terminal for this session: stop
          // reconnecting entirely instead of hammering the endpoint.
          active = false;
          controller?.abort();
          return;
        }
        scheduleRetry();
        return;
      } finally {
        controller = null;
      }
      scheduleRetry();
    };

    const appStateSubscription = AppState.addEventListener("change", (next) => {
      if (!active) return;
      if (next === "active") {
        if (!paused) return;
        paused = false;
        if (!controller) void connect();
        return;
      }
      paused = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      controller?.abort();
    });

    if (!paused) void connect();

    return () => {
      active = false;
      appStateSubscription.remove();
      controller?.abort();
      if (retryTimer) clearTimeout(retryTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      pendingEvent = null;
    };
  }, [enabled, isMerchant]);
}
