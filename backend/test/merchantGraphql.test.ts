import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { unauthorized } from "../src/errors.js";
import { merchantGraphqlRoutes } from "../src/routes/merchantGraphql.js";
import "../src/types.js";

test("merchant GraphQL authenticates requests and delegates catalog reads to REST handlers", async () => {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    if (request.headers.authorization !== "Bearer merchant-test-token") {
      throw unauthorized();
    }
  });
  app.get("/v1/merchants/me/catalog", async () => ({
    sections: [{
      id: "section-1",
      name: "Drinks",
      sortOrder: 0,
      items: [{
        id: "item-1",
        sectionId: "section-1",
        name: "Apricot juice",
        description: "",
        priceAmd: 900,
        available: true,
        photoUrl: null,
        optionGroups: [],
        spiceLevel: 0,
        updatedAt: "2026-01-01T00:00:00.000Z",
      }],
    }],
  }));
  let createdCategory: unknown;
  app.post("/v1/merchants/me/categories", async (request) => {
    createdCategory = request.body;
    return { id: "section-2", name: "Desserts", sortOrder: 1, items: [] };
  });
  app.register(merchantGraphqlRoutes, { prefix: "/v1/merchants" });

  try {
    const denied = await app.inject({
      method: "POST",
      url: "/v1/merchants/graphql",
      payload: { query: "{ myCatalog { sections { id } } }" },
    });
    assert.equal(denied.statusCode, 401);

    const result = await app.inject({
      method: "POST",
      url: "/v1/merchants/graphql",
      headers: { authorization: "Bearer merchant-test-token" },
      payload: { query: "{ myCatalog { sections { name items { name priceAmd } } } }" },
    });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), {
      data: {
        myCatalog: {
          sections: [{
            name: "Drinks",
            items: [{ name: "Apricot juice", priceAmd: 900 }],
          }],
        },
      },
    });

    const mutation = await app.inject({
      method: "POST",
      url: "/v1/merchants/graphql",
      headers: { authorization: "Bearer merchant-test-token" },
      payload: {
        query: 'mutation { createCategory(input: { name: "Desserts", sortOrder: 1 }) }',
      },
    });
    assert.equal(mutation.statusCode, 200);
    assert.deepEqual(mutation.json(), {
      data: {
        createCategory: { id: "section-2", name: "Desserts", sortOrder: 1, items: [] },
      },
    });
    assert.deepEqual(createdCategory, { name: "Desserts", sortOrder: 1 });
  } finally {
    await app.close();
  }
});
