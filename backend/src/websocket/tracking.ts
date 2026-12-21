import type { FastifyInstance } from "fastify";
import { OrderStatus, Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import {
  ORDER_STATUS_EVENTS_CHANNEL,
  redis,
  redisSubscriber,
} from "../redis.js";
import { locationSchema } from "../schemas.js";
import { env } from "../config.js";
import { ApiError } from "../errors.js";
import type { ChainRouteMetadata } from "../dispatchService.js";
import { isAllowedWebSocketOrigin } from "./originPolicy.js";
import {
  authenticateAccessToken,
  rolesMatchCurrentAccount,
  validateAccessClaims,
} from "../accessControl.js";
import { orderIdSchema } from "../entityIds.js";
import { maybeSendTripMilestonePush } from "../tripPush.js";
import {
  MAX_BUFFERED_LOCATION_AGE_MS,
  distanceBetweenMeters,
  validateDriverTelemetry,
} from "../locationIntegrity.js";

const channelPrefix = "order:tracking:";
const trailPrefix = "order:trail:";
const streamPrefix = "order:tracking:stream:";
const etaKey = (orderId: string) => `tracking:delivery-eta:${orderId}`;
const progressKey = (orderId: string) => `tracking:delivery-progress:${orderId}`;
const remainingDistanceKey = (orderId: string) =>
  `tracking:delivery-distance-remaining:${orderId}`;
const etaRefreshKey = (orderId: string) =>
  `tracking:delivery-eta-refresh:${orderId}`;
const maxStreamPoints = 20_000;
const maxBufferedPoints = 30_000;
const maxBatchSize = 500;
const maxUpdatesPerSecond = 60;
const flushIntervalMs = 100;
const discardableTelemetryRejections = new Set([
  "GPS_ACCURACY_INVALID",
  "GPS_STALE_INVALID",
  "GPS_TELEMETRY_REQUIRED",
  "GPS_VELOCITY_INVALID",
  "MOCK_LOCATION_REJECTED",
  "ORDER_NOT_ASSIGNED_TO_DRIVER",
]);
type WebSocket = {
  readyState: number;
  send(message: string): void;
  close(code?: number, reason?: string): void;
  on(event: "message", listener: (data: Buffer | string) => void): void;
  on(event: "close", listener: () => void): void;
};

type TrackingEvent = {
  eventId: string;
  type: "location";
  orderId: string;
  driverId: string;
  latitude: number;
  longitude: number;
  accuracyM?: number;
  headingDeg?: number;
  speedMps?: number;
  etaAt?: string;
  routeProgress?: number;
  remainingDistanceMeters?: number;
  recordedAt: string;
};

type ClientState = {
  userId: string;
  sessionId: string;
  roles: Role[];
  subscribedOrders: Set<string>;
};

const clientsByOrder = new Map<string, Set<WebSocket>>();
const socketState = new WeakMap<WebSocket, ClientState>();
const locationRateWindows = new Map<string, number[]>();
const bufferedLocations = new Map<string, TrackingEvent[]>();
let bufferedPointCount = 0;
let flushTimer: NodeJS.Timeout | undefined;
let flushPromise: Promise<void> | undefined;
let appRef: FastifyInstance | null = null;

async function estimateDeliveryProgress(
  orderId: string,
  driverId: string,
  driverLocation: { latitude: number; longitude: number },
): Promise<
  | {
      etaAt?: string;
      routeProgress?: number;
      remainingDistanceMeters?: number;
    }
  | undefined
> {
  const shouldRefresh = await redis.set(
    etaRefreshKey(orderId),
    "1",
    "EX",
    30,
    "NX",
  );
  if (shouldRefresh !== "OK") return getOrderDeliveryEstimate(orderId);

  try {
    const order = await prisma.order.findFirst({
      where: { id: orderId, driverProfileId: driverId },
      select: {
        status: true,
        pickupLatitude: true,
        pickupLongitude: true,
        dropoffLatitude: true,
        dropoffLongitude: true,
      },
    });
    if (!order || order.status !== OrderStatus.IN_TRANSIT) {
      await redis.del(etaKey(orderId), progressKey(orderId));
      return undefined;
    }

    const pickup = `${Number(order.pickupLongitude)},${Number(order.pickupLatitude)}`;
    const current = `${driverLocation.longitude},${driverLocation.latitude}`;
    const dropoff = `${Number(order.dropoffLongitude)},${Number(order.dropoffLatitude)}`;
    const getRouteMetrics = async (
      coordinates: string,
      allowZeroDistance = false,
    ) => {
      const url = new URL(
        `/route/v1/driving/${coordinates}`,
        `${env.OSRM_ROUTING_BASE_URL.replace(/\/+$/, "")}/`,
      );
      url.searchParams.set("overview", "false");
      url.searchParams.set("steps", "false");
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        throw new Error(`OSRM returned HTTP ${response.status}.`);
      }
      const body = (await response.json()) as {
        code?: unknown;
        routes?: unknown;
      };
      const route = Array.isArray(body.routes) ? body.routes[0] : null;
      if (
        body.code !== "Ok" ||
        typeof route !== "object" ||
        route === null ||
        Array.isArray(route) ||
        typeof (route as Record<string, unknown>).distance !== "number" ||
        typeof (route as Record<string, unknown>).duration !== "number"
      ) {
        throw new Error("OSRM returned invalid delivery route metrics.");
      }
      const metrics = route as { distance: number; duration: number };
      if (
        !Number.isFinite(metrics.distance) ||
        (allowZeroDistance ? metrics.distance < 0 : metrics.distance <= 0) ||
        !Number.isFinite(metrics.duration) ||
        (allowZeroDistance ? metrics.duration < 0 : metrics.duration <= 0)
      ) {
        throw new Error("OSRM returned invalid delivery route metrics.");
      }
      return metrics;
    };

    const totalDistanceKey = `tracking:delivery-distance:${orderId}`;
    let totalDistance = Number(await redis.get(totalDistanceKey));
    if (!Number.isFinite(totalDistance) || totalDistance <= 0) {
      const plannedRoute = await getRouteMetrics(`${pickup};${dropoff}`);
      totalDistance = plannedRoute.distance;
      await redis.set(totalDistanceKey, String(totalDistance), "EX", 24 * 60 * 60);
    }
    const remainingRoute = await getRouteMetrics(`${current};${dropoff}`, true);
    const etaAt = new Date(Date.now() + remainingRoute.duration * 1_000).toISOString();
    const routeProgress = Math.min(
      1,
      Math.max(0, 1 - remainingRoute.distance / totalDistance),
    );
    await redis
      .multi()
      .set(etaKey(orderId), etaAt, "EX", 60 * 60)
      .set(progressKey(orderId), String(routeProgress), "EX", 60 * 60)
      .set(
        remainingDistanceKey(orderId),
        String(remainingRoute.distance),
        "EX",
        60 * 60,
      )
      .exec();
    return {
      etaAt,
      routeProgress,
      remainingDistanceMeters: remainingRoute.distance,
    };
  } catch (error) {
    appRef?.log.warn(
      {
        orderId,
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Could not refresh OSRM delivery ETA.",
    );
    return getOrderDeliveryEstimate(orderId);
  }
}

export async function getOrderDeliveryEstimate(
  orderId: string,
): Promise<{
  etaAt?: string;
  routeProgress?: number;
  remainingDistanceMeters?: number;
}> {
  const [etaAt, progressValue, remainingDistanceValue] = await Promise.all([
    redis.get(etaKey(orderId)),
    redis.get(progressKey(orderId)),
    redis.get(remainingDistanceKey(orderId)),
  ]);
  const routeProgress = progressValue === null ? Number.NaN : Number(progressValue);
  const remainingDistanceMeters =
    remainingDistanceValue === null
      ? Number.NaN
      : Number(remainingDistanceValue);
  return {
    ...(etaAt && Number.isFinite(Date.parse(etaAt)) ? { etaAt } : {}),
    ...(Number.isFinite(routeProgress) &&
    routeProgress >= 0 &&
    routeProgress <= 1
      ? { routeProgress }
      : {}),
    ...(Number.isFinite(remainingDistanceMeters) &&
    remainingDistanceMeters >= 0
      ? { remainingDistanceMeters }
      : {}),
  };
}

redisSubscriber.on("message", (channel: string, raw: string) => {
  if (!channel.startsWith(channelPrefix)) return;
  const orderId = channel.slice(channelPrefix.length);
  const clients = clientsByOrder.get(orderId);
  if (!clients?.size) return;
  let event: unknown;
  try {
    event = JSON.parse(raw) as unknown;
  } catch {
    return;
  }
  if (
    typeof event !== "object" ||
    event === null ||
    !("orderId" in event) ||
    event.orderId !== orderId ||
    !("type" in event) ||
    typeof event.type !== "string"
  ) {
    return;
  }
  const message = JSON.stringify(event);
  for (const socket of clients) {
    if (socket.readyState === 1) socket.send(message);
  }
});

async function canAccessOrder(userId: string, roles: Role[], orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      customerId: true,
      driver: { select: { userId: true } },
      merchant: { select: { userId: true } },
    },
  });
  return Boolean(
    order &&
    (order.customerId === userId ||
      order.driver?.userId === userId ||
      order.merchant?.userId === userId ||
      roles.includes(Role.ADMIN)),
  );
}

