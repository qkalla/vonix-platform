import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import type { AppLanguage } from "@/services/language";
import { reverseGeocode } from "@/services/locationSearch";
import type { VonixPlace } from "@/type";

const LAST_ORIGIN_KEY = "vonix.passenger.lastOrigin";

/** Shown instead of raw "lat, lng" coordinates when no address resolves. */
const CURRENT_LOCATION_LABEL: Record<AppLanguage, string> = {
  en: "My current location",
  ru: "Моё местоположение",
  hy: "Իմ ընթացիկ վայրը",
  fr: "Ma position actuelle",
};

export type AutoOriginStatus = "idle" | "locating" | "ready" | "denied" | "unavailable";

type AutoOriginState = {
  place: VonixPlace | null;
  status: AutoOriginStatus;
};

function isUsablePlace(value: unknown): value is VonixPlace {
  const candidate = value as Partial<VonixPlace> | null | undefined;
  const point = candidate?.location;
  return (
    typeof candidate?.description === "string" &&
    candidate.description.trim().length > 0 &&
    // Never reuse a cached raw "lat, lng" fallback as an address label.
    !/^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/.test(candidate.description) &&
    typeof point?.lat === "number" &&
    Number.isFinite(point.lat) &&
    typeof point?.lng === "number" &&
    Number.isFinite(point.lng)
  );
}

let snapshot: AutoOriginState = { place: null, status: "locating" };
const listeners = new Set<(state: AutoOriginState) => void>();

function publish(next: AutoOriginState) {
  snapshot = next;
  listeners.forEach((listener) => listener(next));
}

export function getAutoOriginSnapshot(): AutoOriginState {
  return snapshot;
}

export function subscribeAutoOrigin(listener: (state: AutoOriginState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function loadCachedOrigin(): Promise<VonixPlace | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_ORIGIN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isUsablePlace(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function rememberOrigin(place: VonixPlace): Promise<void> {
  try {
    await AsyncStorage.setItem(LAST_ORIGIN_KEY, JSON.stringify(place));
  } catch {
    // Caching is a nicety; resolution still works without it.
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

/**
 * Automatic pickup resolution: cached label → last known position → balanced
 * GPS fix (6 s ceiling) → reverse geocode (4 s ceiling). Never invents an
 * address; when the fix fails the status is `denied` or `unavailable`.
 */
export function useAutoOrigin({
  language,
  enabled = true,
  shouldOverwriteOnResume = () => true,
  onResolved,
}: {
  language: AppLanguage;
  enabled?: boolean;
  /**
   * Guard consulted before a background-resume GPS fix overwrites the current
   * pickup. Booking screens pass a check so a user-selected pickup (or an
   * active route) is never clobbered by GPS when the app returns to foreground.
   */
  shouldOverwriteOnResume?: () => boolean;
  onResolved?: (place: VonixPlace) => void;
}) {
  const [state, setState] = useState<AutoOriginState>(() => snapshot);

  useEffect(() => subscribeAutoOrigin(setState), []);

  const languageRef = useRef(language);
  const resolvedRef = useRef(onResolved);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    resolvedRef.current = onResolved;
  }, [onResolved]);

  const resolveNow = useCallback(async () => {
    const cached = await loadCachedOrigin();
    publish(cached ? { place: cached, status: "ready" } : { ...getAutoOriginSnapshot(), status: "locating" });

    try {
      const permission = await Location.getForegroundPermissionsAsync();
      const granted = permission.granted
        ? permission
        : await Location.requestForegroundPermissionsAsync();
      if (!granted.granted) {
        publish({ place: null, status: "denied" });
        return;
      }

      const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60 * 1000 });
      const accurate = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        6_000,
      );
      const fix = accurate ?? lastKnown;
      if (!fix) {
        publish({ place: null, status: "unavailable" });
        return;
      }

      const coords = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      const resolved = await withTimeout(
        reverseGeocode(coords, languageRef.current).catch(() => null),
        4_000,
      );
      let place: VonixPlace | null =
        resolved && isUsablePlace(resolved) ? resolved : null;
      if (!place) {
        // Native geocoder is offline-capable — better than raw coordinates.
        const nativeResults = await withTimeout(
          Location.reverseGeocodeAsync({
            latitude: coords.lat,
            longitude: coords.lng,
          }).catch(() => null),
          3_000,
        );
        const native = nativeResults?.[0];
        const nativeLabel = [native?.name, native?.street, native?.city]
          .map((part) => part?.trim())
          .filter(Boolean)
          .join(", ");
        if (nativeLabel) {
          place = { location: coords, description: nativeLabel };
        }
      }
      if (!place) {
        place = {
          location: coords,
          description:
            CURRENT_LOCATION_LABEL[languageRef.current] ?? "My current location",
        };
      }
      publish({ place, status: "ready" });
      void rememberOrigin(place);
      resolvedRef.current?.(place);
    } catch {
      publish({ place: null, status: "unavailable" });
    }
  }, [languageRef, resolvedRef]);

  const shouldOverwriteRef = useRef(shouldOverwriteOnResume);
  useEffect(() => {
    shouldOverwriteRef.current = shouldOverwriteOnResume;
  }, [shouldOverwriteOnResume]);

  useEffect(() => {
    if (!enabled) return;
    void resolveNow();
    const subscription = AppState.addEventListener("change", (next) => {
      // Never overwrite a deliberate pick / active route on resume — only a
      // genuine foreground return with no route in progress may refresh GPS.
      if (next === "active" && shouldOverwriteRef.current()) void resolveNow();
    });
    return () => subscription.remove();
  }, [enabled, resolveNow]);

  return { ...state, resolveNow };
}
