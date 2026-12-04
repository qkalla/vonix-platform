export type GeographicCoordinate = {
  latitude: number;
  longitude: number;
};

/**
 * Republic of Armenia coverage bounds (all 11 marzes):
 * lat 38.84–41.30, lng 43.44–46.63. Yerevan sits inside this box;
 * callers needing city-level precision should use ServiceZone data.
 */
export const ARMENIA_BOUNDS = {
  minLatitude: 38.84,
  maxLatitude: 41.3,
  minLongitude: 43.44,
  maxLongitude: 46.63,
} as const;

/** @deprecated Use ARMENIA_BOUNDS — kept for backwards compatibility. */
const yerevanBounds = ARMENIA_BOUNDS;

export function isWithinArmenia(coordinate: GeographicCoordinate): boolean {
  return (
    coordinate.latitude >= ARMENIA_BOUNDS.minLatitude &&
    coordinate.latitude <= ARMENIA_BOUNDS.maxLatitude &&
    coordinate.longitude >= ARMENIA_BOUNDS.minLongitude &&
    coordinate.longitude <= ARMENIA_BOUNDS.maxLongitude
  );
}

export function randomArmeniaCoordinate(
  random: () => number = Math.random,
): GeographicCoordinate {
  const latitudeRange =
    ARMENIA_BOUNDS.maxLatitude - ARMENIA_BOUNDS.minLatitude;
  const longitudeRange =
    ARMENIA_BOUNDS.maxLongitude - ARMENIA_BOUNDS.minLongitude;
  const latitudeSample = random();
  const longitudeSample = random();
  if (
    !Number.isFinite(latitudeSample) ||
    !Number.isFinite(longitudeSample) ||
    latitudeSample < 0 ||
    latitudeSample >= 1 ||
    longitudeSample < 0 ||
    longitudeSample >= 1
  ) {
    throw new RangeError("Coordinate random source must return values in [0, 1).");
  }
  return {
    latitude:
      ARMENIA_BOUNDS.minLatitude + latitudeSample * latitudeRange,
    longitude:
      ARMENIA_BOUNDS.minLongitude + longitudeSample * longitudeRange,
  };
}

/** @deprecated Use randomArmeniaCoordinate. */
export const randomYerevanCoordinate = randomArmeniaCoordinate;
void yerevanBounds;
