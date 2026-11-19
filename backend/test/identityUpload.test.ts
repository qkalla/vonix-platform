import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import multipart from "@fastify/multipart";
import { identityRoutes } from "../src/routes/identity.js";

test("registers authenticated courier document upload with multipart support", async () => {
  const app = Fastify();
  app.decorate("authenticate", async () => {});
  app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1, parts: 2 },
  });
  app.register(identityRoutes, { prefix: "/v1/identity" });
  try {
    await app.ready();
    assert.match(app.printRoutes(), /documents \(POST\)/);
  } finally {
    await app.close();
  }
});
