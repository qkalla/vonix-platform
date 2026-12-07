import {
  OrderType,
  Role,
  ServiceTier,
  VehicleType,
} from "@prisma/client";
import { env } from "./config.js";
import {
  searchNearbyDrivers,
  type NearbyDriver,
} from "./redis.js";

export type DispatchCoordinate = { lat: number; lng: number };
export type ChainRouteMetadata = {
  currentTrip: DispatchCoordinate[];
  approach: DispatchCoordinate[];
  dropoffToPickupMeters: number;
  approachEtaSeconds: number;
  currentTripEtaSeconds: number;
};

export type DispatchQualification = {
  roles: Role[];
  vehicleType: VehicleType | null;
  serviceTier: ServiceTier | null;
};

export const MOPED_ORDER_QUANTITY_LIMIT = 8;
export const MOPED_ORDER_WEIGHT_LIMIT_KG = 20;
export const MOPED_ORDER_VOLUME_LIMIT_LITERS = 60;
export const MOPED_ORDER_MAX_DIMENSION_CM = 60;
export const MOPED_DELIVERY_DISPATCH_RADIUS_METERS = 10_000;
export const MOPED_DISPATCH_MAX_ETA_SECONDS = 1_800;
export const CAR_ORDER_WEIGHT_LIMIT_KG = 100;
export const CAR_ORDER_VOLUME_LIMIT_LITERS = 600;
export const CAR_ORDER_MAX_DIMENSION_CM = 150;
export const DISPATCH_MAX_ETA_SECONDS = 900;
export const DISPATCH_MAX_PROXIMITY_METERS = 5_000;
export const DISPATCH_CASCADE_STEP_METERS = 1_000;
export const DISPATCH_CASCADE_STEP_MS = 8_000;

export function dispatchElapsedMs(
  nowMs: number,
  orderCreatedAtMs: number,
  rematchStartedAtMs?: number,
): number {
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(orderCreatedAtMs) ||
    (rematchStartedAtMs !== undefined && !Number.isFinite(rematchStartedAtMs))
  ) {
    throw new Error("Dispatch timestamps must be finite.");
  }
  const searchStartedAt =
    rematchStartedAtMs !== undefined && rematchStartedAtMs > 0
      ? rematchStartedAtMs
      : orderCreatedAtMs;
  return Math.max(0, nowMs - searchStartedAt);
}

export function dispatchRadiusForElapsedMs(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new Error("Dispatch elapsed time must be a non-negative finite number.");
  }
  return Math.min(
    DISPATCH_MAX_PROXIMITY_METERS,
    DISPATCH_CASCADE_STEP_METERS *
      (1 + Math.floor(elapsedMs / DISPATCH_CASCADE_STEP_MS)),
  );
}

