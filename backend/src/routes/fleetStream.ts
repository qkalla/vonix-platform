import { OrderStatus, Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ServerResponse } from "node:http";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { requireAnyRole } from "../accessControl.js";
import {
  DRIVER_LOCATION_UPDATES_CHANNEL,
  ORDER_STATUS_EVENTS_CHANNEL,
  SUPPORT_EVENTS_CHANNEL,
  redisSubscriber,
} from "../redis.js";
import { assertStaffAccess } from "../staffAccess.js";

const STAFF_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.IN_OFFICE_VERIFIER,
  Role.FINANCE_MANAGER,
  Role.FINANCE_OPS,
  Role.SUPPORT_AGENT,
] as const;

const ACTIVE_ORDER_STATUSES = [
  OrderStatus.REQUESTED,
  OrderStatus.ACCEPTED,
  OrderStatus.DRIVER_EN_ROUTE,
  OrderStatus.ARRIVED_AT_PICKUP,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.READY_FOR_DELIVERY,
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
];

const CONGESTION_RADIUS_M = 400;
const CONGESTION_MAX_AGE_MS = 120_000;
const PARTNER_SCOPE_REFRESH_MS = 60_000;
const HEARTBEAT_MS = 25_000;
const GRID_CELL_DEG = 0.0025; // ~280m road-grid cells
const GRID_BROADCAST_MS = 8_000;

type TrafficGridCell = {
  lat: number;
  lng: number;
  level: "low" | "moderate" | "high";
  drivers: number;
};

type FleetScope =
  | { kind: "admin" }
  | { kind: "partner"; fleetPartnerId: string };

type SseClient = {
  raw: ServerResponse;
  scope: FleetScope;
  driverIds: Set<string> | null;
  heartbeat: NodeJS.Timeout;
};

type DriverPosition = {
  latitude: number;
  longitude: number;
  speedMps?: number;
  at: number;
};

const positions = new Map<string, DriverPosition>();
const clients = new Set<SseClient>();

export function activeFleetStreamClients(): number {
  return clients.size;
}
let subscriptionReady: Promise<void> | null = null;

function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function congestionFor(driverId: string): {
  level: "low" | "moderate" | "high";
  neighbors: number;
} {
  const pos = positions.get(driverId);
  if (!pos) return { level: "low", neighbors: 0 };
  const now = Date.now();
  let neighbors = 0;
  for (const [id, other] of positions) {
    if (id === driverId) continue;
    if (now - other.at > CONGESTION_MAX_AGE_MS) continue;
    if (distanceMeters(pos, other) <= CONGESTION_RADIUS_M) neighbors += 1;
  }
  return {
    level: neighbors >= 10 ? "high" : neighbors >= 4 ? "moderate" : "low",
    neighbors,
  };
}

function computeTrafficGrid(): TrafficGridCell[] {
  const now = Date.now();
  const cells = new Map<
    string,
    { count: number; speedSum: number; speedN: number; lat: number; lng: number }
  >();
  for (const pos of positions.values()) {
    if (now - pos.at > CONGESTION_MAX_AGE_MS) continue;
    const lat = Math.round(pos.latitude / GRID_CELL_DEG) * GRID_CELL_DEG;
    const lng = Math.round(pos.longitude / GRID_CELL_DEG) * GRID_CELL_DEG;
    const key = `${lat},${lng}`;
    const cell = cells.get(key) ?? { count: 0, speedSum: 0, speedN: 0, lat, lng };
    cell.count += 1;
    if (typeof pos.speedMps === "number" && pos.speedMps >= 0) {
      cell.speedSum += pos.speedMps;
      cell.speedN += 1;
    }
    cells.set(key, cell);
  }
  return [...cells.values()].map((cell) => {
    const avgSpeed = cell.speedN > 0 ? cell.speedSum / cell.speedN : null;
    let level: TrafficGridCell["level"] =
      cell.count >= 8 ? "high" : cell.count >= 4 ? "moderate" : "low";
    // Crawling fleet inside a cell = bottleneck even at moderate density.
    if (avgSpeed != null && avgSpeed < 1.5 && cell.count >= 3) {
      level = level === "low" ? "moderate" : "high";
    }
    return { lat: cell.lat, lng: cell.lng, level, drivers: cell.count };
  });
}

let gridBroadcastTimer: NodeJS.Timeout | null = null;

function ensureGridBroadcast(): void {
  if (gridBroadcastTimer) return;
  gridBroadcastTimer = setInterval(() => {
    if (!clients.size) {
      // No SSE consumers: stop the interval entirely instead of ticking a
      // no-op every 8s forever after the last admin/partner disconnects.
      if (gridBroadcastTimer) {
        clearInterval(gridBroadcastTimer);
        gridBroadcastTimer = null;
      }
      return;
    }
    const cells = computeTrafficGrid();
    for (const client of clients) {
      if (client.scope.kind === "admin") {
        write(client, { type: "traffic.grid", cells, at: new Date().toISOString() });
      }
    }
  }, GRID_BROADCAST_MS);
  gridBroadcastTimer.unref?.();
}

