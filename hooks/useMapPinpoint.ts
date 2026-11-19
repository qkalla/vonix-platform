import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  setDestination,
  setOrigin,
  setRouteStop,
} from "@/store/vonixSlices";
import { useLanguage } from "@/services/language";
import { reverseGeocode } from "@/services/locationSearch";
import type { Coordinate, VonixPlace } from "@/type";

export type PinpointTarget =
  | { kind: "origin" }
  | { kind: "destination" }
  | { kind: "stop"; index: number };

const GEOCODE_DEBOUNCE_MS = 300;

/**
 * Drives "drag the map to drop a pin" location selection. The map viewport
 * center is the anchor; every settled camera position is reverse-geocoded so
 * the address field stays in sync with zero perceptible lag.
 */
export function useMapPinpoint() {
  const dispatch = useDispatch<AppDispatch>();
  const { language, t } = useLanguage();
  const [session, setSession] = useState<{
    target: PinpointTarget;
    focus?: Coordinate;
  } | null>(null);
  const [pin, setPin] = useState<{
    coordinate: Coordinate;
    description: string;
  } | null>(null);
  const [resolving, setResolving] = useState(false);
  const activeRef = useRef(false);
  const targetRef = useRef<PinpointTarget | null>(null);
  const latestCoordinate = useRef<Coordinate | null>(null);
  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const clearPending = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const finish = useCallback(() => {
    activeRef.current = false;
    targetRef.current = null;
    latestCoordinate.current = null;
    clearPending();
    setSession(null);
    setPin(null);
    setResolving(false);
  }, [clearPending]);

  useEffect(() => () => clearPending(), [clearPending]);

  const start = useCallback(
    (target: PinpointTarget, focus?: Coordinate) => {
      sequence.current += 1;
      clearPending();
      activeRef.current = true;
      targetRef.current = target;
      latestCoordinate.current = focus ?? null;
      setPin(null);
      setResolving(false);
      setSession({ target, focus });
    },
    [clearPending],
  );

  const handleCenterChange = useCallback(
    (coordinate: Coordinate) => {
      if (!activeRef.current) return;
      latestCoordinate.current = coordinate;
      if (timer.current) clearTimeout(timer.current);
      const currentSequence = ++sequence.current;
      timer.current = setTimeout(() => {
        timer.current = null;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setResolving(true);
        reverseGeocode(coordinate, language, controller.signal)
          .then((address) => {
            if (currentSequence !== sequence.current || !activeRef.current) {
              return;
            }
            setPin({
              coordinate,
              description: address.description,
            });
            setResolving(false);
          })
          .catch((cause: unknown) => {
            if (
              controller.signal.aborted ||
              currentSequence !== sequence.current ||
              !activeRef.current
            ) {
              return;
            }
            console.warn("Could not resolve the pinned map address.", cause);
            setPin({
              coordinate,
              description: t("search.pinnedLocation"),
            });
            setResolving(false);
          });
      }, GEOCODE_DEBOUNCE_MS);
    },
    [language, t],
  );

  const cancel = useCallback(() => {
    sequence.current += 1;
    finish();
  }, [finish]);

  const confirm = useCallback((): VonixPlace | null => {
    const target = targetRef.current;
    const coordinate = latestCoordinate.current ?? pin?.coordinate;
    if (!target || !coordinate) return null;
    const place: VonixPlace = {
      location: coordinate,
      description: pin?.description ?? t("search.pinnedLocation"),
    };
    if (target.kind === "stop") {
      dispatch(setRouteStop({ index: target.index, place }));
    } else {
      dispatch(target.kind === "origin" ? setOrigin(place) : setDestination(place));
    }
    finish();
    return place;
  }, [dispatch, finish, pin, t]);

  return {
    active: session !== null,
    target: session?.target ?? null,
    focus: session?.focus,
    description: pin?.description ?? null,
    resolving,
    start,
    handleCenterChange,
    confirm,
    cancel,
  };
}
