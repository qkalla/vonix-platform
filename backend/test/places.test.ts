import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { env } from "../src/config.js";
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
    assert.equal(new URL(requestedUrl).searchParams.get("zoom"), "18");
    assert.match(requestedUserAgent, /^Vonix\//);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("autocomplete prefers exact Google Geocoding coordinates when configured", async (context) => {
  const previousKey = env.GOOGLE_MAPS_API_KEY;
  env.GOOGLE_MAPS_API_KEY = "unit-test-google-geocoding-key";
  context.after(() => {
    env.GOOGLE_MAPS_API_KEY = previousKey;
  });
  let requestedUrl = "";
  context.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          status: "OK",
          results: [{
            place_id: "google-place-gyumri",
            formatted_address: "Mashtots Street, Gyumri, Armenia",
            address_components: [
              { long_name: "Mashtots Street", types: ["route"] },
              { long_name: "Gyumri", types: ["locality", "political"] },
              { long_name: "Armenia", short_name: "AM", types: ["country"] },
            ],
            geometry: { location: { lat: 40.7891, lng: 43.8471 } },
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
      payload: { input: "Mashtots Street, Gyumri", languageCode: "en" },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().suggestions, [{
      placeId: "google-place-gyumri",
      label: "Mashtots Street",
      subtitle: "Gyumri, Armenia",
      location: { lat: 40.7891, lng: 43.8471 },
    }]);
    const url = new URL(requestedUrl);
    assert.equal(url.searchParams.get("components"), "country:AM");
    assert.equal(url.searchParams.get("region"), "am");
  } finally {
    await app.close();
  }
});

test("reverse geocoding falls back to a named nearby village and road in Overpass", async (context) => {
  const previousKey = env.GOOGLE_MAPS_API_KEY;
  env.GOOGLE_MAPS_API_KEY = undefined;
  context.after(() => {
    env.GOOGLE_MAPS_API_KEY = previousKey;
  });
  const requestedUrls: string[] = [];
  context.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      if (url.hostname.includes("nominatim")) {
        return new Response("provider unavailable", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: "way",
              center: { lat: 40.1251, lon: 44.7251 },
              tags: { highway: "primary", name: "M4" },
            },
            {
              type: "node",
              lat: 40.126,
              lon: 44.726,
              tags: { place: "village", name: "Nor Geghi" },
            },
          ],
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
      url: "/v1/places/reverse?lat=40.125&lng=44.725&languageCode=en",
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().description, "Near M4, Nor Geghi, Armenia");
    const nominatimUrl = new URL(requestedUrls[0]!);
    assert.equal(nominatimUrl.searchParams.get("zoom"), "18");
    assert.equal(nominatimUrl.searchParams.get("addressdetails"), "1");
    assert.ok(requestedUrls.some((url) => new URL(url).searchParams.has("data")));
  } finally {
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
  const requestedUrls: string[] = [];
  context.mock.method(
    globalThis,
    "fetch",
    async (input: string | URL | Request) => {
      requestedUrls.push(String(input));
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
    const photonSuggestion = {
      placeId: "W:123",
      label: "Mashtots Avenue",
      subtitle: "12 Mashtots Avenue, Kentron, Yerevan, Armenia",
      location: { lng: 44.5151, lat: 40.1792 },
    };
    const suggestions = response.json().suggestions as unknown[];
    // The built-in Yerevan POI index may add landmark hits ahead of the
    // provider row; the Photon result must always be present and well-formed.
    assert.ok(
      suggestions.some(
        (item) => JSON.stringify(item) === JSON.stringify(photonSuggestion),
      ),
      `missing Photon suggestion in ${JSON.stringify(suggestions)}`,
    );
    const photonUrl = new URL(
      requestedUrls.find((url) => url.includes("photon")) ?? requestedUrls[0] ?? "",
    );
    assert.equal(photonUrl.searchParams.get("q"), "Mashtots 12");
    assert.equal(photonUrl.searchParams.get("lang"), "en");
    assert.equal(photonUrl.searchParams.get("limit"), "6");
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

test("autocomplete matches Armenian and Russian spellings of Yerevan places", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ features: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    for (const input of ["էրեբունի", "Эребуни", "erebuni"]) {
      const response = await app.inject({
        method: "POST",
        url: "/v1/places/autocomplete",
        payload: { input, languageCode: "hy" },
      });
      assert.equal(response.statusCode, 200, input);
      const labels = (response.json().suggestions as { label: string }[]).map((s) => s.label);
      assert.ok(
        labels.some((label) => /erebuni/i.test(label)),
        `expected an Erebuni result for "${input}", got ${JSON.stringify(labels)}`,
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("autocomplete accepts French language code", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ features: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/v1/places/autocomplete",
      payload: { input: "erebuni", languageCode: "fr" },
    });
    assert.equal(response.statusCode, 200);
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("reverse geocoding composes 'Near <street>' when no house number exists", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(globalThis, "fetch", async () =>
    new Response(
      JSON.stringify({
        address: {
          road: "Erebuni Street",
          suburb: "Erebuni",
          city: "Yerevan",
          country: "Armenia",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );
  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/places/reverse?lat=40.1635&lng=44.462&languageCode=en",
    });
    assert.equal(response.statusCode, 200);
    assert.equal(
      response.json().description,
      "Near Erebuni Street, Erebuni, Yerevan, Armenia",
    );
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});
