import assert from "node:assert/strict";
import { OrderType, Role, ServiceTier, VehicleType } from "@prisma/client";
import { test } from "node:test";
import {
  calculateChainRoutes,
  calculateDriverDispatchScore,
  canDriverServeOrder,
  dispatchElapsedMs,
  dispatchRadiusForElapsedMs,
  dispatchCapacityForOrder,
  distanceFromPointToRouteMeters,
  dispatchOriginForOrder,
  eligibleOrderTypes,
  getRoadDistanceMeters,
  getRoadEtaSeconds,
  getChainEligibility,
  MOPED_DELIVERY_DISPATCH_RADIUS_METERS,
  MOPED_DISPATCH_MAX_ETA_SECONDS,
  rankNearbyDispatchCandidates,
  requiresCarForOrder,
  serviceTierForOrder,
  totalOrderQuantity,
} from "../src/dispatchService.js";
import { redis } from "../src/redis.js";

test("maps each order type to one dispatch service tier", () => {
  assert.equal(serviceTierForOrder(OrderType.RIDE, ServiceTier.BUSINESS), ServiceTier.BUSINESS);
  assert.equal(serviceTierForOrder(OrderType.EXPRESS_MOPED), ServiceTier.MOPED_EXPRESS);
  assert.equal(serviceTierForOrder(OrderType.CARGO), ServiceTier.CARGO);
  assert.equal(serviceTierForOrder(OrderType.FOOD_DELIVERY), ServiceTier.FOOD_DELIVERY);
  assert.equal(serviceTierForOrder(OrderType.GROCERY_PICKUP), ServiceTier.GROCERY);
  assert.equal(serviceTierForOrder(OrderType.PHARMA_PRESCRIPTION), ServiceTier.PHARMACY);
});

test("expands cascade search radius every eight seconds up to five kilometers", () => {
  assert.equal(dispatchRadiusForElapsedMs(0), 1_000);
  assert.equal(dispatchRadiusForElapsedMs(7_999), 1_000);
  assert.equal(dispatchRadiusForElapsedMs(8_000), 2_000);
  assert.equal(dispatchRadiusForElapsedMs(32_000), 5_000);
  assert.equal(dispatchRadiusForElapsedMs(60_000), 5_000);
  assert.throws(() => dispatchRadiusForElapsedMs(-1), /non-negative/i);
});

test("moped merchant dispatch searches far enough to reach couriers across Yerevan", () => {
  assert.equal(MOPED_DELIVERY_DISPATCH_RADIUS_METERS, 10_000);
});

test("restarts radius expansion from the driver disconnect rematch time", () => {
  const createdAt = 1_000_000;
  const rematchStartedAt = createdAt + 120_000;
  assert.equal(dispatchElapsedMs(rematchStartedAt, createdAt, rematchStartedAt), 0);
  assert.equal(
    dispatchRadiusForElapsedMs(
      dispatchElapsedMs(rematchStartedAt + 8_000, createdAt, rematchStartedAt),
    ),
    2_000,
  );
  assert.equal(dispatchRadiusForElapsedMs(dispatchElapsedMs(createdAt + 32_000, createdAt)), 5_000);
});

test("filters rides by exact service tier while keeping taxi classes role and vehicle safe", () => {
  const businessDriver = {
    roles: [Role.RIDE_DRIVER],
    vehicleType: VehicleType.CAR,
    serviceTier: ServiceTier.BUSINESS,
  };
  assert.deepEqual(eligibleOrderTypes(businessDriver), [OrderType.RIDE]);
  assert.equal(
    canDriverServeOrder(businessDriver, {
      type: OrderType.RIDE,
      serviceTier: ServiceTier.BUSINESS,
    }),
    true,
  );
  assert.equal(
    canDriverServeOrder(businessDriver, {
      type: OrderType.RIDE,
      serviceTier: ServiceTier.COMFORT,
    }),
    false,
  );
  assert.deepEqual(
    eligibleOrderTypes({
      roles: [Role.RIDE_DRIVER],
      vehicleType: VehicleType.CAR,
      serviceTier: ServiceTier.MOPED_EXPRESS,
    }),
    [],
  );
});

