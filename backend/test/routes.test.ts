import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { routeRoutes } from "../src/routes/routes.js";
import { rideRequestSchema } from "../src/schemas.js";
import { redis } from "../src/redis.js";
import { ACTIVE_SERVICE_REGIONS } from "../src/geo/serviceAreas.js";
import { ApiError } from "../src/errors.js";

test("route quote requests OSRM driving geometry and returns fare and ETA", async (context) => {
  const originalFetch = globalThis.fetch;
  const scheduledPickupAt = new Date();
  scheduledPickupAt.setUTCDate(scheduledPickupAt.getUTCDate() + 1);
  scheduledPickupAt.setUTCHours(8, 0, 0, 0);
  context.mock.method(redis, "set", async () => "OK");
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [
          {
            distance: 10_000,
            duration: 1_200,
            geometry: {
              coordinates: [
                [44.5151, 40.1792],
                [44.52, 40.19],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const app = Fastify();
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/routes/quote",
      payload: {
        service: "taxi",
        rideClass: "start",
        scheduledPickupAt: scheduledPickupAt.toISOString(),
        origin: { lat: 40.1792, lng: 44.5151 },
        destination: { lat: 40.19, lng: 44.52 },
      },
    });
    const quote = response.json();
    assert.equal(response.statusCode, 200);
    assert.match(
      requestedUrl,
      /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\/44\.5151,40\.1792;44\.52,40\.19\?/,
    );
    assert.equal(quote.distanceMeters, 10_000);
    assert.equal(quote.durationSeconds, 1_200);
    assert.equal(quote.etaMinutes, 20);
    assert.equal(quote.fareAmd, 1_200);
    assert.equal(quote.platformCommissionAmd, 156);
    assert.equal(quote.driverEarningsAmd, 1_044);
    assert.deepEqual(quote.routeCoordinates, [
      [44.5151, 40.1792],
      [44.52, 40.19],
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("ride, moped, and cargo quotes calculate inside all four active regions", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(redis, "get", async () => null);
  context.mock.method(redis, "set", async () => "OK");
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 2_500,
          duration: 420,
          geometry: { coordinates: [[44.5, 40.18], [44.51, 40.19]] },
        }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  const app = Fastify();
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    for (const region of ACTIVE_SERVICE_REGIONS) {
      for (const service of ["moped", "cargo"] as const) {
        const response = await app.inject({
          method: "POST",
          url: "/v1/routes/quote",
          payload: {
            service,
            ...(service === "moped"
              ? {
                  deliveryCapacity: {
                    packageType: "small_box",
                    packageDimensionsCm: { length: 20, width: 20, height: 20 },
                  },
                }
              : service === "cargo"
                ? {
                    cargoDetails: {
                      vehicleClass: "small_van",
                      movers: 0,
                      packingMaterials: false,
                    },
                  }
              : {}),
            origin: region.center,
            destination: {
              lat: region.center.lat + 0.001,
              lng: region.center.lng + 0.001,
            },
          },
        });
        assert.equal(
          response.statusCode,
          200,
          `${service} quote should be available in ${region.name}`,
        );
        assert.equal(response.json().estimatedFare, true);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("route quote returns OUT_OF_SERVICE_AREA before routing outside active regions", async () => {
  const originalFetch = globalThis.fetch;
  let routingRequested = false;
  globalThis.fetch = async () => {
    routingRequested = true;
    throw new Error("OSRM must not be queried outside the active regions.");
  };
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message, ...error.details },
      });
    }
    return reply.code(500).send({ error: { code: "INTERNAL_ERROR" } });
  });
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/routes/quote",
      payload: {
        service: "taxi",
        origin: { lat: 35, lng: -120 },
        destination: { lat: 35.01, lng: -120.01 },
      },
    });
    assert.equal(response.statusCode, 422);
    assert.deepEqual(response.json().error, {
      code: "OUT_OF_SERVICE_AREA",
      message: "Soon we will arrive in your area.",
      status: "OUT_OF_SERVICE_AREA",
    });
    assert.equal(routingRequested, false);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("moped quotes dispatch oversized parcels as cargo and reprice the route", async (context) => {
  const originalFetch = globalThis.fetch;
  const scheduledPickupAt = new Date();
  scheduledPickupAt.setUTCDate(scheduledPickupAt.getUTCDate() + 1);
  scheduledPickupAt.setUTCHours(8, 0, 0, 0);
  const quoteStore = context.mock.method(redis, "set", async () => "OK");
  context.mock.method(redis, "get", async () => null);
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 10_000,
          duration: 1_200,
          geometry: { coordinates: [[44.5151, 40.1792], [44.52, 40.19]] },
        }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  const app = Fastify();
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/routes/quote",
      payload: {
        service: "moped",
        deliveryCapacity: {
          packageType: "small_box",
          packageDimensionsCm: { length: 300, width: 300, height: 10 },
        },
        scheduledPickupAt: scheduledPickupAt.toISOString(),
        origin: { lat: 40.1792, lng: 44.5151 },
        destination: { lat: 40.19, lng: 44.52 },
      },
    });
    const quote = response.json();
    assert.equal(response.statusCode, 200);
    assert.equal(quote.dispatchCapacity, "cargo");
    assert.equal(quote.fareAmd, 5_000);
    assert.ok(Date.parse(quote.expiresAt) - Date.now() <= 10 * 60 * 1_000);
    const storedQuoteCall = quoteStore.mock.calls.find(
      (call) => call.arguments[0] === `route:quote:${quote.id}`,
    );
    assert.deepEqual(storedQuoteCall?.arguments.slice(2), [
      "EX",
      10 * 60,
    ]);
    assert.equal(quote.pricingReceipt.lines[0].label, "Delivery fare");
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("route quote rejects identical pickup and drop-off points", async () => {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) =>
    reply
      .code(error instanceof Error && error.name === "ZodError" ? 400 : 500)
      .send({ error: error instanceof Error ? error.message : "Request failed." }),
  );
  app.register(routeRoutes);
  try {
    const response = await app.inject({
      method: "POST",
      url: "/quote",
      payload: {
        service: "taxi",
        origin: { lat: 40.1792, lng: 44.5151 },
        destination: { lat: 40.1792, lng: 44.5151 },
      },
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("route quote sends every waypoint to OSRM in order", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(redis, "set", async () => "OK");
  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 15_000,
          duration: 2_400,
          geometry: {
            coordinates: [
              [44.5151, 40.1792],
              [44.518, 40.185],
              [44.52, 40.19],
            ],
          },
        }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const app = Fastify();
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/routes/quote",
      payload: {
        service: "taxi",
        origin: { lat: 40.1792, lng: 44.5151 },
        stops: [{ lat: 40.185, lng: 44.518 }],
        destination: { lat: 40.19, lng: 44.52 },
      },
    });
    const quote = response.json();
    assert.equal(response.statusCode, 200);
    assert.match(
      requestedUrl,
      /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\/44\.5151,40\.1792;44\.518,40\.185;44\.52,40\.19\?/,
    );
    assert.deepEqual(quote.stops, [{ lat: 40.185, lng: 44.518 }]);
    assert.equal(quote.distanceMeters, 15_000);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("route quotes accept intermediate waypoints for moped and cargo services", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(redis, "set", async () => "OK");
  const requestedUrls: string[] = [];
  globalThis.fetch = async (input) => {
    requestedUrls.push(String(input));
    return new Response(
      JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 8_000,
          duration: 1_200,
          geometry: {
            coordinates: [
              [44.5151, 40.1792],
              [44.518, 40.185],
              [44.52, 40.19],
            ],
          },
        }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const app = Fastify();
  app.register(routeRoutes, { prefix: "/v1/routes" });
  try {
    await app.ready();
    for (const service of ["moped", "cargo"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/routes/quote",
        payload: {
          service,
          origin: { lat: 40.1792, lng: 44.5151 },
          stops: [{ lat: 40.185, lng: 44.518 }],
          destination: { lat: 40.19, lng: 44.52 },
        },
      });

      test("request validation accepts intermediate stops on delivery services", () => {
        const base = {
          origin: { lat: 40.1792, lng: 44.5151 },
          stops: [{
            location: { lat: 40.185, lng: 44.518 },
            label: "Opera Square",
          }],
          destination: { lat: 40.19, lng: 44.52 },
          pickupLabel: "Pickup",
          dropoffLabel: "Drop-off",
          quoteId: "c752ef47-02cc-4b97-92c8-33eec55880e5",
          paymentMethod: "cash",
        };

        const moped = rideRequestSchema.safeParse({
          ...base,
          service: "moped",
          deliveryDetails: {
            service: "moped",
            packageType: "small_box",
            recipientName: "Ani",
            recipientPhone: "+37499123456",
            apartment: "",
            doorToDoor: true,
            prohibitedGoodsConfirmed: true,
          },
        });
        const cargo = rideRequestSchema.safeParse({
          ...base,
          service: "cargo",
          deliveryDetails: {
            service: "cargo",
            vehicleClass: "small_van",
            movers: 0,
            packingMaterials: false,
            addOnFareAmd: 0,
          },
        });
        const unconfirmedParcel = rideRequestSchema.safeParse({
          ...base,
          service: "moped",
          deliveryDetails: {
            service: "moped",
            packageType: "small_box",
            recipientName: "Ani",
            recipientPhone: "+37499123456",
            apartment: "",
            doorToDoor: true,
            prohibitedGoodsConfirmed: false,
          },
        });

        assert.equal(moped.success, true);
        assert.equal(cargo.success, true);
        assert.equal(unconfirmedParcel.success, false);
      });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json().stops, [{ lat: 40.185, lng: 44.518 }]);
    }
    assert.equal(requestedUrls.length, 2);
    for (const url of requestedUrls) {
      assert.match(
        url,
        /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\/44\.5151,40\.1792;44\.518,40\.185;44\.52,40\.19\?/,
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});
