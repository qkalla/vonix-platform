import type { Coordinate } from "@/type";

const EARTH_RADIUS_METERS = 6_371_000;

export function getApproachZoomLevel(distanceMeters: number): number {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error("Pickup distance must be a finite non-negative number.");
  }
  if (distanceMeters > 1_000) return 14.5;
  if (distanceMeters > 500) return 15.5;
  if (distanceMeters >= 200) return 16.5;
  if (distanceMeters >= 100) return 17;
  return 18;
}

export function normalizeHeading(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

export function headingRelativeToMap(
  headingDegrees: number,
  mapBearingDegrees: number,
): number {
  return normalizeHeading(headingDegrees - mapBearingDegrees);
}

export function shortestHeadingDelta(from: number, to: number): number {
  return ((normalizeHeading(to) - normalizeHeading(from) + 540) % 360) - 180;
}

export function bearingBetween(from: Coordinate, to: Coordinate): number {
  const fromLatitude = (from.lat * Math.PI) / 180;
  const toLatitude = (to.lat * Math.PI) / 180;
  const longitudeDelta = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x =
    Math.cos(fromLatitude) * Math.sin(toLatitude) -
    Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  return normalizeHeading((Math.atan2(y, x) * 180) / Math.PI);
}

export function destinationPoint(
  origin: Coordinate,
  distanceMeters: number,
  bearingDegrees: number,
): Coordinate {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error("Vehicle dead-reckoning distance must be non-negative.");
  }
  if (!Number.isFinite(bearingDegrees)) {
    throw new Error("Vehicle bearing must be finite.");
  }

  const angularDistance = distanceMeters / EARTH_RADIUS_METERS;
  const bearing = (bearingDegrees * Math.PI) / 180;
  const latitude = (origin.lat * Math.PI) / 180;
  const longitude = (origin.lng * Math.PI) / 180;
  const nextLatitude = Math.asin(
    Math.sin(latitude) * Math.cos(angularDistance) +
      Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearing),
  );
  const nextLongitude =
    longitude +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitude),
      Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(nextLatitude),
    );

  return {
    lat: (nextLatitude * 180) / Math.PI,
    lng: ((((nextLongitude * 180) / Math.PI) + 540) % 360) - 180,
  };
}
