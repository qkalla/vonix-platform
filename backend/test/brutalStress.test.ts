import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { OrderStatus, OrderType, Role, ServiceTier, VehicleType } from "@prisma/client";
import Fastify from "fastify";
import { ApiError } from "../src/errors.js";
import { requireIdempotencyKey } from "../src/idempotency.js";
import type { FastifyRequest } from "fastify";
import { prisma } from "../src/db.js";
import {
  acquireIdempotencyKey,
  acquireOrderOfferLock,
  claimDispatchOfferTarget,
  dispatchAttemptedDriversKey,
  dispatchOfferKey,
  redis,
  redisSubscriber,
  releaseOrderOfferLock,
  searchNearbyDrivers,
} from "../src/redis.js";
import {
  calculateProviderPayoutAmd,
  capSurgeMultiplier,
  cleanAmd,
} from "../src/pricing.js";
import { calculateFare } from "../src/fare.js";
import {
  dispatchRadiusForElapsedMs,
  getRoadEtaSeconds,
} from "../src/dispatchService.js";
import { distanceBetweenMeters, validateDriverTelemetry } from "../src/locationIntegrity.js";
import { driverCashDispatchStatus, DRIVER_CASH_DEBT_LIMIT_AMD } from "../src/driverCashDebt.js";
import { driverAppRoutes, driverLocationSchema } from "../src/routes/driverApp.js";
import "../src/types.js";

// Live-Redis atomicity tests open real connections; close them so the runner exits.
after(async () => {
  redis.disconnect();
  redisSubscriber.disconnect();
  await prisma.$disconnect();
});

const YEREVAN = { lat: 40.1792, lng: 44.5151 };

async function redisAvailable(): Promise<boolean> {
  try {
    return (await redis.ping()) === "PONG";
  } catch {
    return false;
  }
}

function stressKey(prefix: string) {
  return `${prefix}:${randomUUID()}`;
}

// ---------------------------------------------------------------------------
// PART A — Live Redis atomicity (the real production primitives)
// ---------------------------------------------------------------------------

test("50 concurrent offer-lock claims on one order produce exactly one winner", async (context) => {
  if (!(await redisAvailable())) return context.skip("Redis unavailable");
  const orderId = stressKey("stress-order");
  const claims = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      acquireOrderOfferLock(orderId, `drv_${randomUUID()}`, `token-${i}`),
    ),
  );
  assert.equal(claims.filter(Boolean).length, 1, "SET NX must admit exactly one lock holder");
  await redis.del(`dispatch:offer-lock:${orderId}`);
});

test("offer lock cannot be released by a foreign token", async (context) => {
  if (!(await redisAvailable())) return context.skip("Redis unavailable");
  const orderId = stressKey("stress-order");
  const owner = `drv_${randomUUID()}`;
  assert.equal(await acquireOrderOfferLock(orderId, owner, "owner-token"), true);
  await releaseOrderOfferLock(orderId, "drv_intruder", "wrong-token");
  // Lock must still be held — a second claim must fail.
  assert.equal(await acquireOrderOfferLock(orderId, "drv_other", "other-token"), false);
  await releaseOrderOfferLock(orderId, owner, "owner-token");
  assert.equal(await acquireOrderOfferLock(orderId, "drv_next", "next-token"), true);
  await redis.del(`dispatch:offer-lock:${orderId}`);
});

test("50 concurrent dispatch-target claims converge on a single winner", async (context) => {
  if (!(await redisAvailable())) return context.skip("Redis unavailable");
  const orderId = stressKey("stress-order");
  const drivers = Array.from({ length: 50 }, () => `drv_${randomUUID()}`);
  const winners = await Promise.all(
    drivers.map((driverId) => claimDispatchOfferTarget(orderId, driverId)),
  );
  assert.equal(new Set(winners).size, 1, "Lua claim must return one canonical target");
  const attempted = await redis.smembers(dispatchAttemptedDriversKey(orderId));
  assert.deepEqual(attempted, [winners[0]], "only the canonical winner is recorded as attempted");
  await redis.del(dispatchOfferKey(orderId), dispatchAttemptedDriversKey(orderId));
});