async function publishLocation(
  userId: string,
  roles: Role[],
  input: z.infer<typeof locationSchema>,
  allowHistorical = false,
): Promise<void> {
  if (!roles.some((role) =>
    role === Role.RIDE_DRIVER ||
    role === Role.MOPED_COURIER ||
    role === Role.CARGO_DRIVER,
  )) {
    throw new ApiError(403, "DRIVER_ACCESS_REQUIRED", "Driver access is required.");
  }
  if (input.mocked) {
    throw new ApiError(
      400,
      "MOCK_LOCATION_REJECTED",
      "Mocked GPS locations are not accepted.",
    );
  }
  const assignmentKey = `tracking:assignment:${userId}:${input.orderId}`;
  const accuracyM = input.accuracyM;
  if (accuracyM === undefined || !input.recordedAt) {
    throw new ApiError(
      400,
      "GPS_TELEMETRY_REQUIRED",
      "GPS accuracy and capture time are required for live location updates.",
    );
  }
  const recordedAt = new Date(input.recordedAt);
  const profile = await prisma.driverProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      isVerified: true,
      user: { select: { roles: true } },
    },
  });
  if (!profile) {
    throw new ApiError(403, "DRIVER_PROFILE_REQUIRED", "A driver profile is required.");
  }
  if (!rolesMatchCurrentAccount(roles, profile.user.roles)) {
    throw new ApiError(
      403,
      "ROLE_CLAIMS_STALE",
      "Sign in again to refresh account permissions.",
    );
  }
  if (!profile.isVerified) {
    throw new ApiError(
      403,
      "DRIVER_NOT_VERIFIED",
      "Driver verification is required before sending location telemetry.",
    );
  }
  const assignment = await prisma.order.findFirst({
    where: {
      id: input.orderId,
      driverProfileId: profile.id,
      status: { notIn: ["COMPLETED", "DELIVERED", "CANCELLED"] },
    },
    select: {
      id: true,
      type: true,
      status: true,
      pickupLatitude: true,
      pickupLongitude: true,
      dropoffLatitude: true,
      dropoffLongitude: true,
      pickupArrivedAt: true,
      dropoffArrivedAt: true,
    },
  });
  if (!assignment) {
    throw new ApiError(
      403,
      "ORDER_NOT_ASSIGNED_TO_DRIVER",
      "This active order is not assigned to this driver.",
    );
  }

  const now = new Date();
  await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT "id" FROM "DriverProfile" WHERE "id" = ${profile.id} FOR UPDATE`;
    const current = await transaction.driverProfile.findUnique({
      where: { id: profile.id },
      select: {
        vehicleType: true,
        latitude: true,
        longitude: true,
        locationRecordedAt: true,
        user: { select: { roles: true } },
      },
    });
    if (!current || !rolesMatchCurrentAccount(roles, current.user.roles)) {
      throw new ApiError(
        403,
        "ROLE_CLAIMS_STALE",
        "Sign in again to refresh account permissions.",
      );
    }
    const failure = validateDriverTelemetry({
      mocked: false,
      accuracyM,
      recordedAt,
      ...(input.speedMps === undefined
        ? {}
        : { reportedSpeedMps: input.speedMps }),
      vehicleType: current.vehicleType,
      previousPoint:
        current.latitude !== null && current.longitude !== null
          ? {
              latitude: Number(current.latitude),
              longitude: Number(current.longitude),
            }
          : null,
      previousRecordedAt: current.locationRecordedAt,
      nextPoint: { latitude: input.latitude, longitude: input.longitude },
      now,
      ...(allowHistorical
        ? { maxLocationAgeMs: MAX_BUFFERED_LOCATION_AGE_MS }
        : {}),
    });
    if (failure) {
      throw new ApiError(
        400,
        `GPS_${failure.toUpperCase()}_INVALID`,
        "The GPS location update failed telemetry validation.",
      );
    }
    await transaction.driverProfile.update({
      where: { id: profile.id },
      data: {
        latitude: input.latitude,
        longitude: input.longitude,
        locationAccuracyM: accuracyM,
        locationRecordedAt: recordedAt,
      },
    });
    if (accuracyM <= 50) {
      const withinPickupGeofence =
        distanceBetweenMeters(
          { latitude: input.latitude, longitude: input.longitude },
          {
            latitude: Number(assignment.pickupLatitude),
            longitude: Number(assignment.pickupLongitude),
          },
        ) <= 50;
      if (
        withinPickupGeofence &&
        !assignment.pickupArrivedAt &&
        ["ACCEPTED", "DRIVER_EN_ROUTE", "ARRIVED_AT_PICKUP"].includes(
          assignment.status,
        )
      ) {
        await transaction.order.updateMany({
          where: {
            id: assignment.id,
            driverProfileId: profile.id,
            pickupArrivedAt: null,
            status: assignment.status,
          },
          data: { pickupArrivedAt: recordedAt },
        });
      }
      if (
        assignment.type === "CARGO" &&
        assignment.status === "IN_TRANSIT" &&
        !assignment.dropoffArrivedAt &&
        distanceBetweenMeters(
          { latitude: input.latitude, longitude: input.longitude },
          {
            latitude: Number(assignment.dropoffLatitude),
            longitude: Number(assignment.dropoffLongitude),
          },
        ) <= 50
      ) {
        await transaction.order.updateMany({
          where: {
            id: assignment.id,
            driverProfileId: profile.id,
            dropoffArrivedAt: null,
            status: "IN_TRANSIT",
          },
          data: { dropoffArrivedAt: recordedAt },
        });
      }
    }
  });

  let driverId = await redis.get(assignmentKey);
  if (!driverId) {
    driverId = profile.id;
    await redis.set(assignmentKey, driverId, "EX", 24 * 60 * 60);
  }

  const nowMs = Date.now();
  const rateKey = `${driverId}:${input.orderId}`;
  const rateWindow = (locationRateWindows.get(rateKey) ?? []).filter(
    (timestamp) => nowMs - timestamp < 1_000,
  );
  if (rateWindow.length >= maxUpdatesPerSecond) {
    throw new Error("Location update rate exceeded");
  }
  rateWindow.push(nowMs);
  locationRateWindows.set(rateKey, rateWindow);
  if (locationRateWindows.size > 20_000) {
    for (const [key, timestamps] of locationRateWindows) {
      const lastTimestamp = timestamps[timestamps.length - 1];
      if (lastTimestamp === undefined || nowMs - lastTimestamp >= 1_000) {
        locationRateWindows.delete(key);
      }
    }
  }

  if (bufferedPointCount >= maxBufferedPoints) {
    throw new Error("Tracking buffer is full");
  }
  const orderBuffer = bufferedLocations.get(input.orderId) ?? [];
  const event: TrackingEvent = {
    eventId: input.eventId ?? randomUUID(),
    type: "location",
    orderId: input.orderId,
    driverId,
    latitude: input.latitude,
    longitude: input.longitude,
    ...(input.accuracyM === undefined ? {} : { accuracyM: input.accuracyM }),
    ...(input.headingDeg === undefined ? {} : { headingDeg: input.headingDeg }),
    ...(input.speedMps === undefined ? {} : { speedMps: input.speedMps }),
    ...((await estimateDeliveryProgress(input.orderId, driverId, input)) ?? {}),
    recordedAt: recordedAt.toISOString(),
  };
  orderBuffer.push(event);
  bufferedLocations.set(input.orderId, orderBuffer);
  bufferedPointCount += 1;
  scheduleTrackingFlush();
}

export async function recordDriverLocation(
  userId: string,
  roles: Role[],
  input: unknown,
): Promise<void> {
  await publishLocation(userId, roles, locationSchema.parse(input));
}

const trackingBatchSchema = z.object({
  locations: z.array(
    z.object({
      ...locationSchema.shape,
      eventId: z.uuid(),
    }).strict(),
  ).min(1).max(100),
}).strict();

export async function recordDriverLocationBatch(
  userId: string,
  roles: Role[],
  input: unknown,
): Promise<{ acceptedCount: number; rejectedEventIds: string[] }> {
  const { locations } = trackingBatchSchema.parse(input);
  const orderedLocations = [...locations].sort(
    (left, right) =>
      Date.parse(left.recordedAt ?? "") - Date.parse(right.recordedAt ?? ""),
  );
  const rejectedEventIds: string[] = [];
  let acceptedCount = 0;
  for (const location of orderedLocations) {
    try {
      await publishLocation(userId, roles, location, true);
      acceptedCount += 1;
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        !discardableTelemetryRejections.has(error.code)
      ) {
        throw error;
      }
      rejectedEventIds.push(location.eventId);
      appRef?.log.warn(
        { code: error.code },
        "Buffered driver GPS fix was rejected by telemetry validation.",
      );
    }
  }
  await flushTrackingBuffers();
  return { acceptedCount, rejectedEventIds };
}

export async function publishChainRoutes(
  orderId: string,
  driverId: string,
  routes: ChainRouteMetadata,
): Promise<void> {
  await redis.publish(
    `${channelPrefix}${orderId}`,
    JSON.stringify({
      type: "chain.routes",
      orderId,
      driverId,
      routes,
      recordedAt: new Date().toISOString(),
    }),
  );
}

export async function publishOrderStatus(
  orderId: string,
  _status: string,
  recordedAt = new Date(),
  _storeStatus?: string,
  details?: Record<string, unknown>,
): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      isOnHold: true,
      driverProfileId: true,
      merchantId: true,
      storeStatus: true,
      updatedAt: true,
      fareAmd: true,
      customerId: true,
      driver: {
        select: {
          vehicleType: true,
          serviceTier: true,
          vehicleRegistration: true,
          vehicleMake: true,
          vehicleModel: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
      customer: {
        select: { expoPushToken: true, preferredLanguage: true },
      },
    },
  });
  if (!order) throw new Error("Cannot publish state for a missing order.");
  const status = order.isOnHold ? "ON_HOLD" : order.status;
  const stateRecordedAt = order.updatedAt ?? recordedAt;
  const isTerminal =
    status === OrderStatus.DELIVERED ||
    status === OrderStatus.COMPLETED ||
    status === OrderStatus.CANCELLED;
  const isRematching = status === OrderStatus.REQUESTED;
  if (isTerminal || isRematching) {
    await redis.del(
      etaKey(orderId),
      progressKey(orderId),
      remainingDistanceKey(orderId),
      etaRefreshKey(orderId),
    );
  }
  const estimate = isTerminal || isRematching
    ? {}
    : await getOrderDeliveryEstimate(orderId);
  const driverName = order.driver?.user
    ? `${order.driver.user.firstName} ${order.driver.user.lastName}`.trim()
    : "";
  const event = {
    type: "ORDER_STATE_CHANGED",
    orderId,
    status,
    isOnHold: order.isOnHold,
    driverProfileId: order.driverProfileId,
    merchantId: order.merchantId,
    ...(order.storeStatus ? { storeStatus: order.storeStatus } : {}),
    ...(driverName ? { driverName } : {}),
    ...(order.driver?.vehicleType
      ? { vehicleType: order.driver.vehicleType }
      : {}),
    ...(order.driver?.serviceTier
      ? { serviceTier: order.driver.serviceTier }
      : {}),
    ...(order.driver?.vehicleRegistration
      ? { licensePlate: order.driver.vehicleRegistration }
      : {}),
    fareAmd: order.fareAmd,
    ...(details ?? {}),
    ...estimate,
    recordedAt: stateRecordedAt.toISOString(),
  };
  const message = JSON.stringify(event);
  await Promise.all([
    redis.publish(`${channelPrefix}${orderId}`, message),
    redis.publish(ORDER_STATUS_EVENTS_CHANNEL, message),
  ]);
  const vehicleLabel = [
    order.driver?.vehicleMake,
    order.driver?.vehicleModel,
    order.driver?.vehicleRegistration ? `(${order.driver.vehicleRegistration})` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();
  void maybeSendTripMilestonePush({
    orderId,
    status: order.status,
    expoPushToken: order.customer?.expoPushToken,
    language: order.customer?.preferredLanguage,
    vehicleLabel: vehicleLabel || null,
    etaMinutes: estimate.etaAt
      ? Math.max(1, Math.round((Date.parse(estimate.etaAt) - Date.now()) / 60_000))
      : null,
    fareAmd: order.fareAmd,
  }).catch(() => undefined);
}

export async function publishCourierStoreVerified(
  orderId: string,
  verifiedAt = new Date(),
): Promise<void> {
  const message = JSON.stringify({
    type: "COURIER_AT_STORE_VERIFIED",
    orderId,
    status: OrderStatus.READY_FOR_DELIVERY,
    message: "Courier verified and collected your order from the venue",
    recordedAt: verifiedAt.toISOString(),
  });
  await Promise.all([
    redis.publish(`${channelPrefix}${orderId}`, message),
    redis.publish(ORDER_STATUS_EVENTS_CHANNEL, message),
  ]);
}

function takeBatch(orderId?: string): TrackingEvent[] {
  const batch: TrackingEvent[] = [];
  for (const [bufferOrderId, events] of bufferedLocations) {
    if (orderId && bufferOrderId !== orderId) continue;
    const count = Math.min(maxBatchSize - batch.length, events.length);
    batch.push(...events.splice(0, count));
    bufferedPointCount -= count;
    if (!events.length) bufferedLocations.delete(bufferOrderId);
    if (batch.length === maxBatchSize) break;
  }
  return batch;
}

async function persistTrackingBatch(
  batch: TrackingEvent[],
  publish = true,
): Promise<void> {
  if (!batch.length) return;
  const values = Prisma.join(
    batch.map((point) => Prisma.sql`(
      ${point.eventId},
      ${point.orderId},
      ${point.latitude},
      ${point.longitude},
      ${point.accuracyM ?? null},
      ${point.headingDeg ?? null},
      ${point.speedMps ?? null},
      ${new Date(point.recordedAt)},
      ST_SetSRID(ST_MakePoint(${point.longitude}, ${point.latitude}), 4326)
    )`),
  );
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "TrackingLog"
      ("eventId", "orderId", "latitude", "longitude", "accuracyM", "headingDeg", "speedMps", "recordedAt", "location")
    VALUES ${values}
    ON CONFLICT ("eventId") DO NOTHING
  `);

  const pipeline = redis.pipeline();
  for (const point of batch) {
    const serialized = JSON.stringify(point);
    pipeline.call(
      "XADD",
      `${streamPrefix}${point.orderId}`,
      "MAXLEN",
      "~",
      String(maxStreamPoints),
      "*",
      "eventId",
      point.eventId,
      "payload",
      serialized,
    );
    if (publish) pipeline.publish(`${channelPrefix}${point.orderId}`, serialized);
  }
  const results = await pipeline.exec();
  const failure = results?.find(([error]) => error);
  if (failure?.[0]) throw failure[0];
}