test("lets moped couriers serve small direct, food, grocery, and pharmacy deliveries", () => {
  const mopedTiers = [
    ServiceTier.MOPED_EXPRESS,
    ServiceTier.FOOD_DELIVERY,
    ServiceTier.GROCERY,
    ServiceTier.PHARMACY,
  ];
  const deliverableOrders = [
    [OrderType.EXPRESS_MOPED, ServiceTier.MOPED_EXPRESS],
    [OrderType.FOOD_DELIVERY, ServiceTier.FOOD_DELIVERY],
    [OrderType.GROCERY_PICKUP, ServiceTier.GROCERY],
    [OrderType.PHARMA_PRESCRIPTION, ServiceTier.PHARMACY],
  ] as const;
  for (const serviceTier of mopedTiers) {
    const mopedDriver = {
      roles: [Role.MOPED_COURIER],
      vehicleType: VehicleType.MOPED,
      serviceTier,
    };
    assert.equal(eligibleOrderTypes(mopedDriver).length, deliverableOrders.length);
    for (const [type, orderTier] of deliverableOrders) {
      assert.equal(
        canDriverServeOrder(mopedDriver, { type, serviceTier: orderTier }),
        true,
        `${serviceTier} courier should serve ${type}`,
      );
    }
  }

  const cargoDriver = {
    roles: [Role.CARGO_DRIVER],
    vehicleType: VehicleType.VAN,
    serviceTier: ServiceTier.CARGO,
  };
  assert.deepEqual(eligibleOrderTypes(cargoDriver), [OrderType.CARGO]);
  assert.equal(
    canDriverServeOrder(cargoDriver, {
      type: OrderType.CARGO,
      serviceTier: ServiceTier.CARGO,
    }),
    true,
  );
  assert.deepEqual(
    eligibleOrderTypes({
      ...cargoDriver,
      vehicleType: VehicleType.MOPED,
    }),
    [],
  );
});

test("routes merchant orders by item quantity at the eight-item moped limit", () => {
  const mopedDriver = {
    roles: [Role.MOPED_COURIER],
    vehicleType: VehicleType.MOPED,
    serviceTier: ServiceTier.GROCERY,
  };
  const carDriver = {
    roles: [Role.RIDE_DRIVER],
    vehicleType: VehicleType.CAR,
    serviceTier: ServiceTier.START,
  };
  const orderAtLimit = {
    type: OrderType.GROCERY_PICKUP,
    serviceTier: ServiceTier.GROCERY,
    items: [{ quantity: 3 }, { quantity: 5 }],
  };
  const orderOverLimit = {
    ...orderAtLimit,
    items: [{ quantity: 4 }, { quantity: 5 }],
  };

  assert.equal(totalOrderQuantity(orderAtLimit.items), 8);
  assert.equal(requiresCarForOrder(orderAtLimit), false);
  assert.equal(canDriverServeOrder(mopedDriver, orderAtLimit), true);
  assert.equal(totalOrderQuantity(orderOverLimit.items), 9);
  assert.equal(requiresCarForOrder(orderOverLimit), true);
  assert.equal(canDriverServeOrder(mopedDriver, orderOverLimit), false);
  assert.equal(canDriverServeOrder(carDriver, orderOverLimit), true);
});

test("escalates orders by item count, declared weight, oversized flag, and cargo bulk", () => {
  const baseOrder = {
    type: OrderType.EXPRESS_MOPED,
    serviceTier: ServiceTier.MOPED_EXPRESS,
  };
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { packageWeightKg: 20 },
    }),
    "moped",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { packageWeightKg: 20.1 },
    }),
    "car",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { packageWeightKg: 100.1 },
    }),
    "cargo",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { packageType: "CARGO_BULK" },
    }),
    "cargo",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { isOversized: true },
    }),
    "car",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: { packageType: "small_box" },
    }),
    "moped",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: {
        dispatchCapacity: "cargo",
        packageType: "small_box",
      },
    }),
    "cargo",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: {
        packageType: "small_box",
        packageDimensionsCm: { length: 61, width: 20, height: 10 },
      },
    }),
    "car",
  );
  assert.equal(
    dispatchCapacityForOrder({
      ...baseOrder,
      deliveryDetails: {
        packageType: "small_box",
        packageDimensionsCm: { length: 151, width: 30, height: 20 },
      },
    }),
    "cargo",
  );
  assert.equal(
    dispatchCapacityForOrder({
      type: OrderType.GROCERY_PICKUP,
      serviceTier: ServiceTier.GROCERY,
      items: [{
        quantity: 1,
        catalogItem: {
          weightGrams: 1_000,
          lengthCm: 40,
          widthCm: 40,
          heightCm: 40,
        },
      }],
    }),
    "car",
  );
  assert.equal(
    dispatchCapacityForOrder({
      type: OrderType.GROCERY_PICKUP,
      serviceTier: ServiceTier.GROCERY,
      items: [{
        quantity: 2,
        catalogItem: {
          weightGrams: 60_000,
          lengthCm: 50,
          widthCm: 50,
          heightCm: 50,
        },
      }],
    }),
    "cargo",
  );
});

