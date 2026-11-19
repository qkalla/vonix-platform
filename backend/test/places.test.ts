import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { placesRoutes } from "../src/routes/places.js";

test("reverse geocoding returns a readable localized street address", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let requestedUserAgent = "";
  context.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
    requestedUrl = String(input);
    requestedUserAgent = new Headers(init?.headers).get("User-Agent") ?? "";
    return new Response(
      JSON.stringify({
        address: {
          house_number: "12",
          road: "Mashtots Avenue",
          neighbourhood: "Kentron",
          city: "Yerevan",
          country: "Armenia",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
    },
  );

  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/places/reverse?lat=40.1792&lng=44.5151&languageCode=hy",
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      location: { lat: 40.1792, lng: 44.5151 },
      description: "12 Mashtots Avenue, Kentron, Yerevan, Armenia",
    });
    assert.equal(new URL(requestedUrl).searchParams.get("accept-language"), "hy");
    assert.match(requestedUserAgent, /^Vonix\//);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("reverse geocoding validates geographic bounds", async () => {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) =>
    reply
      .code(error instanceof Error && error.name === "ZodError" ? 400 : 500)
      .send({ error: "Invalid location." }),
  );
  app.register(placesRoutes);
  try {
    const response = await app.inject({
      method: "GET",
      url: "/reverse?lat=95&lng=44.5",
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("address autocomplete maps Photon results into readable locations", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  context.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          features: [{
            geometry: { coordinates: [44.5151, 40.1792] },
            properties: {
              osm_type: "W",
              osm_id: 123,
              name: "Mashtots Avenue",
              street: "Mashtots Avenue",
              housenumber: "12",
              district: "Kentron",
              city: "Yerevan",
              country: "Armenia",
            },
          }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  );

  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/places/autocomplete",
      payload: { input: "Mashtots 12", languageCode: "en" },
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      suggestions: [{
        placeId: "W:123",
        label: "Mashtots Avenue",
        subtitle: "12 Mashtots Avenue, Kentron, Yerevan, Armenia",
        location: { lng: 44.5151, lat: 40.1792 },
      }],
    });
    assert.equal(new URL(requestedUrl).searchParams.get("q"), "Mashtots 12");
    assert.equal(new URL(requestedUrl).searchParams.get("lang"), "en");
    assert.equal(new URL(requestedUrl).searchParams.get("limit"), "6");
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("address autocomplete rejects short or malformed queries", async () => {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) =>
    reply
      .code(error instanceof Error && error.name === "ZodError" ? 400 : 500)
      .send({ error: "Invalid search." }),
  );
  app.register(placesRoutes);
  try {
    const response = await app.inject({
      method: "POST",
      url: "/autocomplete",
      payload: { input: "x" },
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});