async function flushBufferedLocations(orderId?: string): Promise<void> {
  if (flushPromise) await flushPromise;
  const flush = async () => {
    while (bufferedPointCount > 0) {
      const batch = takeBatch(orderId);
      if (!batch.length) break;
      try {
        await persistTrackingBatch(batch);
      } catch (error) {
        for (const point of batch.reverse()) {
          const orderBuffer = bufferedLocations.get(point.orderId) ?? [];
          orderBuffer.unshift(point);
          bufferedLocations.set(point.orderId, orderBuffer);
          bufferedPointCount += 1;
        }
        appRef?.log.error(
          { errorName: error instanceof Error ? error.name : "UnknownError", batchSize: batch.length },
          "Tracking batch persistence failed; points retained for retry.",
        );
        throw error;
      }
    }
  };
  flushPromise = flush();
  try {
    await flushPromise;
  } finally {
    flushPromise = undefined;
  }
}

function scheduleTrackingFlush(delay = flushIntervalMs): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flushBufferedLocations().catch(() => {
      scheduleTrackingFlush(1_000);
    });
  }, delay);
  flushTimer.unref();
}

export async function flushTrackingBuffers(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = undefined;
  }
  await flushBufferedLocations();
}

async function flushLegacyTrackingTrail(orderId: string): Promise<void> {
  const key = `${trailPrefix}${orderId}`;
  const pendingKey = `${key}:flush:${randomUUID()}`;
  if (!(await redis.exists(key))) return;
  await redis.rename(key, pendingKey);
  try {
    const rows = await redis.lrange(pendingKey, 0, -1);
    if (!rows.length) {
      await redis.del(pendingKey);
      return;
    }
    const parsed: TrackingEvent[] = rows.map((row) => JSON.parse(row) as TrackingEvent);
    await persistTrackingBatch(parsed.reverse(), false);
    await redis.del(pendingKey);
  } catch (error) {
    const rows = await redis.lrange(pendingKey, 0, -1);
    if (rows.length) {
      const pipeline = redis.pipeline();
      pipeline.rpush(key, ...rows);
      pipeline.del(pendingKey);
      await pipeline.exec();
    }
    throw error;
  }
}

