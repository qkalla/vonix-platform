import type { Coordinate, VonixPlace } from "@/type";

export type AddressSource = "gps" | "manual" | "pin";
export type AddressTarget = "pickup" | "dropoff";

export interface AddressEntry {
  coordinate: Coordinate;
  description: string;
  source: AddressSource;
  requestId: number;
}

export interface AddressState {
  pickup: AddressEntry | null;
  dropoff: AddressEntry | null;
}

export function createAddressState(): AddressState {
  return { pickup: null, dropoff: null };
}

const GENERIC_CITY = "Yerevan, Armenia";

function isGenericCity(description: string): boolean {
  return description.trim().toLowerCase() === GENERIC_CITY.toLowerCase();
}

function hasStreetAddress(description: string): boolean {
  return description.includes(",") && description.trim().length > GENERIC_CITY.length;
}

function canOverwrite(current: AddressEntry | null, incoming: AddressSource): boolean {
  if (!current) return true;
  if (incoming === "manual") return true;
  if (incoming === "pin" && (current.source === "gps" || current.source === "pin")) return true;
  if (incoming === "gps" && current.source === "gps") return true;
  return false;
}

export type AddressAction =
  | { type: "SET_GPS"; target: AddressTarget; payload: VonixPlace }
  | { type: "SET_MANUAL"; target: AddressTarget; payload: VonixPlace }
  | { type: "SET_PIN"; target: AddressTarget; payload: { coordinate: Coordinate; requestId: number } }
  | {
      type: "GEOCODE_RESULT";
      target: AddressTarget;
      payload: { requestId: number; description: string | null };
    }
  | { type: "CLEAR"; target: AddressTarget };

export function addressReducer(
  state: AddressState,
  action: AddressAction,
): AddressState {
  const next = { ...state };
  const target = action.target;
  const current = next[target];

  switch (action.type) {
    case "SET_GPS": {
      if (canOverwrite(current, "gps")) {
        next[target] = {
          coordinate: action.payload.location,
          description: action.payload.description,
          source: "gps",
          requestId: Date.now(),
        };
      }
      return next;
    }
    case "SET_MANUAL": {
      if (canOverwrite(current, "manual")) {
        next[target] = {
          coordinate: action.payload.location,
          description: action.payload.description,
          source: "manual",
          requestId: Date.now(),
        };
      }
      return next;
    }
    case "SET_PIN": {
      if (
        canOverwrite(current, "pin") &&
        (!current || action.payload.requestId >= current.requestId)
      ) {
        next[target] = {
          coordinate: action.payload.coordinate,
          description: current?.description ?? "",
          source: "pin",
          requestId: action.payload.requestId,
        };
      }
      return next;
    }
    case "GEOCODE_RESULT": {
      if (
        current &&
        current.source === "pin" &&
        current.requestId === action.payload.requestId
      ) {
        const description = action.payload.description?.trim();
        if (description && description.length > 0) {
          if (
            isGenericCity(description) &&
            current.description &&
            hasStreetAddress(current.description)
          ) {
            return next;
          }
          next[target] = {
            ...current,
            description,
          };
        }
      }
      return next;
    }
    case "CLEAR": {
      next[target] = null;
      return next;
    }
  }
}

/**
 * Debounces pin geocoding by 350 ms with a monotonic requestId. Returns a
 * function that schedules the geocode and an id that callers can match against
 * GEOCODE_RESULT actions. Only the most recent pending request survives.
 */
export function createPinGeocoder() {
  let pendingId = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    schedule: (
      onGeocode: (requestId: number) => void | Promise<void>,
    ): number => {
      if (timer) clearTimeout(timer);
      const requestId = ++pendingId;
      timer = setTimeout(() => {
        timer = null;
        void onGeocode(requestId);
      }, 350);
      return requestId;
    },
    cancel: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    get nextId(): number {
      return pendingId;
    },
  };
}
