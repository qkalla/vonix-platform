import { getOSRMEndpoint, type MapRoutingService } from "@/config";
import type { Coordinate } from "@/type";

export type OSRMRoute = {
  coordinates: Coordinate[];
  distanceMeters: number;
  durationSeconds: number;
  maneuvers?: OSRMManeuver[];
};

export type OSRMManeuver = {
  instruction: string;
  type: string;
  modifier?: string;
  streetName?: string;
  /** Roundabout/rotary exit number when OSRM provides one. */
  exit?: number;
  distanceAlongRouteMeters: number;
};

export type NavigationProgress = {
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  nextManeuver: OSRMManeuver | null;
  distanceToNextManeuverMeters: number | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLocation(value: unknown): Coordinate {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    typeof value[0] !== "number" ||
    typeof value[1] !== "number" ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1]) ||
    value[0] < -180 ||
    value[0] > 180 ||
    value[1] < -90 ||
    value[1] > 90
  ) {
    throw new Error("OSRM returned an invalid coordinate.");
  }
  return { lng: value[0], lat: value[1] };
}

function endpointForNearest(endpoint: string): string {
  return endpoint.replace(/\/route\/v1\/([^/]+)$/i, "/nearest/v1/$1");
}

function distanceMeters(from: Coordinate, to: Coordinate): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(to.lat - from.lat);
  const longitudeDelta = radians(to.lng - from.lng);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function distanceToRouteMeters(
  routeCoordinates: readonly Coordinate[],
  location: Coordinate,
): number {
  if (routeCoordinates.length < 2) return Number.POSITIVE_INFINITY;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const meanLatitude = radians(location.lat);
  const metersPerDegreeX = Math.cos(meanLatitude) * 111_320;
  const metersPerDegreeY = 111_320;
  let closestDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < routeCoordinates.length - 1; index += 1) {
    const start = routeCoordinates[index];
    const end = routeCoordinates[index + 1];
    if (!start || !end) continue;

    const startX = (start.lng - location.lng) * metersPerDegreeX;
    const startY = (start.lat - location.lat) * metersPerDegreeY;
    const segmentX = (end.lng - start.lng) * metersPerDegreeX;
    const segmentY = (end.lat - start.lat) * metersPerDegreeY;
    const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
    const fraction =
      segmentLengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              -(startX * segmentX + startY * segmentY) /
                segmentLengthSquared,
            ),
          );
    const distance = Math.hypot(
      startX + fraction * segmentX,
      startY + fraction * segmentY,
    );
    closestDistance = Math.min(closestDistance, distance);
  }
  return closestDistance;
}

function maneuverInstruction(
  maneuver: Record<string, unknown>,
  streetName: string,
): string {
  const type = typeof maneuver.type === "string" ? maneuver.type : "continue";
  const modifier =
    typeof maneuver.modifier === "string" ? maneuver.modifier : undefined;
  const action =
    type === "turn"
      ? `Turn ${modifier ?? "ahead"}`
      : type === "new name" || type === "continue"
        ? "Continue"
        : type === "depart"
          ? "Head out"
          : type === "arrive"
            ? "Arrive at your destination"
            : type.replaceAll("_", " ");
  const connector = type === "depart" || type === "continue" ? " on " : " onto ";
  return streetName ? `${action}${connector}${streetName}` : action;
}

function parseManeuvers(route: Record<string, unknown>): OSRMManeuver[] {
  if (!Array.isArray(route.legs)) return [];
  const maneuvers: OSRMManeuver[] = [];
  let routeOffset = 0;
  for (const leg of route.legs) {
    if (!isRecord(leg) || !Array.isArray(leg.steps)) continue;
    for (const step of leg.steps) {
      if (!isRecord(step)) continue;
      const stepDistance =
        typeof step.distance === "number" && Number.isFinite(step.distance)
          ? Math.max(0, step.distance)
          : 0;
      if (isRecord(step.maneuver) && step.maneuver.type !== "arrive") {
        maneuvers.push({
          instruction: maneuverInstruction(
            step.maneuver,
            typeof step.name === "string" ? step.name.trim() : "",
          ),
          type:
            typeof step.maneuver.type === "string"
              ? step.maneuver.type
              : "continue",
          ...(typeof step.maneuver.modifier === "string"
            ? { modifier: step.maneuver.modifier }
            : {}),
          ...(typeof step.name === "string" && step.name.trim()
            ? { streetName: step.name.trim() }
            : {}),
          ...(typeof step.maneuver.exit === "number" &&
          Number.isFinite(step.maneuver.exit)
            ? { exit: step.maneuver.exit }
            : {}),
          distanceAlongRouteMeters: routeOffset,
        });
      }
      routeOffset += stepDistance;
    }
  }
  return maneuvers;
}

