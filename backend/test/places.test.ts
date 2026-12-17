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
    const body = response.json();
    assert.deepEqual(body.location, { lat: 40.1792, lng: 44.5151 });
    // Street-first: "Mashtots Avenue, 12" then the city/country context.
    assert.equal(body.description, "Mashtots Avenue, 12, Yerevan, Armenia");
    assert.equal(body.serviceArea.inServiceArea, true);
    assert.equal(body.serviceArea.regionId, "yerevan");
    assert.equal(new URL(requestedUrl).searchParams.get("accept-language"), "hy");
    assert.equal(new URL(requestedUrl).searchParams.get("zoom"), "18");
    assert.match(requestedUserAgent, /^Vonix/);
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
      const url = String(input);
      requestedUrls.push(url);
      // Photon returns the structured feature; Nominatim fallback is stubbed
      // empty so the test never touches the real network.
      if (!url.includes("photon")) {
        return new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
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
      subtitle: "Mashtots Avenue, 12, Kentron, Yerevan, Armenia",
      location: { lng: 44.5151, lat: 40.1792 },
    };
    const suggestions = response.json().suggestions as unknown[];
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

test("autocomplete forwards Armenian, Russian and Latin spellings to the provider", async (context) => {
  const originalFetch = globalThis.fetch;
  const queriedTerms: string[] = [];
  context.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(String(input));
    const q = url.searchParams.get("q");
    if (q) queriedTerms.push(q);
    // Echo a single feature so the mapper exercises real formatting for each
    // script; the provider query itself is what we assert (no POI index is
    // claimed to exist).
    return new Response(
      JSON.stringify({
        features: [{
          geometry: { coordinates: [44.5151, 40.1592] },
          properties: {
            osm_type: "W",
            osm_id: 9001,
            street: "Erebuni Street",
            housenumber: "7",
            district: "Erebuni",
            city: "Yerevan",
            country: "Armenia",
            countrycode: "AM",
          },
        }],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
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
        labels.some((label) => /Erebuni/i.test(label)),
        `expected an Erebuni result for "${input}", got ${JSON.stringify(labels)}`,
      );
    }
    // The original (untransliterated) term must reach the provider for every
    // script so localized streets resolve server-side.
    for (const input of ["էրեբունի", "Эребуни", "erebuni"]) {
      assert.ok(
        queriedTerms.includes(input),
        `provider never received "${input}" (got ${JSON.stringify(queriedTerms)})`,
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

test("reverse geocoding keeps the street name when no house number exists", async (context) => {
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
    // Street-first; the city is not duplicated, and the street survives with
    // no building number present.
    assert.equal(response.json().description, "Erebuni Street, Yerevan, Armenia");
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("reverse geocoding never crashes and returns a safe fallback when every provider fails", async (context) => {
  const originalFetch = globalThis.fetch;
  context.mock.method(globalThis, "fetch", async () => {
    // Simulate a hard provider outage: reject like a network TypeError.
    throw new TypeError("fetch failed");
  });
  const app = Fastify();
  app.register(placesRoutes, { prefix: "/v1/places" });
  try {
    const response = await app.inject({
      method: "GET",
      // A Yerevan coordinate so the local Armenia fallback can name a district.
      url: "/v1/places/reverse?lat=40.1792&lng=44.5151&languageCode=en",
    });
    assert.equal(response.statusCode, 200);
    const description = response.json().description as string;
    assert.equal(typeof description, "string");
    // Never raw coordinates: a meaningful district/settlement label, never empty.
    assert.ok(description.length > 0, "description must not be empty");
    assert.ok(!/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?/.test(description), "fallback must not be raw coordinates");
    assert.ok(/Yerevan|Kentron|Armenia/i.test(description), "fallback should name a Yerevan district or Armenia");
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});