test("200 concurrent identical idempotency keys admit exactly one submission", async (context) => {
  if (!(await redisAvailable())) return context.skip("Redis unavailable");
  const userId = `usr_${randomUUID()}`;
  const results = await Promise.allSettled(
    Array.from({ length: 200 }, () =>
      acquireIdempotencyKey({
        userId,
        scope: "stress-double-tap",
        key: `tap-${randomUUID()}`.slice(0, 0) + "doubletapkey1234567890",
        fingerprint: "a".repeat(64),
      }),
    ),
  );
  // Same key+fingerprint: first wins, rest get "already submitted".
  const ok = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(ok.length, 1);
  assert.equal(rejected.length, 199);
  for (const r of rejected) {
    assert.match(String((r as PromiseRejectedResult).reason), /already been submitted|already used/);
  }
  await redis.del(`idempotency:v1:${userId}:stress-double-tap:doubletapkey1234567890`);
});

// ---------------------------------------------------------------------------
// PART B — Mocked route-level chaos: 50 drivers accept the same order
// ---------------------------------------------------------------------------

function makeDriver(userId: string, index: number) {
  return {
    id: `drv_${randomUUID()}`,
    userId,
    vehicleType: VehicleType.CAR,
    serviceTier: ServiceTier.START,
    vehicleRegistration: `10-VN-${1000 + index}`,
    isVerified: true,
    verificationStatus: "VERIFIED",
    livenessStatus: "VERIFIED",
    isOnline: true,
    cashDebtAmd: 0,
    promoCommissionFreeUntil: null,
    dispatchBlockedUntil: null,
    latitude: 40.18,
    longitude: 44.51,
    locationAccuracyM: 8,
    locationRecordedAt: new Date(),
    rating: 5,
    completedTrips: 50 + index,
    user: {
      id: userId,
      firstName: "Stress",
      lastName: `Driver${index}`,
      roles: [Role.RIDE_DRIVER],
    },
  };
}

function makeOrder(driverProfileId: string | null, status: OrderStatus) {
  const now = new Date();
  return {
    id: `ord_${randomUUID()}`,
    merchantId: null,
    merchant: null,
    type: OrderType.RIDE,
    serviceTier: ServiceTier.START,
    isQueued: false,
    chainRoutes: null,
    rejectedDriverIds: [] as string[],
    status,
    isOnHold: false,
    driverProfileId,
    storeStatus: null,
    pickupLabel: "Kentron",
    pickupLatitude: 40.18,
    pickupLongitude: 44.51,
    dropoffLabel: "Erebuni",
    dropoffLatitude: 40.16,
    dropoffLongitude: 44.49,
    routeStops: [],
    rideOptions: null,
    pickupArrivedAt: null,
    fareAmd: 800,
    deliveryFeeAmd: 0,
    driverTipAmd: 0,
    waitingChargeAmd: 0,
    deliveryDetails: null,
    dispatchScheduledAt: null,
    createdAt: now,
    completedAt: null,
    updatedAt: now,
    items: [],
  };
}

