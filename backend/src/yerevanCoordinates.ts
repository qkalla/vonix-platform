export type GeographicCoordinate = {
  latitude: number;
  longitude: number;
};

const yerevanBounds = {
  minLatitude: 40.14,
  maxLatitude: 40.22,
  minLongitude: 44.44,
  maxLongitude: 44.57,
};

export function randomYerevanCoordinate(
  random: () => number = Math.random,
): GeographicCoordinate {
  const latitudeRange =
    yerevanBounds.maxLatitude - yerevanBounds.minLatitude;
  const longitudeRange =
    yerevanBounds.maxLongitude - yerevanBounds.minLongitude;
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
      yerevanBounds.minLatitude + latitudeSample * latitudeRange,
    longitude:
      yerevanBounds.minLongitude + longitudeSample * longitudeRange,
  };
}
