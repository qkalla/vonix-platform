import type { VonixPlace } from "@/type";

export function isValidBookingPlace(
  place: VonixPlace | null | undefined,
): place is VonixPlace {
  return Boolean(
    place &&
      typeof place.description === "string" &&
      place.description.trim().length > 0 &&
      Number.isFinite(place.location.lat) &&
      place.location.lat >= -90 &&
      place.location.lat <= 90 &&
      Number.isFinite(place.location.lng) &&
      place.location.lng >= -180 &&
      place.location.lng <= 180,
  );
}