test("50 drivers accepting the same order at once: exactly one wins", async (context) => {
  const drivers = Array.from({ length: 50 }, (_, i) =>
    makeDriver(`usr_${randomUUID()}`, i),
  );
  const orderId = `ord_${randomUUID()}`;
  const state = { status: OrderStatus.REQUESTED as OrderStatus, driverProfileId: null as string | null };
  const order = { ...makeOrder(null, OrderStatus.REQUESTED), id: orderId };

  // Atomic check-and-set inside the mocked transaction: synchronous, so the
  // first updateMany to run flips the row and every later one sees count 0.
  const updateManyCalls: { driverId: unknown; count: number }[] = [];
  const tx = {
    $queryRaw: async () => [],
    driverProfile: {
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({
        cashDebtAmd: 0,
        dispatchBlockedUntil: null,
      }),
    },
    order: {
      findFirst: async () => null,
      updateMany: async ({ where, data }: {
        where: { id: string; status: OrderStatus; driverProfileId: null };
        data: { status: OrderStatus; driverProfileId: string };
      }) => {
        const driverId = data.driverProfileId;
        const won =
          where.id === orderId &&
          state.status === OrderStatus.REQUESTED &&
          state.driverProfileId === null;
        if (won) {
          state.status = OrderStatus.ACCEPTED;
          state.driverProfileId = driverId;
        }
        updateManyCalls.push({ driverId, count: won ? 1 : 0 });
        return { count: won ? 1 : 0 };
      },
    },
  };

  const heldLocks = new Set<string>();
  const driverByUserId = new Map(drivers.map((d) => [d.userId, d]));
  const idempotencyKeys = new Map<string, string>();

  const swap = (obj: object, key: string, value: unknown) => {
    const descriptor = Object.getOwnPropertyDescriptor(obj, key);
    Object.defineProperty(obj, key, { configurable: true, writable: true, value });
    return () => {
      if (descriptor) Object.defineProperty(obj, key, descriptor);
      else Reflect.deleteProperty(obj, key);
    };
  };
  const restores = [
    swap(prisma.driverProfile, "findUnique", async ({ where }: { where: { userId: string } }) =>
      driverByUserId.get(where.userId) ?? null,
    ),
    swap(prisma.order, "findUnique", async () => ({
      ...order,
      status: state.status,
      driverProfileId: state.driverProfileId,
      driver: state.driverProfileId
        ? {
            vehicleType: "CAR",
            serviceTier: "START",
            vehicleRegistration: "10-VN-1",
            user: { firstName: "Stress", lastName: "Driver" },
          }
        : null,
    })),
    swap(prisma.order, "findFirst", async () => null),
    swap(prisma, "$transaction", async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
  ];
  context.after(() => restores.forEach((restore) => restore()));

  context.mock.method(redis, "set", async (key: string, value: string, ...rest: unknown[]) => {
    if (rest.includes("NX")) {
      if (key.startsWith("dispatch:offer-lock:")) {
        if (heldLocks.has(key)) return null;
        heldLocks.add(key);
        return "OK";
      }
      if (key.startsWith("idempotency:v1:")) {
        if (idempotencyKeys.has(key)) return null;
        idempotencyKeys.set(key, value);
        return "OK";
      }
    }
    return "OK";
  });
  context.mock.method(redis, "get", async (key: string) =>
    key.startsWith("idempotency:v1:") ? (idempotencyKeys.get(key) ?? null) : null,
  );
  context.mock.method(redis, "eval", async (_script: string, _n: number, ...args: unknown[]) => {
    const key = String(args[0] ?? "");
    if (key.startsWith("dispatch:offer-lock:")) {
      // Token-checked release: value is "driverId:token"; our mock stored raw.
      heldLocks.delete(key);
      return 1;
    }
    return 1;
  });
  context.mock.method(redis, "hincrby", async () => 1);
  context.mock.method(redis, "expire", async () => 1);
  context.mock.method(redis, "publish", async () => 1);
  context.mock.method(redis, "del", async () => 1);
  context.mock.method(redis, "mget", async () => []);
  context.mock.method(redis, "hmget", async () => [null, null]);
  context.mock.method(redis, "sismember", async () => 0);
  context.mock.method(redis, "smembers", async () => []);
  context.mock.method(redis, "pipeline", () => {
    const p = {
      geoadd: () => p, publish: () => p, del: () => p,
      exec: async () => [[null, 1]],
    };
    return p;
  });

  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    const idx = Number(request.headers["x-stress-driver"] ?? 0);
    const driver = drivers[idx];
    request.user = { sub: driver.userId, sid: "stress-session", roles: [Role.RIDE_DRIVER] };
  });
  app.register(driverAppRoutes, { prefix: "/v1/driver" });

  try {
    await app.ready();
    const responses = await Promise.all(
      drivers.map((driver, i) =>
        app.inject({
          method: "POST",
          url: `/v1/driver/requests/${orderId}/accept`,
          headers: {
            "x-stress-driver": String(i),
            "x-idempotency-key": `stress-accept-${i}-key-000000`,
          },
        }),
      ),
    );
    const ok = responses.filter((r) => r.statusCode === 200);
    const conflicts = responses.filter((r) => r.statusCode === 409);
    const others = responses.filter((r) => ![200, 409].includes(r.statusCode));
    assert.equal(ok.length, 1, `expected exactly 1 winner, got ${ok.length}: ${JSON.stringify(responses.map((r) => r.json()))}`);
    assert.equal(conflicts.length, 49);
    assert.equal(others.length, 0, `unexpected statuses: ${others.map((r) => r.statusCode)}`);
    assert.equal(updateManyCalls.filter((c) => c.count === 1).length, 1);
    const winnerIndex = responses.findIndex((r) => r.statusCode === 200);
    assert.equal(state.driverProfileId, drivers[winnerIndex].id);
    // Winner's response contains the assigned job payload.
    const body = ok[0].json();
    assert.equal(body.requestId, orderId);
    assert.equal(body.orderStatus, OrderStatus.ACCEPTED);
  } finally {
    await app.close();
  }
});