function scopeAllows(client: SseClient, driverId: string | null | undefined): boolean {
  if (client.scope.kind === "admin") return true;
  return Boolean(driverId && client.driverIds?.has(driverId));
}

function write(client: SseClient, payload: unknown): void {
  if (client.raw.writableEnded || client.raw.destroyed) return;
  try {
    client.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    clients.delete(client);
  }
}

async function partnerDriverIds(fleetPartnerId: string): Promise<Set<string>> {
  const assignments = await prisma.driverFleetAssignment.findMany({
    where: { fleetPartnerId, endedAt: null },
    select: { driverProfileId: true },
  });
  return new Set(assignments.map((a) => a.driverProfileId));
}

async function buildSnapshot(scope: FleetScope) {
  if (scope.kind === "partner") {
    const driverIds = await partnerDriverIds(scope.fleetPartnerId);
    const drivers = await prisma.driverProfile.findMany({
      where: { id: { in: [...driverIds] }, isOnline: true },
      select: {
        id: true,
        serviceTier: true,
        vehicleType: true,
        isVerified: true,
        latitude: true,
        longitude: true,
        locationRecordedAt: true,
        locationAccuracyM: true,
        user: { select: { firstName: true, lastName: true } },
      },
      take: 500,
    });
    const orders = driverIds.size
      ? await prisma.order.findMany({
          where: {
            driverProfileId: { in: [...driverIds] },
            status: { in: ACTIVE_ORDER_STATUSES },
          },
          select: orderSelect,
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : [];
    return { drivers, orders, merchants: [] as unknown[] };
  }

  const [orders, drivers, merchants] = await Promise.all([
    prisma.order.findMany({
      where: { status: { in: ACTIVE_ORDER_STATUSES } },
      select: orderSelect,
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.driverProfile.findMany({
      where: { isOnline: true },
      select: {
        id: true,
        serviceTier: true,
        vehicleType: true,
        isVerified: true,
        latitude: true,
        longitude: true,
        locationRecordedAt: true,
        locationAccuracyM: true,
        user: { select: { firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 500,
    }),
    prisma.merchantProfile.findMany({
      where: { acceptsOrders: true },
      select: {
        id: true,
        businessName: true,
        category: true,
        branches: {
          where: { isActive: true },
          select: { id: true, latitude: true, longitude: true, address: true },
          take: 20,
        },
      },
      take: 500,
    }),
  ]);
  return { drivers, orders, merchants, traffic: computeTrafficGrid() };
}

const orderSelect = {
  id: true,
  type: true,
  serviceTier: true,
  status: true,
  isOnHold: true,
  paymentMethod: true,
  fareAmd: true,
  pickupLabel: true,
  pickupLatitude: true,
  pickupLongitude: true,
  dropoffLabel: true,
  dropoffLatitude: true,
  dropoffLongitude: true,
  createdAt: true,
  driverProfileId: true,
  driver: {
    select: {
      id: true,
      latitude: true,
      longitude: true,
      vehicleType: true,
      serviceTier: true,
      user: { select: { firstName: true, lastName: true } },
    },
  },
} as const;

function ensureSubscription(): Promise<void> {
  if (!subscriptionReady) {
    subscriptionReady = (async () => {
      await Promise.all([
        redisSubscriber.subscribe(DRIVER_LOCATION_UPDATES_CHANNEL),
        redisSubscriber.subscribe(ORDER_STATUS_EVENTS_CHANNEL),
        redisSubscriber.subscribe(SUPPORT_EVENTS_CHANNEL),
      ]);
      redisSubscriber.on("message", (channel: string, raw: string) => {
        void handleBusMessage(channel, raw);
      });
    })();
  }
  return subscriptionReady;
}

async function handleBusMessage(channel: string, raw: string): Promise<void> {
  if (!clients.size) return;
  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return;
    payload = parsed as Record<string, unknown>;
  } catch {
    return;
  }

  if (channel === DRIVER_LOCATION_UPDATES_CHANNEL) {
    const driverId = typeof payload.driverId === "string" ? payload.driverId : null;
    if (!driverId) return;
    const latitude = Number(payload.latitude);
    const longitude = Number(payload.longitude);
    const hasCoords =
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      latitude >= -90 && latitude <= 90 &&
      longitude >= -180 && longitude <= 180;
    if (hasCoords) {
      positions.set(driverId, {
        latitude,
        longitude,
        ...(typeof payload.speedMps === "number" ? { speedMps: payload.speedMps } : {}),
        at: Date.now(),
      });
    } else if (payload.online === false) {
      positions.delete(driverId);
    }
    const congestion = hasCoords ? congestionFor(driverId) : undefined;
    const event = {
      type: hasCoords ? "driver.location" : "driver.presence",
      driverId,
      ...(hasCoords ? { latitude, longitude } : {}),
      ...(typeof payload.online === "boolean" ? { online: payload.online } : {}),
      ...(typeof payload.serviceTier === "string" ? { serviceTier: payload.serviceTier } : {}),
      ...(typeof payload.vehicleType === "string" ? { vehicleType: payload.vehicleType } : {}),
      ...(typeof payload.recordedAt === "string" ? { recordedAt: payload.recordedAt } : {}),
      ...(congestion ? { congestion } : {}),
    };
    for (const client of clients) {
      if (scopeAllows(client, driverId)) write(client, event);
    }
    return;
  }

  if (channel === SUPPORT_EVENTS_CHANNEL) {
    for (const client of clients) {
      if (client.scope.kind === "admin") write(client, payload);
    }
    return;
  }

  if (channel === ORDER_STATUS_EVENTS_CHANNEL) {
    const driverProfileId =
      typeof payload.driverProfileId === "string" ? payload.driverProfileId : null;
    const event = { ...payload, type: "order.status", sourceType: payload.type };
    for (const client of clients) {
      if (scopeAllows(client, driverProfileId)) write(client, event);
    }
  }
}

function sseHeaders(reply: { raw: ServerResponse }): void {
  reply.raw.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
}

function attachClient(
  request: FastifyRequest,
  reply: { raw: ServerResponse },
  scope: FleetScope,
): SseClient {
  const client: SseClient = {
    raw: reply.raw,
    scope,
    driverIds: null,
    heartbeat: setInterval(() => {
      try {
        reply.raw.write(`: ping ${Date.now()}\n\n`);
      } catch {
        /* socket closed */
      }
    }, HEARTBEAT_MS),
  };
  client.heartbeat.unref?.();
  clients.add(client);

  const cleanup = () => {
    clearInterval(client.heartbeat);
    if (client.scope.kind === "partner") {
      clearInterval((client as PartnerClient).scopeRefresh);
    }
    clients.delete(client);
  };
  request.raw.on("close", cleanup);
  reply.raw.on("close", cleanup);
  reply.raw.on("error", cleanup);
  return client;
}

type PartnerClient = SseClient & { scopeRefresh?: NodeJS.Timeout };

async function openStream(
  request: FastifyRequest,
  reply: { raw: ServerResponse },
  scope: FleetScope,
): Promise<void> {
  await ensureSubscription();
  ensureGridBroadcast();
  sseHeaders(reply);
  const client = attachClient(request, reply, scope);

  if (scope.kind === "partner") {
    const partnerClient = client as PartnerClient;
    const refresh = async () => {
      try {
        partnerClient.driverIds = await partnerDriverIds(scope.fleetPartnerId);
      } catch {
        /* transient DB error — keep previous scope */
      }
    };
    await refresh();
    partnerClient.scopeRefresh = setInterval(() => void refresh(), PARTNER_SCOPE_REFRESH_MS);
    partnerClient.scopeRefresh.unref?.();
  }

  try {
    const snapshot = await buildSnapshot(scope);
    write(client, { type: "snapshot", ...snapshot, at: new Date().toISOString() });
  } catch {
    write(client, {
      type: "snapshot",
      drivers: [],
      orders: [],
      merchants: [],
      at: new Date().toISOString(),
    });
  }
}

export async function adminFleetStreamRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    if (queryToken && !request.headers.authorization) {
      request.headers.authorization = `Bearer ${queryToken}`;
    }
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/fleet/stream", async (request, reply) => {
    const roles = request.user?.roles ?? [];
    if (!roles.some((role) => (STAFF_ROLES as readonly Role[]).includes(role))) {
      throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
    }
    await openStream(request, reply, { kind: "admin" });
    return reply;
  });
}

export async function partnerFleetStreamRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    if (queryToken && !request.headers.authorization) {
      request.headers.authorization = `Bearer ${queryToken}`;
    }
    await app.authenticate(request);
  });

  app.get("/fleet/stream", async (request, reply) => {
    requireAnyRole(request.user.roles, [Role.FLEET_PARTNER_ADMIN]);
    const fleetPartnerId = request.user.fleetPartnerId;
    if (!fleetPartnerId) {
      throw new ApiError(403, "FLEET_SCOPE_MISSING", "This account is not bound to a fleet partner.");
    }
    await openStream(request, reply, { kind: "partner", fleetPartnerId });
    return reply;
  });
}