export async function flushTrackingTrail(orderId: string): Promise<void> {
  await flushBufferedLocations(orderId);
  await flushLegacyTrackingTrail(orderId);
}

function sendError(socket: WebSocket, code: string): void {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify({ type: "error", code }));
  }
}

async function handleMessage(socket: WebSocket, raw: Buffer | string): Promise<void> {
  let message: unknown;
  try {
    message = JSON.parse(typeof raw === "string" ? raw : raw.toString());
  } catch {
    sendError(socket, "INVALID_MESSAGE");
    return;
  }
  const client = socketState.get(socket);
  if (!client) {
    const authMessage = z.object({
      type: z.literal("auth"),
      accessToken: z.string().min(1).max(4096),
    }).strict().safeParse(message);
    if (!authMessage.success) {
      sendError(socket, "AUTH_REQUIRED");
      socket.close(1008, "Authentication required");
      return;
    }
    try {
      const claims = await authenticateAccessToken(appRef!, authMessage.data.accessToken);
      socketState.set(socket, {
        userId: claims.sub,
        sessionId: claims.sid,
        roles: claims.roles,
        subscribedOrders: new Set(),
      });
      socket.send(JSON.stringify({ type: "authenticated" }));
    } catch {
      sendError(socket, "INVALID_TOKEN");
      socket.close(1008, "Invalid token");
    }
    return;
  }

  const subscribe = z.object({
    type: z.literal("subscribe"),
    orderId: orderIdSchema,
  }).strict().safeParse(message);
  const heartbeat = z.object({
    type: z.literal("ping"),
  }).strict().safeParse(message);
  if (heartbeat.success) {
    socket.send(JSON.stringify({ type: "pong" }));
    return;
  }
  if (subscribe.success) {
    try {
      const currentClaims = await validateAccessClaims({
        sub: client.userId,
        sid: client.sessionId,
        roles: client.roles,
      });
      client.roles = currentClaims.roles;
    } catch {
      sendError(socket, "FORBIDDEN");
      socket.close(1008, "Account permissions changed");
      return;
    }
    if (!(await canAccessOrder(client.userId, client.roles, subscribe.data.orderId))) {
      sendError(socket, "FORBIDDEN");
      return;
    }
    if (client.subscribedOrders.size >= 20) {
      sendError(socket, "SUBSCRIPTION_LIMIT");
      return;
    }
    const orderId = subscribe.data.orderId;
    let sockets = clientsByOrder.get(orderId);
    if (!sockets) {
      sockets = new Set();
      clientsByOrder.set(orderId, sockets);
      await redisSubscriber.subscribe(`${channelPrefix}${orderId}`);
    }
    sockets.add(socket);
    client.subscribedOrders.add(orderId);
    socket.send(JSON.stringify({ type: "subscribed", orderId }));
    return;
  }

  const unsubscribe = z.object({
    type: z.literal("unsubscribe"),
    orderId: orderIdSchema,
  }).strict().safeParse(message);
  if (unsubscribe.success) {
    await removeSubscription(socket, unsubscribe.data.orderId);
    return;
  }

  const location = z.object({
    type: z.literal("location"),
    ...locationSchema.shape,
  }).strict().safeParse(message);
  if (location.success) {
    try {
      await publishLocation(client.userId, client.roles, location.data);
    } catch (error) {
      appRef?.log.warn(
        { errorName: error instanceof Error ? error.name : "UnknownError" },
        "Driver location update was rejected.",
      );
      sendError(
        socket,
        error instanceof Error && error.message === "Location update rate exceeded"
          ? "RATE_LIMITED"
          : error instanceof Error && error.message === "Tracking buffer is full"
            ? "TRACKING_BACKPRESSURE"
            : error instanceof ApiError
              ? error.code
              : "LOCATION_REJECTED",
      );
    }
    return;
  }

  const batch = z.object({
    type: z.literal("batch"),
    batchId: z.uuid(),
    locations: z.array(
      z.object({
        ...locationSchema.shape,
        eventId: z.uuid(),
      }).strict(),
    ).min(1).max(100),
  }).strict().safeParse(message);
  if (batch.success) {
    try {
      const acknowledgement = await recordDriverLocationBatch(
        client.userId,
        client.roles,
        { locations: batch.data.locations },
      );
      if (socket.readyState === 1) {
        socket.send(
          JSON.stringify({
            type: "batch.accepted",
            batchId: batch.data.batchId,
            ...acknowledgement,
          }),
        );
      }
    } catch (error) {
      appRef?.log.warn(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
          batchSize: batch.data.locations.length,
        },
        "Buffered driver GPS batch was rejected.",
      );
      sendError(
        socket,
        error instanceof ApiError
          ? error.code
          : error instanceof Error && error.name === "ZodError"
            ? "INVALID_LOCATION_BATCH"
            : "LOCATION_BATCH_REJECTED",
      );
    }
    return;
  }
  sendError(socket, "INVALID_MESSAGE");
}

