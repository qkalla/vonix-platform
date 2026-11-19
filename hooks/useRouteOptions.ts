import { useEffect, useMemo, useState } from "react";
import type { MapRoutingService } from "@/config";
import {
  requestRouteOptions,
  type OSRMRoute,
  type RouteOption,
} from "@/services/mapRouting";
import type { Coordinate } from "@/type";

const NO_STOPS: Coordinate[] = [];

/**
 * Fetches alternative routes for a trip and lets the driver switch between
 * them. Returns the currently selected route in the same OSRMRoute shape the
 * rest of the dashboard already consumes.
 */
export function useRouteOptions(
  service: MapRoutingService,
  origin: Coordinate | null,
  destination: Coordinate | null,
  stops: Coordinate[] = NO_STOPS,
): {
  route: OSRMRoute | null;
  options: RouteOption[];
  selectedIndex: number;
  selectRoute: (index: number) => void;
} {
  const [state, setState] = useState<{
    key: string;
    options: RouteOption[];
  } | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const key =
    origin && destination
      ? `${service}:${origin.lat},${origin.lng}:${stops
          .map(({ lat, lng }) => `${lat},${lng}`)
          .join(";")}:${destination.lat},${destination.lng}`
      : "";

  useEffect(() => {
    setSelectedIndex(0);
    if (!origin || !destination) return;
    const controller = new AbortController();
    void requestRouteOptions(
      service,
      origin,
      destination,
      controller.signal,
      stops,
    )
      .then((options) => {
        if (!controller.signal.aborted) setState({ key, options });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load route options.", cause);
        setState({ key, options: [] });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const options = useMemo(
    () => (state && state.key === key ? state.options : []),
    [key, state],
  );
  const route = options[selectedIndex] ?? null;

  return {
    route,
    options,
    selectedIndex,
    selectRoute: (index: number) => {
      if (index >= 0 && index < options.length) setSelectedIndex(index);
    },
  };
}