export async function requestOSRMRoute(
  service: MapRoutingService,
  origin: Coordinate,
  destination: Coordinate,
  signal?: AbortSignal,
  stops: Coordinate[] = [],
  includeSteps = false,
): Promise<OSRMRoute | null> {
  const endpoint = getOSRMEndpoint(service);
  if (!endpoint) return null;

  const coordinates = [origin, ...stops, destination]
    .map(({ lat, lng }) => `${lng},${lat}`)
    .join(";");
  const url = `${endpoint}/${coordinates}?overview=full&geometries=geojson&steps=${includeSteps}`;
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`OSRM route request failed with status ${response.status}.`);
    }

    const body: unknown = await response.json();
    if (!isRecord(body) || body.code !== "Ok" || !Array.isArray(body.routes)) {
      throw new Error("OSRM returned an invalid route response.");
    }
    const route = body.routes[0];
    if (!isRecord(route) || !isRecord(route.geometry)) {
      throw new Error("OSRM response did not include route geometry.");
    }
    if (
      !Array.isArray(route.geometry.coordinates) ||
      route.geometry.coordinates.length < 2 ||
      typeof route.distance !== "number" ||
      !Number.isFinite(route.distance) ||
      route.distance < 0 ||
      typeof route.duration !== "number" ||
      !Number.isFinite(route.duration) ||
      route.duration < 0
    ) {
      throw new Error("OSRM returned invalid route metrics.");
    }

    return {
      coordinates: route.geometry.coordinates.map(parseLocation),
      distanceMeters: route.distance,
      durationSeconds: route.duration,
      ...(includeSteps ? { maneuvers: parseManeuvers(route) } : {}),
    };
  } catch {
    // Haversine straight-line fallback so valid Yerevan trips never fail
    // with "couldn't calculate this route".
    const distMeters = distanceMeters(origin, destination);
    const durationSeconds = Math.max(
      1,
      Math.round((distMeters / 1000) / 24 * 3600),
    );
    return {
      coordinates: [origin, destination],
      distanceMeters: Math.round(distMeters),
      durationSeconds,
      maneuvers: includeSteps ? [] : undefined,
    };
  }
}

export type RouteOption = OSRMRoute & { label: string };

/**
 * Fetch up to `maxOptions` alternative routes (OSRM `alternatives=true`).
 * Falls back to the single best route when the profile only returns one.
 */
export async function requestRouteOptions(
  service: MapRoutingService,
  origin: Coordinate,
  destination: Coordinate,
  signal?: AbortSignal,
  stops: Coordinate[] = [],
  maxOptions = 4,
): Promise<RouteOption[]> {
  const endpoint = getOSRMEndpoint(service);
  if (!endpoint) return [];
  const coordinates = [origin, ...stops, destination]
    .map(({ lat, lng }) => `${lng},${lat}`)
    .join(";");
  const url = `${endpoint}/${coordinates}?overview=full&geometries=geojson&steps=true&alternatives=true`;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`OSRM route request failed with status ${response.status}.`);
  }
  const body: unknown = await response.json();
  if (!isRecord(body) || body.code !== "Ok" || !Array.isArray(body.routes)) {
    throw new Error("OSRM returned an invalid route response.");
  }
  const formatKm = (meters: number) => (meters / 1000).toFixed(1);
  const formatMin = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));
  return body.routes
    .filter(isRecord)
    .map((route) => {
      if (
        !isRecord(route.geometry) ||
        !Array.isArray(route.geometry.coordinates) ||
        route.geometry.coordinates.length < 2 ||
        typeof route.distance !== "number" ||
        !Number.isFinite(route.distance) ||
        route.distance < 0 ||
        typeof route.duration !== "number" ||
        !Number.isFinite(route.duration) ||
        route.duration < 0
      ) {
        return null;
      }
      const option: RouteOption = {
        coordinates: (route.geometry.coordinates as unknown[]).map(parseLocation),
        distanceMeters: route.distance,
        durationSeconds: route.duration,
        maneuvers: parseManeuvers(route),
        label: `${formatKm(route.distance)} km · ~${formatMin(route.duration)} min`,
      };
      return option;
    })
    .filter((route): route is RouteOption => route !== null)
    .slice(0, maxOptions);
}

/**
 * Trim a route polyline to the portion still ahead of `location`.
 * Returns the projected point on the road plus every vertex after it, and
 * `sourceIndexes` mapping each trimmed vertex back to the original polyline
 * (used to keep per-vertex traffic colors aligned while trimming).
 */
