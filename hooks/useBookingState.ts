import { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  selectDestination,
  selectOrigin,
  selectService,
  setDestination,
  setOrigin,
  setService,
  swapRouteEndpoints,
} from "@/store/vonixSlices";
import { reverseGeocode } from "@/services/locationSearch";
import type { Coordinate, VonixPlace } from "@/type";

export type AddressSource = "gps" | "manual" | "pin";

const GEOCODE_DEBOUNCE_MS = 350;

interface BookingAddress {
  place: VonixPlace | null;
  source: AddressSource | null;
}

export function useBookingState() {
  const dispatch = useDispatch<AppDispatch>();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);

  const [originSource, setOriginSource] = useState<AddressSource | null>(null);
  const [destinationSource, setDestinationSource] = useState<AddressSource | null>(null);

  const sequence = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [pinResolving, setPinResolving] = useState(false);
  const [pinPlace, setPinPlace] = useState<{ coordinate: Coordinate; description: string } | null>(null);

  const clearPending = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => () => clearPending(), [clearPending]);

  const setOriginWithSource = useCallback(
    (place: VonixPlace | null, source: AddressSource) => {
      dispatch(setOrigin(place));
      setOriginSource(source);
    },
    [dispatch],
  );

  const setDestinationWithSource = useCallback(
    (place: VonixPlace | null, source: AddressSource) => {
      dispatch(setDestination(place));
      setDestinationSource(source);
    },
    [dispatch],
  );

  const setServiceWithSource = useCallback(
    (next: "taxi" | "moped" | "cargo") => {
      dispatch(setService(next));
    },
    [dispatch],
  );

  const handleSwapEndpoints = useCallback(() => {
    dispatch(swapRouteEndpoints());
    const nextOriginSource = destinationSource ?? null;
    const nextDestinationSource = originSource ?? null;
    setOriginSource(nextOriginSource);
    setDestinationSource(nextDestinationSource);
  }, [dispatch, destinationSource, originSource]);

  const setPin = useCallback((coordinate: Coordinate) => {
    sequence.current += 1;
    clearPending();
    setPinResolving(false);
    setPinPlace(null);
    const currentSequence = ++sequence.current;
    timer.current = setTimeout(() => {
      timer.current = null;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setPinResolving(true);
      reverseGeocode(coordinate, "en", controller.signal)
        .then((address) => {
          if (currentSequence !== sequence.current) return;
          setPinPlace({ coordinate, description: address.description });
          setPinResolving(false);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted || currentSequence !== sequence.current) return;
          setPinPlace({ coordinate, description: "Pinned location" });
          setPinResolving(false);
        });
    }, GEOCODE_DEBOUNCE_MS);
  }, [clearPending]);

  const confirmPin = useCallback(() => {
    if (!pinPlace) return null;
    const place: VonixPlace = {
      location: pinPlace.coordinate,
      description: pinPlace.description,
    };
    dispatch(setOrigin(place));
    setOriginSource("pin");
    setPinPlace(null);
    setPinResolving(false);
    clearPending();
    return place;
  }, [dispatch, pinPlace, clearPending]);

  const cancelPin = useCallback(() => {
    sequence.current += 1;
    clearPending();
    setPinPlace(null);
    setPinResolving(false);
  }, [clearPending]);

  return {
    origin,
    originSource,
    destination,
    destinationSource,
    service,
    pinResolving,
    pinPlace,
    setOrigin: setOriginWithSource,
    setDestination: setDestinationWithSource,
    setService: setServiceWithSource,
    swapRouteEndpoints: handleSwapEndpoints,
    setPin,
    confirmPin,
    cancelPin,
  };
}
