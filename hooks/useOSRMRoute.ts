import { useEffect, useState } from "react";
import type { MapRoutingService } from "@/config";
import { requestOSRMRoute, type OSRMRoute } from "@/services/mapRouting";
import type { Coordinate } from "@/type";

const NO_STOPS: Coordinate[] = [];

export function useOSRMRoute(
  service: MapRoutingService,
  origin: Coordinate | null,
  destination: Coordinate | null,
  stops: Coordinate[] = NO_STOPS,
  includeSteps = false,
): OSRMRoute | null {
  const [routeState, setRouteState] = useState<{
    key: string;
    route: OSRMRoute | null;
  } | null>(null);
  const key =
    origin && destination
      ? `${service}:${origin.lat},${origin.lng}:${stops
          .map(({ lat, lng }) => `${lat},${lng}`)
          .join(";")}:${destination.lat},${destination.lng}:steps=${includeSteps}`
      : "";

  useEffect(() => {
    if (!origin || !destination) return;
    const controller = new AbortController();
    void requestOSRMRoute(
      service,
      origin,
      destination,
      controller.signal,
      stops,
      includeSteps,
    )
      .then((route) => {
        if (!controller.signal.aborted) setRouteState({ key, route });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load the configured OSRM route.", cause);
        setRouteState({ key, route: null });
      });
    return () => controller.abort();
  }, [destination, includeSteps, key, origin, service, stops]);

  return key && routeState?.key === key ? routeState.route : null;
}