test("uses cold-start and mature driver scoring weights", () => {
  const coldStart = calculateDriverDispatchScore({
    completedOrdersCount: 0,
    etaSeconds: 0,
    distanceMeters: 0,
    acceptanceRate: 0,
    rating: 1,
  });
  assert.ok(Math.abs(coldStart - 1) < Number.EPSILON);
  const mature = calculateDriverDispatchScore({
    completedOrdersCount: 20,
    etaSeconds: 0,
    distanceMeters: 0,
    acceptanceRate: 1,
    rating: 5,
  });
  assert.ok(Math.abs(mature - 1) < Number.EPSILON);
  assert.ok(
    calculateDriverDispatchScore({
      completedOrdersCount: 20,
      etaSeconds: 900,
      distanceMeters: 5_000,
      acceptanceRate: 0,
      rating: 0,
    }) < mature,
  );
});

test("uses merchant coordinates for store dispatch and passenger pickup for direct requests", () => {
  const store = { lat: 40.18, lng: 44.52 };
  const passengerPickup = { lat: 40.17, lng: 44.51 };
  assert.deepEqual(
    dispatchOriginForOrder({
      type: OrderType.FOOD_DELIVERY,
      pickup: passengerPickup,
      merchantLocation: store,
    }),
    store,
  );
  assert.deepEqual(
    dispatchOriginForOrder({
      type: OrderType.EXPRESS_MOPED,
      pickup: passengerPickup,
      merchantLocation: store,
    }),
    passengerPickup,
  );
});