async function removeSubscription(socket: WebSocket, orderId: string): Promise<void> {
  const client = socketState.get(socket);
  client?.subscribedOrders.delete(orderId);
  const sockets = clientsByOrder.get(orderId);
  sockets?.delete(socket);
  if (!sockets?.size) {
    clientsByOrder.delete(orderId);
    await redisSubscriber.unsubscribe(`${channelPrefix}${orderId}`);
  }
}

export async function registerTrackingWebsocket(app: FastifyInstance): Promise<void> {
  appRef = app;
  app.get(
    "/ws",
    {
      websocket: true,
      preValidation: async (request) => {
        const origin = request.headers.origin;
        const hostHeader = request.headers.host;
        const requestHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
        if (!isAllowedWebSocketOrigin(origin, env.CORS_ORIGINS, env.NODE_ENV, requestHost)) {
          app.log.warn(
            { origin, route: request.routeOptions.url },
            "WebSocket origin rejected: ORIGIN_NOT_ALLOWED",
          );
          throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This WebSocket origin is not allowed.");
        }
      },
    },
    (socket) => {
      socket.on("message", (data: Buffer | string) => {
        void handleMessage(socket, data).catch((error: unknown) => {
          app.log.error(
            { errorName: error instanceof Error ? error.name : "UnknownError" },
            "Could not process tracking WebSocket message.",
          );
          sendError(socket, "INTERNAL_ERROR");
        });
      });
      socket.on("close", () => {
        const state = socketState.get(socket);
        if (!state) return;
        for (const orderId of state.subscribedOrders) {
          void removeSubscription(socket, orderId).catch((error: unknown) => {
            app.log.error(
              { errorName: error instanceof Error ? error.name : "UnknownError" },
              "Could not clean up tracking WebSocket subscription.",
            );
          });
        }
        socketState.delete(socket);
      });
    },
  );
  app.addHook("onClose", async () => {
    appRef = null;
    clientsByOrder.clear();
    if (redisSubscriber.status === "ready") {
      await redisSubscriber.unsubscribe().catch((error: unknown) => {
        app.log.warn(
          { errorName: error instanceof Error ? error.name : "UnknownError" },
          "Could not unsubscribe tracking channels during shutdown.",
        );
      });
    }
  });
}