export async function getRoadEtaSeconds(
  origin: DispatchCoordinate,
  destinations: DispatchCoordinate[],
): Promise<number[]> {
  if (!validCoordinate(origin) || !destinations.every(validCoordinate)) {
    throw new Error("Invalid coordinates for dispatch ETA calculation.");
  }
  if (destinations.length === 0) return [];
  const points = [origin, ...destinations]
    .map(({ lat, lng }) => `${lng},${lat}`)
    .join(";");
  const url = new URL(
    `/table/v1/driving/${points}`,
    `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
  );
  url.searchParams.set("sources", "0");
  url.searchParams.set(
    "destinations",
    destinations.map((_, index) => String(index + 1)).join(";"),
  );
  url.searchParams.set("annotations", "duration");
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
  } catch (cause) {
    throw new Error(
      `OSRM dispatch ETA request failed (${cause instanceof Error ? cause.name : "unknown error"}).`,
    );
  }
  if (!response.ok) {
    throw new Error(`OSRM dispatch ETA returned HTTP ${response.status}.`);
  }
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("code" in body) ||
    body.code !== "Ok" ||
    !("durations" in body) ||
    !Array.isArray(body.durations) ||
    !Array.isArray(body.durations[0]) ||
    body.durations[0].length !== destinations.length
  ) {
    throw new Error("OSRM dispatch ETA returned an invalid duration matrix.");
  }
  const durations = body.durations[0];
  if (
    !durations.every(
      (duration) =>
        typeof duration === "number" &&
        Number.isFinite(duration) &&
        duration >= 0,
    )
  ) {
    throw new Error("OSRM dispatch ETA returned unreachable or invalid destinations.");
  }
  return durations as number[];
}

const merchantDeliveryTypes = new Set<OrderType>([
  OrderType.FOOD_DELIVERY,
  OrderType.GROCERY_PICKUP,
  OrderType.PHARMA_PRESCRIPTION,
]);
const mopedDeliveryTypes = new Set<OrderType>([
  OrderType.EXPRESS_MOPED,
  ...merchantDeliveryTypes,
]);

type CapacityOrder = {
  type: OrderType;
  items?: readonly {
    quantity: number;
    catalogItem?: {
      weightGrams: number | null;
      lengthCm?: number | null;
      widthCm?: number | null;
      heightCm?: number | null;
    } | null;
  }[];
  deliveryDetails?: unknown;
};

type OrderCapacityMetrics = {
  weightKg: number;
  volumeLiters: number;
  largestDimensionCm: number;
};

function packageCapacityMetrics(details: Record<string, unknown> | null): OrderCapacityMetrics {
  const packageWeightKg =
    typeof details?.packageWeightKg === "number" &&
    Number.isFinite(details.packageWeightKg) &&
    details.packageWeightKg > 0
      ? details.packageWeightKg
      : 0;
  const explicitDimensions =
    typeof details?.packageDimensionsCm === "object" &&
    details.packageDimensionsCm !== null &&
    !Array.isArray(details.packageDimensionsCm)
      ? details.packageDimensionsCm as Record<string, unknown>
      : null;
  const packageType =
    typeof details?.packageType === "string"
      ? details.packageType.toUpperCase()
      : "";
  const fallbackDimensions: Record<string, readonly [number, number, number]> = {
    ENVELOPE: [35, 25, 2],
    SMALL_BOX: [30, 25, 20],
    THERMAL_BAG: [40, 35, 35],
  };
  const fallback = fallbackDimensions[packageType];
  const dimensionValues = explicitDimensions
    ? [
        explicitDimensions.length,
        explicitDimensions.width,
        explicitDimensions.height,
      ]
    : fallback;
  const dimensions = dimensionValues?.every(
    (dimension): dimension is number =>
      typeof dimension === "number" &&
      Number.isFinite(dimension) &&
      dimension > 0,
  )
    ? dimensionValues
    : [];
  return {
    weightKg: packageWeightKg ||
      (packageType === "ENVELOPE" ? 1 : packageType === "SMALL_BOX" ? 5 : packageType === "THERMAL_BAG" ? 10 : 0),
    volumeLiters: dimensions.reduce((product, dimension) => product * dimension, 1) / 1_000,
    largestDimensionCm: Math.max(0, ...dimensions),
  };
}

export function orderCapacityMetrics(order: CapacityOrder): OrderCapacityMetrics {
  const details =
    typeof order.deliveryDetails === "object" &&
    order.deliveryDetails !== null &&
    !Array.isArray(order.deliveryDetails)
      ? order.deliveryDetails as Record<string, unknown>
      : null;
  const packageMetrics = packageCapacityMetrics(details);
  return (order.items ?? []).reduce<OrderCapacityMetrics>(
    (metrics, item) => {
      const catalogItem = item.catalogItem;
      const dimensions = [
        catalogItem?.lengthCm,
        catalogItem?.widthCm,
        catalogItem?.heightCm,
      ];
      const validDimensions = dimensions.every(
        (dimension): dimension is number =>
          typeof dimension === "number" &&
          Number.isFinite(dimension) &&
          dimension > 0,
      )
        ? dimensions
        : [];
      return {
        weightKg:
          metrics.weightKg +
          ((catalogItem?.weightGrams ?? 0) * item.quantity) / 1_000,
        volumeLiters:
          metrics.volumeLiters +
          (validDimensions.reduce((volume, dimension) => volume * dimension, 1) *
            item.quantity) /
            1_000,
        largestDimensionCm: Math.max(
          metrics.largestDimensionCm,
          ...validDimensions,
        ),
      };
    },
    packageMetrics,
  );
}

export function totalOrderQuantity(
  items: readonly { quantity: number }[] | undefined,
): number {
  return (items ?? []).reduce((total, item) => total + item.quantity, 0);
}

export function calculateDriverDispatchScore(input: {
  completedOrdersCount: number;
  etaSeconds: number;
  distanceMeters: number;
  acceptanceRate: number;
  rating: number;
}, maxEtaSeconds = DISPATCH_MAX_ETA_SECONDS): number {
  const etaScore = Math.max(
    0,
    Math.min(1, 1 - input.etaSeconds / maxEtaSeconds),
  );
  const proximity = Math.max(
    0,
    Math.min(1, 1 - input.distanceMeters / DISPATCH_MAX_PROXIMITY_METERS),
  );
  if (input.completedOrdersCount < 20) {
    const defaultRatingScore = 1;
    return 0.7 * etaScore + 0.2 * proximity + 0.1 * defaultRatingScore;
  }
  const acceptanceRate = Math.max(0, Math.min(1, input.acceptanceRate));
  const ratingScore = Math.max(0, Math.min(1, input.rating / 5));
  return (
    0.45 * etaScore +
    0.25 * acceptanceRate +
    0.2 * ratingScore +
    0.1 * proximity
  );
}

export async function rankNearbyDispatchCandidates<
  T extends {
    id: string;
    latitude: number;
    longitude: number;
    completedOrdersCount: number;
    acceptanceRate: number;
    rating: number;
  },
>(
  origin: DispatchCoordinate,
  candidates: T[],
  nearbyCandidates?: NearbyDriver[],
  maxEtaSeconds = DISPATCH_MAX_ETA_SECONDS,
): Promise<(T & { etaSeconds: number; distanceMeters: number; score: number })[]> {
  const nearby = nearbyCandidates ?? await searchNearbyDrivers({
    latitude: origin.lat,
    longitude: origin.lng,
    radiusMeters: DISPATCH_MAX_PROXIMITY_METERS,
    limit: 1_000,
  });
  const distanceById = new Map(nearby.map(({ driverId, distanceMeters }) => [
    driverId,
    distanceMeters,
  ]));
  const eligible = candidates.filter((candidate) => distanceById.has(candidate.id));
  if (!eligible.length) return [];
  const etas = await getRoadEtaSeconds(
    origin,
    eligible.map(({ latitude, longitude }) => ({ lat: latitude, lng: longitude })),
  );
  return eligible
    .map((candidate, index) => {
      const etaSeconds = etas[index];
      const distanceMeters = distanceById.get(candidate.id);
      if (
        etaSeconds === undefined ||
        etaSeconds > maxEtaSeconds ||
        distanceMeters === undefined
      ) return null;
      return {
        ...candidate,
        etaSeconds: Math.ceil(etaSeconds),
        distanceMeters,
        score: calculateDriverDispatchScore({
          completedOrdersCount: candidate.completedOrdersCount,
          etaSeconds,
          distanceMeters,
          acceptanceRate: candidate.acceptanceRate,
          rating: candidate.rating,
        }, maxEtaSeconds),
      };
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
    .sort((left, right) => right.score - left.score);
}

export function requiresCarForOrder(order: {
  type: OrderType;
  items?: readonly {
    quantity: number;
    catalogItem?: { weightGrams: number | null } | null;
  }[];
  deliveryDetails?: unknown;
}): boolean {
  return dispatchCapacityForOrder(order) === "car";
}

export function dispatchCapacityForOrder(order: CapacityOrder):
  | "moped"
  | "car"
  | "cargo"
  | "standard" {
  if (!mopedDeliveryTypes.has(order.type)) return "standard";
  const details =
    typeof order.deliveryDetails === "object" && order.deliveryDetails !== null
      ? (order.deliveryDetails as Record<string, unknown>)
      : null;
  const packageType =
    typeof details?.packageType === "string"
      ? details.packageType.toUpperCase()
      : "";
  if (
    details?.dispatchCapacity === "moped" ||
    details?.dispatchCapacity === "car" ||
    details?.dispatchCapacity === "cargo"
  ) {
    return details.dispatchCapacity;
  }
  const capacity = orderCapacityMetrics(order);

  if (
    capacity.weightKg > CAR_ORDER_WEIGHT_LIMIT_KG ||
    capacity.volumeLiters > CAR_ORDER_VOLUME_LIMIT_LITERS ||
    capacity.largestDimensionCm > CAR_ORDER_MAX_DIMENSION_CM ||
    packageType === "CARGO_BULK"
  ) {
    return "cargo";
  }
  if (
    details?.isOversized === true ||
    totalOrderQuantity(order.items) > MOPED_ORDER_QUANTITY_LIMIT ||
    capacity.weightKg > MOPED_ORDER_WEIGHT_LIMIT_KG ||
    capacity.volumeLiters > MOPED_ORDER_VOLUME_LIMIT_LITERS ||
    capacity.largestDimensionCm > MOPED_ORDER_MAX_DIMENSION_CM
  ) {
    return "car";
  }
  return "moped";
}

export function dispatchOriginForOrder(input: {
  type: OrderType;
  pickup: DispatchCoordinate;
  merchantLocation?: DispatchCoordinate | null;
}): DispatchCoordinate {
  return merchantDeliveryTypes.has(input.type) && input.merchantLocation
    ? input.merchantLocation
    : input.pickup;
}

export function canDriverServeHighCapacityOrder(
  qualification: DispatchQualification,
): boolean {
  if (
    qualification.roles.includes(Role.RIDE_DRIVER) &&
    qualification.vehicleType === VehicleType.CAR
  ) {
    return (
      qualification.serviceTier === ServiceTier.START ||
      qualification.serviceTier === ServiceTier.COMFORT
    );
  }
  return (
    qualification.roles.includes(Role.CARGO_DRIVER) &&
    (qualification.vehicleType === VehicleType.VAN ||
      qualification.vehicleType === VehicleType.SPRINTER ||
      qualification.vehicleType === VehicleType.TRUCK) &&
    qualification.serviceTier === ServiceTier.CARGO
  );
}

export function serviceTierForOrder(
  type: OrderType,
  rideTier: ServiceTier = ServiceTier.START,
): ServiceTier {
  if (type === OrderType.RIDE) {
    if (
      rideTier !== ServiceTier.START &&
      rideTier !== ServiceTier.COMFORT &&
      rideTier !== ServiceTier.BUSINESS
    ) {
      throw new Error("Taxi orders require a taxi service tier.");
    }
    return rideTier;
  }
  switch (type) {
    case OrderType.EXPRESS_MOPED:
      return ServiceTier.MOPED_EXPRESS;
    case OrderType.CARGO:
      return ServiceTier.CARGO;
    case OrderType.FOOD_DELIVERY:
      return ServiceTier.FOOD_DELIVERY;
    case OrderType.GROCERY_PICKUP:
      return ServiceTier.GROCERY;
    case OrderType.PHARMA_PRESCRIPTION:
      return ServiceTier.PHARMACY;
  }
}

function roleCanServeTier(roles: Role[], tier: ServiceTier): boolean {
  switch (tier) {
    case ServiceTier.START:
    case ServiceTier.COMFORT:
    case ServiceTier.BUSINESS:
      return roles.includes(Role.RIDE_DRIVER);
    case ServiceTier.MOPED_EXPRESS:
    case ServiceTier.FOOD_DELIVERY:
    case ServiceTier.GROCERY:
    case ServiceTier.PHARMACY:
      return roles.includes(Role.MOPED_COURIER);
    case ServiceTier.CARGO:
      return roles.includes(Role.CARGO_DRIVER);
  }
}

function vehicleCanServeTier(
  vehicleType: VehicleType | null,
  tier: ServiceTier,
): boolean {
  if (
    tier === ServiceTier.START ||
    tier === ServiceTier.COMFORT ||
    tier === ServiceTier.BUSINESS
  ) {
    return vehicleType === VehicleType.CAR;
  }
  if (tier === ServiceTier.CARGO) {
    return (
      vehicleType === VehicleType.VAN ||
      vehicleType === VehicleType.SPRINTER ||
      vehicleType === VehicleType.TRUCK
    );
  }
  return (
    vehicleType === VehicleType.MOPED ||
    vehicleType === VehicleType.MOTORCYCLE
  );
}

export function eligibleOrderTypes(
  qualification: DispatchQualification,
): OrderType[] {
  const tier = qualification.serviceTier;
  if (
    !tier ||
    !roleCanServeTier(qualification.roles, tier) ||
    !vehicleCanServeTier(qualification.vehicleType, tier)
  ) {
    return [];
  }
  switch (tier) {
    case ServiceTier.START:
    case ServiceTier.COMFORT:
    case ServiceTier.BUSINESS:
      return [OrderType.RIDE];
    case ServiceTier.MOPED_EXPRESS:
    case ServiceTier.FOOD_DELIVERY:
    case ServiceTier.GROCERY:
    case ServiceTier.PHARMACY:
      return [
        OrderType.EXPRESS_MOPED,
        OrderType.FOOD_DELIVERY,
        OrderType.GROCERY_PICKUP,
        OrderType.PHARMA_PRESCRIPTION,
      ];
    case ServiceTier.CARGO:
      return [OrderType.CARGO];
  }
}

export function canDriverServeOrder(
  qualification: DispatchQualification,
  order: CapacityOrder & { serviceTier: ServiceTier | null },
): boolean {
  const capacity = dispatchCapacityForOrder(order);
  if (capacity === "cargo") {
    return (
      qualification.roles.includes(Role.CARGO_DRIVER) &&
      (qualification.vehicleType === VehicleType.VAN ||
        qualification.vehicleType === VehicleType.SPRINTER ||
        qualification.vehicleType === VehicleType.TRUCK) &&
      qualification.serviceTier === ServiceTier.CARGO
    );
  }
  if (capacity === "car") {
    return canDriverServeHighCapacityOrder(qualification);
  }
  if (capacity === "moped") {
    return (
      qualification.roles.includes(Role.MOPED_COURIER) &&
      (qualification.vehicleType === VehicleType.MOPED ||
        qualification.vehicleType === VehicleType.MOTORCYCLE) &&
      (qualification.serviceTier === ServiceTier.MOPED_EXPRESS ||
        qualification.serviceTier === ServiceTier.FOOD_DELIVERY ||
        qualification.serviceTier === ServiceTier.GROCERY ||
        qualification.serviceTier === ServiceTier.PHARMACY)
    );
  }
  return Boolean(
    order.serviceTier &&
      eligibleOrderTypes(qualification).includes(order.type) &&
      qualification.serviceTier === order.serviceTier,
  );
}

type RouteResponse = {
  code?: unknown;
  routes?: unknown;
};

type RouteLegResponse = {
  duration?: unknown;
};

const progressCache = new Map<
  string,
  { expiresAt: number; eligible: boolean; dropoffEtaSeconds: number }
>();

function validCoordinate(value: unknown): value is DispatchCoordinate {
  if (typeof value !== "object" || value === null) return false;
  const point = value as Record<string, unknown>;
  return (
    typeof point.lat === "number" &&
    Number.isFinite(point.lat) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    typeof point.lng === "number" &&
    Number.isFinite(point.lng) &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

function routeUrl(points: DispatchCoordinate[], overview: boolean): URL {
  const coordinates = points
    .map(({ lat, lng }) => `${lng},${lat}`)
    .join(";");
  const url = new URL(
    `/route/v1/driving/${coordinates}`,
    `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
  );
  url.searchParams.set("overview", overview ? "full" : "false");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("steps", "false");
  return url;
}

