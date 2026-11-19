export type GPSPoint = {
  latitude: number;
  longitude: number;
};

export type TelemetryFailure = "mocked" | "accuracy" | "stale" | "velocity";

const EARTH_RADIUS_METERS = 6_371_000;
export const ARRIVAL_GEOFENCE_METERS = 50;
export const MAX_ARRIVAL_ACCURACY_METERS = 50;
export const MAX_LOCATION_AGE_MS = 30_000;
export const MAX_BUFFERED_LOCATION_AGE_MS = 24 * 60 * 60 * 1_000;

const MAX_SPEED_METERS_PER_SECOND = {
  CAR: 85,
  MOTORCYCLE: 70,
  MOPED: 60,
  VAN: 70,
  SPRINTER: 70,
  TRUCK: 55,
} as const;
const MAX_REPORTED_SPEED_FACTOR = 1.5;
const MAX_GPS_JITTER_TOLERANCE_METERS = 75;

export function distanceBetweenMeters(first: GPSPoint, second: GPSPoint): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const latitude1 = radians(first.latitude);
  const latitude2 = radians(second.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitude1) *
      Math.cos(latitude2) *
      Math.sin(longitudeDelta / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function validateDriverTelemetry(input: {
  mocked: boolean;
  accuracyM: number;
  recordedAt: Date;
  reportedSpeedMps?: number;
  vehicleType: keyof typeof MAX_SPEED_METERS_PER_SECOND | null;
  previousPoint: GPSPoint | null;
  previousRecordedAt: Date | null;
  nextPoint: GPSPoint;
  now: Date;
  maxLocationAgeMs?: number;
}): TelemetryFailure | null {
  if (input.mocked) return "mocked";
  if (!Number.isFinite(input.accuracyM) || input.accuracyM < 0 || input.accuracyM > 10_000) {
    return "accuracy";
  }
  if (
    !Number.isFinite(input.recordedAt.getTime()) ||
    input.now.getTime() -
      input.recordedAt.getTime() >
      (input.maxLocationAgeMs ?? MAX_LOCATION_AGE_MS) ||
    input.recordedAt.getTime() - input.now.getTime() > 10_000
  ) {
    return "stale";
  }
  const maximumSpeed = input.vehicleType
    ? MAX_SPEED_METERS_PER_SECOND[input.vehicleType]
    : 85;
  const jitterToleranceMeters = Math.min(
    MAX_GPS_JITTER_TOLERANCE_METERS,
    Math.max(10, input.accuracyM * 1.5),
  );
  if (
    input.reportedSpeedMps !== undefined &&
    (!Number.isFinite(input.reportedSpeedMps) ||
      input.reportedSpeedMps < 0 ||
      input.reportedSpeedMps > maximumSpeed * MAX_REPORTED_SPEED_FACTOR)
  ) {
    return "velocity";
  }
  if (!input.previousPoint || !input.previousRecordedAt) return null;

  const distanceMeters = distanceBetweenMeters(
    input.previousPoint,
    input.nextPoint,
  );
  const elapsedSeconds =
    (input.recordedAt.getTime() - input.previousRecordedAt.getTime()) / 1000;
  if (elapsedSeconds < 0) return "stale";
  if (elapsedSeconds === 0) {
    return distanceMeters <= jitterToleranceMeters ? null : "velocity";
  }
  const speed = Math.max(0, distanceMeters - jitterToleranceMeters) /
    elapsedSeconds;
  return speed > maximumSpeed ? "velocity" : null;
}

export function isTrustedArrivalLocation(input: {
  driver: GPSPoint | null;
  target: GPSPoint;
  accuracyM: number | null;
  recordedAt: Date | null;
  now: Date;
}): boolean {
  if (
    !input.driver ||
    input.accuracyM === null ||
    input.accuracyM > MAX_ARRIVAL_ACCURACY_METERS ||
    !input.recordedAt ||
    input.now.getTime() - input.recordedAt.getTime() > MAX_LOCATION_AGE_MS ||
    input.recordedAt.getTime() > input.now.getTime()
  ) {
    return false;
  }
  return distanceBetweenMeters(input.driver, input.target) <= ARRIVAL_GEOFENCE_METERS;
}
