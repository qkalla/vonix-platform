import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { createNearbyMerchantRoutes } from "../src/routes/nearbyMerchants.js";

test("nearby merchants returns verified businesses with geographic metrics", async () => {
  let lookupArgs: number[] = [];
  const nearbyMerchantRoutes = createNearbyMerchantRoutes(
    async (lat, lng, radiusMeters) => {
      lookupArgs = [lat, lng, radiusMeters];
      return [{
        id: "merchant-1",
        businessName: "Yerevan Cafe",
        category: "FOOD",
        address: "12 Mashtots Avenue",
        latitude: 40.1792,
        longitude: 44.5151,
        distanceMeters: 75,
        completedOrders: 24,
      }];
    },
  );

  const app = Fastify();
  app.register(nearbyMerchantRoutes, { prefix: "/v1/merchants" });
  try {
    const response = await app.inject({
      method: "GET",
      url: "/v1/merchants/nearby?lat=40.18&lng=44.51",
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      merchants: [
        {
          id: "merchant-1",
          name: "Yerevan Cafe",
          category: "FOOD",
          address: "12 Mashtots Avenue",
          location: { lat: 40.1792, lng: 44.5151 },
          distanceMeters: 75,
          completedOrders: 24,
        },
      ],
    });
    assert.deepEqual(lookupArgs, [40.18, 44.51, 5_000]);
  } finally {
    await app.close();
  }
});
