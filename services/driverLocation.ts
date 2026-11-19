import * as Location from "expo-location";

const locationUnavailableMessage =
  "Location is temporarily unavailable. Turn on Location Services, allow Vonix location access, then retry.";
export const DRIVER_LOCATION_MAX_AGE_MS = 30_000;
const locationTimeoutMs = 30_000;

export function driverLocationErrorMessage(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : "";
  if (
    /LocationUnavailable|Cannot obtain current location|kCLErrorDomain|FunctionCallException/i.test(
      message,
    )
  ) {
    return locationUnavailableMessage;
  }
  return "Could not read your location. Check Location Services and retry.";
}

export async function getDriverPosition(): Promise<Location.LocationObject> {
  try {
    if (!(await Location.hasServicesEnabledAsync())) {
      throw new Error("Location Services are disabled.");
    }

    const cached = await Location.getLastKnownPositionAsync({
      maxAge: DRIVER_LOCATION_MAX_AGE_MS,
      requiredAccuracy: 1_000,
    });
    if (cached) return cached;

    try {
      return await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
    } catch {
      return await new Promise<Location.LocationObject>(
        (resolve, reject) => {
          let settled = false;
          let subscription: Location.LocationSubscription | undefined;
          const timeout = setTimeout(
            () => {
              if (settled) return;
              settled = true;
              subscription?.remove();
              reject(new Error("Location lookup timed out."));
            },
            locationTimeoutMs,
          );
          void Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.Balanced,
              distanceInterval: 0,
              timeInterval: 2_000,
            },
            (position) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              subscription?.remove();
              resolve(position);
            },
          )
            .then((watcher) => {
              if (settled) watcher.remove();
              else subscription = watcher;
            })
            .catch((cause: unknown) => {
              if (settled) return;
              settled = true;
              clearTimeout(timeout);
              subscription?.remove();
              reject(
                cause instanceof Error
                  ? cause
                  : new Error("Location watcher could not start."),
              );
            });
        },
      );
    }
  } catch (cause) {
    throw new Error(driverLocationErrorMessage(cause), { cause });
  }
}
