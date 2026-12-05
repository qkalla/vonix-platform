import { useCallback, useEffect, useRef } from "react";
import type {
  LiveActivityContent,
  LiveActivityServiceKind,
} from "@/modules/vonix-live-activities";
import {
  endAllLiveActivities,
  finishTrackingActivity,
  formatLiveActivityPrice,
  liveActivityEtaMinutes,
  liveActivityOrderStatusForBackendStatus,
  liveActivityStageProgress,
  liveActivityVehicleModel,
  startTrackingActivity,
  updateTrackingActivity,
} from "@/services/liveActivity";
import {
  subscribeToDriverLocation,
  type DriverLocationEvent,
  type OrderStatusEvent,
} from "@/services/trackingSocket";

const terminalBackendStatuses = new Set([
  "DELIVERED",
  "COMPLETED",
  "CANCELLED",
  "FAILED",
]);

type LiveActivityTracker = {
  publish(state: LiveActivityContent): void;
  end(finalStatus: string, state?: LiveActivityContent): void;
  dispose(): void;
};

function mergeDefined(
  base: LiveActivityContent,
  patch: Partial<LiveActivityContent>,
): LiveActivityContent {
  return { ...base, ...patch };
}

function createLiveActivityTracker(
  orderId: string,
  serviceLabel: string,
  serviceKind?: LiveActivityServiceKind,
): LiveActivityTracker {
  let current: LiveActivityContent | null = null;
  let started = false;
  let ended = false;
  let disposed = false;
  let unsubscribe: (() => void) | undefined;

  const send = async (
    state: LiveActivityContent,
    finalStatus?: string,
  ): Promise<void> => {
    if (disposed || ended) return;
    const tagged: LiveActivityContent = serviceKind
      ? { ...state, serviceKind }
      : state;
    try {
      if (finalStatus) {
        ended = true;
        await finishTrackingActivity(orderId, finalStatus, tagged);
        unsubscribe?.();
        return;
      }
      if (!started) {
        const didStart = await startTrackingActivity({
          orderId,
          serviceLabel,
          state: tagged,
        });
        if (didStart) {
          started = true;
          current = tagged;
        }
        return;
      }
      current = tagged;
      await updateTrackingActivity({ orderId, serviceLabel, state: tagged });
    } catch (cause) {
      console.error("Could not synchronize the live order activity.", cause);
    }
  };

  const publishState = (state: LiveActivityContent): void => {
    current = state;
    void send(state);
  };

  const statusPatch = (event: OrderStatusEvent): Partial<LiveActivityContent> => {
    const orderStatus =
      liveActivityOrderStatusForBackendStatus(event.status) ??
      current?.orderStatus ??
      "SEARCHING";
    const vehicleModel = liveActivityVehicleModel(
      event.vehicleType,
      event.serviceTier,
    );
    const etaMinutes = liveActivityEtaMinutes(event.etaAt);
    return {
      orderStatus,
      progressRatio:
        event.routeProgress ?? liveActivityStageProgress(orderStatus),
      stageStartedAt: event.recordedAt,
      ...(event.driverName ? { driverName: event.driverName } : {}),
      ...(vehicleModel ? { vehicleModel } : {}),
      ...(event.licensePlate ? { licensePlate: event.licensePlate } : {}),
      ...(etaMinutes !== undefined ? { etaMinutes } : {}),
      ...(event.etaAt ? { etaAt: event.etaAt } : {}),
      ...(typeof event.fareAmd === "number"
        ? { finalPrice: formatLiveActivityPrice(event.fareAmd) }
        : {}),
      ...(event.remainingDistanceMeters !== undefined
        ? { distanceLeftMeters: event.remainingDistanceMeters }
        : {}),
    };
  };

  const applyLocation = (event: DriverLocationEvent): void => {
    const base =
      current ??
      ({
        orderStatus: "IN_TRIP",
        progressRatio: 0,
      } satisfies LiveActivityContent);
    const etaMinutes = liveActivityEtaMinutes(event.etaAt);
    publishState(
      mergeDefined(base, {
        ...(etaMinutes !== undefined ? { etaMinutes } : {}),
        ...(event.etaAt ? { etaAt: event.etaAt } : {}),
        ...(event.routeProgress !== undefined
          ? { progressRatio: event.routeProgress }
          : {}),
        ...(event.remainingDistanceMeters !== undefined
          ? { distanceLeftMeters: event.remainingDistanceMeters }
          : {}),
      }),
    );
  };

  unsubscribe = subscribeToDriverLocation(
    orderId,
    applyLocation,
    undefined,
    undefined,
    (event) => {
      if (event.orderId !== orderId) return;
      const patch = statusPatch(event);
      const next = mergeDefined(current ?? {
        orderStatus: patch.orderStatus ?? "SEARCHING",
        progressRatio: patch.progressRatio ?? 0,
      }, patch);
      if (terminalBackendStatuses.has(event.status)) {
        const completed = event.status === "DELIVERED" || event.status === "COMPLETED";
        if (completed) {
          const {
            etaMinutes: _etaMinutes,
            distanceLeftMeters: _distanceLeftMeters,
            ...completedState
          } = next;
          void send(
            {
              ...completedState,
              orderStatus: "COMPLETED",
              progressRatio: 1,
            },
            event.status,
          );
        } else {
          void send(next, event.status);
        }
        return;
      }
      publishState(next);
    },
  );

  return {
    publish: publishState,
    end(finalStatus, state) {
      if (ended || disposed) return;
      const fallback = state ?? current;
      if (!fallback) {
        ended = true;
        unsubscribe?.();
        return;
      }
      void send(fallback, finalStatus);
    },
    dispose() {
      disposed = true;
      unsubscribe?.();
      // Orphan cleanup: if the activity was started but never ended (app
      // killed mid-trip, backend reported no active order), sweep it now.
      if (started && !ended) {
        ended = true;
        void endAllLiveActivities();
      }
    },
  };
}

export function useOrderLiveActivity({
  orderId,
  serviceLabel,
  serviceKind,
  active = true,
}: {
  orderId: string | null | undefined;
  serviceLabel: string;
  serviceKind?: LiveActivityServiceKind;
  active?: boolean;
}): {
  publish(state: LiveActivityContent): void;
  end(finalStatus: string, state?: LiveActivityContent): void;
} {
  const trackerRef = useRef<LiveActivityTracker | null>(null);

  useEffect(() => {
    if (!active || !orderId) return;
    const tracker = createLiveActivityTracker(orderId, serviceLabel, serviceKind);
    trackerRef.current = tracker;
    return () => {
      if (trackerRef.current === tracker) trackerRef.current = null;
      tracker.dispose();
    };
  }, [active, orderId, serviceLabel, serviceKind]);

  const publish = useCallback((state: LiveActivityContent) => {
    trackerRef.current?.publish(state);
  }, []);

  const end = useCallback((finalStatus: string, state?: LiveActivityContent) => {
    trackerRef.current?.end(finalStatus, state);
  }, []);

  return { publish, end };
}
