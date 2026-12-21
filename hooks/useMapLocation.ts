import { useCallback, useEffect, useState } from "react";
import * as Location from "expo-location";
import type { Coordinate } from "@/type";

const toCoordinate = (position: Location.LocationObject): Coordinate => ({
  lat: position.coords.latitude,
  lng: position.coords.longitude,
});

const isCurrentLocationUnavailable = (cause: unknown) =>
  cause instanceof Error &&
  (cause.message.includes("LocationUnavailable") ||
    cause.message.includes("kCLErrorDomain error 0"));

export function useMapLocation() {
  const [location, setLocation] = useState<Coordinate | null>(null);

  useEffect(() => {
    let mounted = true;
    let subscription: Location.LocationSubscription | undefined;

    const startWatching = async () => {
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted) return;

        const cached = await Location.getLastKnownPositionAsync();
        if (cached && mounted) setLocation(toCoordinate(cached));

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (mounted) setLocation(toCoordinate(current));

        const nextSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            distanceInterval: 50,
            timeInterval: 15000,
          },
          (position) => {
            // A malformed native payload must never throw inside the location
            // event callback — that path bypasses every JS try/catch.
            try {
              if (mounted) setLocation(toCoordinate(position));
            } catch (cause) {
              console.warn("Ignored a malformed location fix.", cause);
            }
          },
        );
        if (mounted) subscription = nextSubscription;
        else nextSubscription.remove();
      } catch (cause) {
        if (!isCurrentLocationUnavailable(cause)) {
          console.warn("Map location is unavailable.", cause);
        }
      }
    };

    void startWatching();
    return () => {
      mounted = false;
      subscription?.remove();
    };
  }, []);

  const locate = useCallback(async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;

    try {
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const point = toCoordinate(position);
      setLocation(point);
      return point;
    } catch (cause) {
      if (isCurrentLocationUnavailable(cause)) return null;
      throw cause;
    }
  }, []);

  return { location, locate };
}