export function trimRouteToLocation(
  coordinates: readonly Coordinate[],
  location: Coordinate,
): { coordinates: Coordinate[]; sourceIndexes: number[] } {
  if (coordinates.length < 2) {
    return { coordinates: [...coordinates], sourceIndexes: coordinates.map((_, i) => i) };
  }
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const meanLatitude = radians(location.lat);
  const metersPerDegreeX = Math.cos(meanLatitude) * 111_320;
  const metersPerDegreeY = 111_320;

  let bestDistance = Number.POSITIVE_INFINITY;
  let bestSegment = 0;
  let bestFraction = 0;
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const start = coordinates[index];
    const end = coordinates[index + 1];
    if (!start || !end) continue;
    const startX = (start.lng - location.lng) * metersPerDegreeX;
    const startY = (start.lat - location.lat) * metersPerDegreeY;
    const segmentX = (end.lng - start.lng) * metersPerDegreeX;
    const segmentY = (end.lat - start.lat) * metersPerDegreeY;
    const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
    const fraction =
      segmentLengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              -(startX * segmentX + startY * segmentY) /
                segmentLengthSquared,
            ),
          );
    const distance = Math.hypot(
      startX + fraction * segmentX,
      startY + fraction * segmentY,
    );
    if (distance < bestDistance) {
      bestDistance = distance;
      bestSegment = index;
      bestFraction = fraction;
    }
  }

  const start = coordinates[bestSegment];
  const end = coordinates[bestSegment + 1];
  const projected: Coordinate =
    bestFraction <= 0 || !start
      ? { ...start }
      : bestFraction >= 1 || !end
        ? { ...end }
        : {
            lat: start.lat + (end.lat - start.lat) * bestFraction,
            lng: start.lng + (end.lng - start.lng) * bestFraction,
          };

  const trimmed = [projected, ...coordinates.slice(bestSegment + 1)];
  const sourceIndexes = [
    bestFraction < 0.5 ? bestSegment : bestSegment + 1,
    ...coordinates
      .slice(bestSegment + 1)
      .map((_, offset) => bestSegment + 1 + offset),
  ];
  return { coordinates: trimmed, sourceIndexes };
}

export function getNavigationProgress(
  route: OSRMRoute,
  location: Coordinate,
): NavigationProgress {
  let travelledMeters = 0;
  let closestDistance = Number.POSITIVE_INFINITY;
  let closestAlongRoute = 0;
  for (let index = 0; index < route.coordinates.length - 1; index += 1) {
    const start = route.coordinates[index];
    const end = route.coordinates[index + 1];
    if (!start || !end) continue;
    const meanLatitude = ((start.lat + end.lat + location.lat) / 3) * Math.PI / 180;
    const scaleX = Math.cos(meanLatitude) * 111_320;
    const scaleY = 111_320;
    const segmentX = (end.lng - start.lng) * scaleX;
    const segmentY = (end.lat - start.lat) * scaleY;
    const pointX = (location.lng - start.lng) * scaleX;
    const pointY = (location.lat - start.lat) * scaleY;
    const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;
    const fraction =
      segmentLengthSquared === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              (pointX * segmentX + pointY * segmentY) / segmentLengthSquared,
            ),
          );
    const projected = {
      lat: start.lat + (end.lat - start.lat) * fraction,
      lng: start.lng + (end.lng - start.lng) * fraction,
    };
    const offset = distanceMeters(location, projected);
    const segmentLength = distanceMeters(start, end);
    if (offset < closestDistance) {
      closestDistance = offset;
      closestAlongRoute = travelledMeters + segmentLength * fraction;
    }
    travelledMeters += segmentLength;
  }
  const remainingDistanceMeters = Math.max(
    0,
    route.distanceMeters - Math.min(route.distanceMeters, closestAlongRoute),
  );
  const nextManeuver =
    route.maneuvers?.find(
      (maneuver) => maneuver.distanceAlongRouteMeters > closestAlongRoute + 8,
    ) ?? null;
  return {
    remainingDistanceMeters,
    remainingDurationSeconds:
      route.distanceMeters > 0
        ? route.durationSeconds * (remainingDistanceMeters / route.distanceMeters)
        : 0,
    nextManeuver,
    distanceToNextManeuverMeters: nextManeuver
      ? Math.max(0, nextManeuver.distanceAlongRouteMeters - closestAlongRoute)
      : null,
  };
}

export async function snapToOSRMRoad(
  service: MapRoutingService,
  point: Coordinate,
  signal?: AbortSignal,
): Promise<Coordinate> {
  const endpoint = getOSRMEndpoint(service);
  if (!endpoint) return point;

  const url = `${endpointForNearest(endpoint)}/${point.lng},${point.lat}?number=1`;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`OSRM road snap failed with status ${response.status}.`);
  }
  const body: unknown = await response.json();
  if (
    !isRecord(body) ||
    body.code !== "Ok" ||
    !Array.isArray(body.waypoints) ||
    !isRecord(body.waypoints[0])
  ) {
    throw new Error("OSRM returned an invalid nearest-road response.");
  }
  return parseLocation(body.waypoints[0].location);
}