async function requestRoute(
  points: DispatchCoordinate[],
  overview: boolean,
): Promise<{ coordinates: DispatchCoordinate[]; distanceMeters: number; durationSeconds: number; legs: RouteLegResponse[] }> {
  let response: Response;
  try {
    response = await fetch(routeUrl(points, overview), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
  } catch (cause) {
    throw new Error(
      `OSRM dispatch route request failed (${cause instanceof Error ? cause.name : "unknown error"}).`,
    );
  }
  if (!response.ok) {
    throw new Error(`OSRM dispatch route returned HTTP ${response.status}.`);
  }

  let body: RouteResponse;
  try {
    body = (await response.json()) as RouteResponse;
  } catch {
    throw new Error("OSRM dispatch route returned invalid JSON.");
  }
  const route = Array.isArray(body.routes) ? body.routes[0] : null;
  if (
    body.code !== "Ok" ||
    typeof route !== "object" ||
    route === null ||
    Array.isArray(route)
  ) {
    throw new Error("OSRM could not find a driving route for dispatch.");
  }
  const candidate = route as Record<string, unknown>;
  if (
    typeof candidate.distance !== "number" ||
    !Number.isFinite(candidate.distance) ||
    candidate.distance <= 0 ||
    typeof candidate.duration !== "number" ||
    !Number.isFinite(candidate.duration) ||
    candidate.duration <= 0 ||
    !Array.isArray(candidate.legs)
  ) {
    throw new Error("OSRM dispatch route returned invalid distance or duration.");
  }
  const legs = candidate.legs as RouteLegResponse[];
  if (
    !legs.every(
      (leg) =>
        typeof leg === "object" &&
        leg !== null &&
        typeof leg.duration === "number" &&
        Number.isFinite(leg.duration) &&
        leg.duration >= 0,
    )
  ) {
    throw new Error("OSRM dispatch route returned invalid route legs.");
  }
  let coordinates: DispatchCoordinate[] = [];
  if (overview) {
    const geometry = candidate.geometry;
    if (
      typeof geometry !== "object" ||
      geometry === null ||
      Array.isArray(geometry) ||
      !Array.isArray((geometry as Record<string, unknown>).coordinates)
    ) {
      throw new Error("OSRM dispatch route returned invalid geometry.");
    }
    coordinates = ((geometry as { coordinates: unknown[] }).coordinates).map(
      (point) => {
        if (
          !Array.isArray(point) ||
          point.length !== 2 ||
          typeof point[0] !== "number" ||
          typeof point[1] !== "number" ||
          !Number.isFinite(point[0]) ||
          !Number.isFinite(point[1]) ||
          point[0] < -180 ||
          point[0] > 180 ||
          point[1] < -90 ||
          point[1] > 90
        ) {
          throw new Error("OSRM dispatch route returned invalid coordinates.");
        }
        return { lat: point[1], lng: point[0] };
      },
    );
    if (coordinates.length < 2) {
      throw new Error("OSRM dispatch route returned an incomplete path.");
    }
  }
  return {
    coordinates,
    distanceMeters: candidate.distance,
    durationSeconds: candidate.duration,
    legs,
  };
}

export async function getRoadRouteMetrics(
  origin: DispatchCoordinate,
  destination: DispatchCoordinate,
): Promise<{ distanceMeters: number; durationSeconds: number }> {
  if (!validCoordinate(origin) || !validCoordinate(destination)) {
    throw new Error("Invalid coordinates for road distance calculation.");
  }
  if (origin.lat === destination.lat && origin.lng === destination.lng) {
    return { distanceMeters: 0, durationSeconds: 0 };
  }
  try {
    const route = await requestRoute([origin, destination], false);
    return {
      distanceMeters: Math.ceil(route.distanceMeters),
      durationSeconds: route.durationSeconds,
    };
  } catch {
    // Multi-tier fallback: never fail dispatch ETA on OSRM outages —
    // estimate from great-circle distance with a road factor.
    const meters = haversineMeters(origin, destination) * 1.32;
    return {
      distanceMeters: Math.ceil(meters),
      durationSeconds: Math.round((meters / 1000 / 24) * 3600),
    };
  }
}

function haversineMeters(a: DispatchCoordinate, b: DispatchCoordinate): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export async function getRoadDistanceMeters(
  origin: DispatchCoordinate,
  destination: DispatchCoordinate,
): Promise<number> {
  return (await getRoadRouteMetrics(origin, destination)).distanceMeters;
}

export function distanceFromPointToRouteMeters(
  point: DispatchCoordinate,
  route: readonly DispatchCoordinate[],
): number {
  if (!validCoordinate(point) || route.length === 0 || !route.every(validCoordinate)) {
    throw new Error("A valid point and route are required for corridor distance.");
  }
  const earthRadiusMeters = 6_371_000;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  let minimumDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < route.length; index += 1) {
    const start = route[index];
    if (!start) continue;
    const end = route[index + 1];
    if (!end) {
      const latitudeDelta = radians(point.lat - start.lat);
      const longitudeDelta = radians(point.lng - start.lng);
      const meanLatitude = radians((point.lat + start.lat) / 2);
      minimumDistance = Math.min(
        minimumDistance,
        earthRadiusMeters *
          Math.hypot(latitudeDelta, Math.cos(meanLatitude) * longitudeDelta),
      );
      continue;
    }
    const referenceLatitude = radians((point.lat + start.lat + end.lat) / 3);
    const startToEndX =
      radians(end.lng - start.lng) * earthRadiusMeters * Math.cos(referenceLatitude);
    const startToEndY = radians(end.lat - start.lat) * earthRadiusMeters;
    const startToPointX =
      radians(point.lng - start.lng) * earthRadiusMeters * Math.cos(referenceLatitude);
    const startToPointY = radians(point.lat - start.lat) * earthRadiusMeters;
    const segmentLengthSquared =
      startToEndX * startToEndX + startToEndY * startToEndY;
    const projection = segmentLengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            (startToPointX * startToEndX + startToPointY * startToEndY) /
              segmentLengthSquared,
          ),
        );
    minimumDistance = Math.min(
      minimumDistance,
      Math.hypot(
        startToPointX - projection * startToEndX,
        startToPointY - projection * startToEndY,
      ),
    );
  }
  return minimumDistance;
}