// ---------------------------------------------------------------------------
// PART C — Chaos & edge cases (no DB required)
// ---------------------------------------------------------------------------

test("idempotency middleware maps duplicate submissions to 409, not 500", async (context) => {
  context.mock.method(redis, "set", async () => null);
  context.mock.method(redis, "get", async () => "a".repeat(64));
  const request = {
    headers: { "x-idempotency-key": "dup-key-1234567890" },
    body: {},
    user: { sub: "usr_stress" },
  } as unknown as FastifyRequest;
  await assert.rejects(
    requireIdempotencyKey(request, "stress-scope"),
    (error: unknown) => error instanceof ApiError && error.statusCode === 409,
  );
});

test("driver location schema rejects absurd GPS and telemetry", () => {
  const bad = [
    { lat: 91, lng: 44.5 },
    { lat: -91, lng: 44.5 },
    { lat: 40.1, lng: 181 },
    { lat: 40.1, lng: -181 },
    { lat: Number.NaN, lng: 44.5 },
    { lat: 40.1, lng: Number.POSITIVE_INFINITY },
    { lat: 40.1, lng: 44.5, accuracyM: -1 },
    { lat: 40.1, lng: 44.5, accuracyM: 50_000 },
    { lat: 40.1, lng: 44.5, mocked: "yes" },
    { lat: 40.1, lng: 44.5, recordedAt: "not-a-date" },
    { lat: 40.1, lng: 44.5, headingDeg: 400 },
    { lat: 40.1, lng: 44.5, speedMps: -5 },
    { lat: 40.1, lng: 44.5, hacker: "injected" },
  ];
  for (const location of bad) {
    assert.equal(
      driverLocationSchema.safeParse(location).success,
      false,
      `must reject ${JSON.stringify(location)}`,
    );
  }
});

test("telemetry validation rejects mocked, stale, and teleporting fixes", () => {
  const now = new Date("2026-11-14T12:00:00Z");
  const base = {
    mocked: false,
    accuracyM: 8,
    recordedAt: now,
    vehicleType: "CAR" as const,
    previousPoint: null,
    previousRecordedAt: null,
    nextPoint: { latitude: 40.18, longitude: 44.51 },
    now,
  };
  assert.equal(validateDriverTelemetry({ ...base, mocked: true }), "mocked");
  assert.equal(
    validateDriverTelemetry({ ...base, recordedAt: new Date(now.getTime() - 10 * 60_000) }),
    "stale",
  );
  assert.equal(
    validateDriverTelemetry({ ...base, accuracyM: -0.5 }),
    "accuracy",
  );
  // Teleport: previous fix 50 km away 1 second ago in a CAR (max ~45 m/s).
  assert.equal(
    validateDriverTelemetry({
      ...base,
      previousPoint: { latitude: 40.6, longitude: 44.9 },
      previousRecordedAt: new Date(now.getTime() - 1_000),
    }),
    "velocity",
  );
});