test("requests a road ETA matrix from OSRM for all candidate pickup locations", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({ code: "Ok", durations: [[120, 420]] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  try {
    const etas = await getRoadEtaSeconds(
      { lat: 40.18, lng: 44.51 },
      [
        { lat: 40.181, lng: 44.512 },
        { lat: 40.19, lng: 44.52 },
      ],
    );
    assert.deepEqual(etas, [120, 420]);
    const url = new URL(requestedUrl);
    assert.match(url.pathname, /\/table\/v1\/driving\//);
    assert.equal(url.searchParams.get("sources"), "0");
    assert.equal(url.searchParams.get("destinations"), "1;2");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("uses the OSRM road distance for the moped delivery tariff", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [{ distance: 3_200, duration: 540, legs: [{ duration: 540 }] }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  try {
    const distanceMeters = await getRoadDistanceMeters(
      { lat: 40.18, lng: 44.51 },
      { lat: 40.19, lng: 44.52 },
    );
    assert.equal(distanceMeters, 3_200);
    assert.match(new URL(requestedUrl).pathname, /\/route\/v1\/driving\//);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ranks GEOSEARCH candidates globally by road ETA and dispatch score", async (context) => {
  context.mock.method(redis, "call", async (command: string, ...args: string[]) => {
    assert.equal(command, "GEOSEARCH");
    assert.equal(args[0], "drivers:locations");
    return [
      ["driver-fast", "100"],
      ["driver-near", "900"],
    ];
  });
  context.mock.method(globalThis, "fetch", async () =>
    new Response(
      JSON.stringify({ code: "Ok", durations: [[60, 240]] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );

  const ranked = await rankNearbyDispatchCandidates(
    { lat: 40.1792, lng: 44.5151 },
    [
      {
        id: "driver-fast",
        latitude: 40.18,
        longitude: 44.516,
        completedOrdersCount: 0,
        acceptanceRate: 0,
        rating: 1,
      },
      {
        id: "driver-near",
        latitude: 40.181,
        longitude: 44.517,
        completedOrdersCount: 25,
        acceptanceRate: 1,
        rating: 5,
      },
      {
        id: "not-indexed",
        latitude: 40.18,
        longitude: 44.516,
        completedOrdersCount: 40,
        acceptanceRate: 1,
        rating: 5,
      },
    ],
  );

  assert.deepEqual(ranked.map(({ id }) => id), [
    "driver-fast",
    "driver-near",
  ]);
  assert.deepEqual(ranked.map(({ etaSeconds }) => etaSeconds), [60, 240]);
});

test("keeps moped offers eligible for couriers up to 30 minutes from pickup", async (context) => {
  context.mock.method(globalThis, "fetch", async () =>
    new Response(
      JSON.stringify({ code: "Ok", durations: [[1_102.6]] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
  const origin = { lat: 40.1792, lng: 44.5151 };
  const candidates = [{
    id: "courier-18-minutes-away",
    latitude: 40.18,
    longitude: 44.516,
    completedOrdersCount: 0,
    acceptanceRate: 1,
    rating: 5,
  }];
  const nearby = [{ driverId: candidates[0].id, distanceMeters: 8_000 }];

  const standardRanked = await rankNearbyDispatchCandidates(
    origin,
    candidates,
    nearby,
  );
  const mopedRanked = await rankNearbyDispatchCandidates(
    origin,
    candidates,
    nearby,
    MOPED_DISPATCH_MAX_ETA_SECONDS,
  );

  assert.equal(MOPED_DISPATCH_MAX_ETA_SECONDS, 1_800);
  assert.equal(standardRanked.length, 0);
  assert.deepEqual(mopedRanked.map(({ id, etaSeconds }) => ({
    id,
    etaSeconds,
  })), [{
    id: "courier-18-minutes-away",
    etaSeconds: 1_103,
  }]);
});

test("opens chain offers only at halfway progress or under three-minute drop-off ETA", async (context) => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  context.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 4_000,
            duration: 1_000,
            legs: [{ duration: 500 }, { duration: 500 }],
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  const pickup = { lat: 40.17, lng: 44.5 };
  const current = { lat: 40.18, lng: 44.51 };
  const dropoff = { lat: 40.19, lng: 44.52 };
  try {
    assert.deepEqual(
      await getChainEligibility("trip-halfway", pickup, current, dropoff),
      { eligible: true, dropoffEtaSeconds: 500 },
    );
    await getChainEligibility("trip-halfway", pickup, current, dropoff);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("builds separate road-snapped route geometries for both legs of a chain", async (context) => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 1_800,
            duration: 240,
            legs: [{ duration: 240 }],
            geometry: {
              coordinates: [
                [44.51, 40.18],
                [44.52, 40.19],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });

  test("measures corridor deviation from the road route", () => {
    const route = [
      { lat: 40, lng: 44 },
      { lat: 40, lng: 44.01 },
    ];
    assert.ok(
      distanceFromPointToRouteMeters({ lat: 40.005, lng: 44.005 }, route) < 600,
    );
    assert.ok(
      distanceFromPointToRouteMeters({ lat: 40.02, lng: 44.005 }, route) > 2_000,
    );
  });
  try {
    const routes = await calculateChainRoutes(
      { lat: 40.18, lng: 44.51 },
      { lat: 40.19, lng: 44.52 },
      { lat: 40.2, lng: 44.53 },
    );
    assert.equal(urls.length, 2);
    assert.ok(urls.some((url) => url.includes("overview=full")));
    assert.deepEqual(routes, {
      currentTrip: [
        { lat: 40.18, lng: 44.51 },
        { lat: 40.19, lng: 44.52 },
      ],
      approach: [
        { lat: 40.18, lng: 44.51 },
        { lat: 40.19, lng: 44.52 },
      ],
      dropoffToPickupMeters: 1_800,
      approachEtaSeconds: 240,
      currentTripEtaSeconds: 240,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