export async function getChainEligibility(
  orderId: string,
  pickup: DispatchCoordinate,
  driverLocation: DispatchCoordinate,
  dropoff: DispatchCoordinate,
): Promise<{ eligible: boolean; dropoffEtaSeconds: number }> {
  if (![pickup, driverLocation, dropoff].every(validCoordinate)) {
    throw new Error("Invalid coordinates for chained dispatch.");
  }
  const key = [
    orderId,
    driverLocation.lat.toFixed(3),
    driverLocation.lng.toFixed(3),
  ].join(":");
  const cached = progressCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      eligible: cached.eligible,
      dropoffEtaSeconds: cached.dropoffEtaSeconds,
    };
  }
  const route = await requestRoute([pickup, driverLocation, dropoff], false);
  if (route.legs.length !== 2) {
    throw new Error("OSRM did not return both chained-dispatch route legs.");
  }
  const completedSeconds = route.legs[0]?.duration;
  const dropoffEtaSeconds = route.legs[1]?.duration;
  if (typeof completedSeconds !== "number" || typeof dropoffEtaSeconds !== "number") {
    throw new Error("OSRM returned incomplete chained-dispatch timing.");
  }
  const totalSeconds = completedSeconds + dropoffEtaSeconds;
  const eligible =
    dropoffEtaSeconds < 180 ||
    (totalSeconds > 0 && completedSeconds / totalSeconds >= 0.5);
  if (progressCache.size >= 5_000) {
    for (const [entryKey, entry] of progressCache) {
      if (entry.expiresAt <= Date.now()) progressCache.delete(entryKey);
    }
    if (progressCache.size >= 5_000) {
      const firstKey = progressCache.keys().next().value;
      if (firstKey !== undefined) progressCache.delete(firstKey);
    }
  }
  progressCache.set(key, {
    eligible,
    dropoffEtaSeconds,
    expiresAt: Date.now() + 5_000,
  });
  return { eligible, dropoffEtaSeconds };
}

export async function calculateChainRoutes(
  driverLocation: DispatchCoordinate,
  currentDropoff: DispatchCoordinate,
  nextPickup: DispatchCoordinate,
): Promise<ChainRouteMetadata> {
  if (![driverLocation, currentDropoff, nextPickup].every(validCoordinate)) {
    throw new Error("Invalid coordinates for chained route calculation.");
  }
  const [currentTrip, approach] = await Promise.all([
    requestRoute([driverLocation, currentDropoff], true),
    requestRoute([currentDropoff, nextPickup], true),
  ]);
  return {
    currentTrip: currentTrip.coordinates,
    approach: approach.coordinates,
    dropoffToPickupMeters: approach.distanceMeters,
    approachEtaSeconds: Math.ceil(approach.durationSeconds),
    currentTripEtaSeconds: Math.ceil(currentTrip.durationSeconds),
  };
}