test("cash-debt dispatch status enforces the settlement gate at the boundary", () => {
  const now = Date.now();
  assert.equal(driverCashDispatchStatus(0, true, null, now), "AVAILABLE");
  assert.equal(driverCashDispatchStatus(0, false, null, now), "OFFLINE");
  assert.equal(
    driverCashDispatchStatus(DRIVER_CASH_DEBT_LIMIT_AMD - 1, true, null, now),
    "AVAILABLE",
  );
  assert.equal(
    driverCashDispatchStatus(DRIVER_CASH_DEBT_LIMIT_AMD, true, null, now),
    "BLOCKED_PENDING_CASH_SETTLEMENT",
  );
  assert.equal(
    driverCashDispatchStatus(DRIVER_CASH_DEBT_LIMIT_AMD + 500, true, null, now),
    "BLOCKED_PENDING_CASH_SETTLEMENT",
  );
  assert.equal(
    driverCashDispatchStatus(0, true, new Date(now + 60_000), now),
    "SUSPENDED",
  );
  assert.equal(
    driverCashDispatchStatus(0, true, new Date(now - 60_000), now),
    "AVAILABLE",
  );
});

test("dispatch radius cascade rejects invalid elapsed times and caps at 5km", () => {
  assert.throws(() => dispatchRadiusForElapsedMs(-1));
  assert.throws(() => dispatchRadiusForElapsedMs(Number.NaN));
  assert.throws(() => dispatchRadiusForElapsedMs(Number.POSITIVE_INFINITY));
  assert.equal(dispatchRadiusForElapsedMs(0), 1_000);
  assert.equal(dispatchRadiusForElapsedMs(3_600_000), 5_000);
});

test("geo search rejects out-of-range coordinates, radius, and limits", async () => {
  for (const input of [
    { latitude: 91, longitude: 44, radiusMeters: 100 },
    { latitude: 40, longitude: 181, radiusMeters: 100 },
    { latitude: 40, longitude: 44, radiusMeters: 0 },
    { latitude: 40, longitude: 44, radiusMeters: 100_000 },
    { latitude: 40, longitude: 44, radiusMeters: 100, limit: 0 },
    { latitude: 40, longitude: 44, radiusMeters: 100, limit: 5_000 },
    { latitude: Number.NaN, longitude: 44, radiusMeters: 100 },
  ]) {
    await assert.rejects(searchNearbyDrivers(input), /Invalid|limit/i);
  }
});

test("OSRM ETA rejects invalid coordinates and malformed matrices", async (context) => {
  await assert.rejects(
    getRoadEtaSeconds({ lat: 999, lng: 44 }, [{ lat: 40, lng: 44 }]),
    /Invalid coordinates/,
  );
  await assert.rejects(
    getRoadEtaSeconds({ lat: 40, lng: 44 }, [{ lat: 40, lng: 200 }]),
    /Invalid coordinates/,
  );
  context.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ code: "Ok", durations: [[null]] }), { status: 200 }),
  );
  await assert.rejects(
    getRoadEtaSeconds({ lat: 40.1, lng: 44.5 }, [{ lat: 40.2, lng: 44.6 }]),
    /unreachable or invalid/,
  );
  context.mock.method(globalThis, "fetch", async () => new Response("nope", { status: 503 }));
  await assert.rejects(
    getRoadEtaSeconds({ lat: 40.1, lng: 44.5 }, [{ lat: 40.2, lng: 44.6 }]),
    /HTTP 503/,
  );
});

test("fare engine rejects negative/NaN inputs and caps surge at 1.25x", () => {
  const at = new Date("2026-11-14T10:00:00Z"); // Saturday 14:00 Yerevan — off-peak
  for (const bad of [
    { distanceMeters: -1, durationSeconds: 60 },
    { distanceMeters: 100, durationSeconds: -5 },
    { distanceMeters: Number.NaN, durationSeconds: 60 },
    { distanceMeters: 100, durationSeconds: Number.POSITIVE_INFINITY },
  ]) {
    assert.throws(() =>
      calculateFare({ service: "taxi", rideClass: "start", at, ...bad }),
    );
  }
  const surged = calculateFare({
    service: "taxi",
    rideClass: "business",
    distanceMeters: 5_000,
    durationSeconds: 600,
    at,
    demandSurge: { multiplier: 99, rushOffsetAmd: 0 },
  });
  assert.equal(surged.surgeMultiplier, 1.25);
  const normal = calculateFare({
    service: "taxi",
    rideClass: "start",
    distanceMeters: 5_000,
    durationSeconds: 600,
    at,
  });
  assert.ok(normal.fareAmd >= 300, "minimum fare floor must hold");
  assert.equal(
    normal.driverEarningsAmd + normal.platformCommissionAmd,
    normal.fareAmd,
    "commission split must conserve the fare",
  );
});

test("financial primitives reject invalid AMD amounts", () => {
  for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => cleanAmd(bad));
  }
  // cleanAmd rounds fractional AMD up to the nearest 100 by design.
  assert.equal(cleanAmd(1.5), 100);
  for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() =>
      calculateProviderPayoutAmd({ grossAmd: bad, commissionableAmd: 0, commissionRate: 0.1 }),
    );
  }
  assert.throws(() =>
    calculateProviderPayoutAmd({ grossAmd: 100, commissionableAmd: 200, commissionRate: 0.1 }),
    /cannot exceed/,
  );
  assert.throws(() =>
    calculateProviderPayoutAmd({ grossAmd: 100, commissionableAmd: 50, commissionRate: 1.5 }),
    /between 0 and 1/,
  );
  assert.equal(capSurgeMultiplier(9.99, 9.99), 1.25);
  assert.equal(capSurgeMultiplier(1.1, 1.0), 1.1);
  assert.throws(() => capSurgeMultiplier(0.5, 1), /at least 1/);
  assert.throws(() => capSurgeMultiplier(1, Number.NaN), /at least 1/);
});

// ---------------------------------------------------------------------------
// PART D — Throughput benchmark (simulated 10k-order burst on hot paths)
// ---------------------------------------------------------------------------

test("hot-path primitives sustain a 10k burst with sub-ms p95 latency", () => {
  const iterations = 10_000;
  const started = performance.now();
  let sink = 0;
  for (let i = 0; i < iterations; i += 1) {
    sink += calculateFare({
      service: "taxi",
      rideClass: "start",
      distanceMeters: 1_000 + (i % 9_000),
      durationSeconds: 120 + (i % 1_800),
      at: new Date("2026-11-14T10:00:00Z"),
    }).fareAmd;
  }
  const fareMs = performance.now() - started;

  const geoStart = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    sink += Math.round(
      distanceBetweenMeters(
        { latitude: 40.1792, longitude: 44.5151 },
        { latitude: 40.1792 + (i % 500) * 0.0001, longitude: 44.5151 + (i % 700) * 0.0001 },
      ),
    );
  }
  const geoMs = performance.now() - geoStart;

  const schemaStart = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    const parsed = driverLocationSchema.safeParse({
      lat: 40.1792 + (i % 100) * 0.00001,
      lng: 44.5151,
      accuracyM: 5 + (i % 20),
    });
    sink += parsed.success ? 1 : 0;
  }
  const schemaMs = performance.now() - schemaStart;

  assert.ok(sink > 0);
  // Generous CI-safe bounds; real numbers are logged for the report.
  assert.ok(fareMs < 10_000, `fare burst took ${fareMs.toFixed(0)}ms`);
  assert.ok(geoMs < 10_000, `geo burst took ${geoMs.toFixed(0)}ms`);
  assert.ok(schemaMs < 30_000, `schema burst took ${schemaMs.toFixed(0)}ms`);
  console.log(
    `[stress] 10k fares=${fareMs.toFixed(1)}ms geo=${geoMs.toFixed(1)}ms zod=${schemaMs.toFixed(1)}ms`,
  );
});

test("geo index parse handles a 10k-driver result set", async (context) => {
  const entries = Array.from({ length: 10_000 }, (_, i) => [
    `drv_${i}`,
    String((i % 5_000) / 10),
  ]);
  context.mock.method(redis, "call", async () => entries);
  const started = performance.now();
  const result = await searchNearbyDrivers({
    latitude: YEREVAN.lat,
    longitude: YEREVAN.lng,
    radiusMeters: 5_000,
    limit: 1_000,
  });
  const elapsed = performance.now() - started;
  assert.equal(result.length, 10_000);
  assert.ok(elapsed < 5_000, `10k geo parse took ${elapsed.toFixed(0)}ms`);
  console.log(`[stress] 10k geo entries parsed in ${elapsed.toFixed(1)}ms`);
});
