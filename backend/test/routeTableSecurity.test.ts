import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import {
  buildServer,
  isProtectedApiPath,
  isPublicApiPath,
} from "../src/server.js";

const USER_ID = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
const SESSION_ID = "session_route_table_test";
const ORDER_ID = "ord_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
const ADDRESS_ID = "clxxxxxxxxxxxxxxxxxxxxxxxx";

type App = ReturnType<typeof buildServer>;

// app.close() disconnects the shared Redis/Prisma singletons, so the whole
// file shares one server instance.
let app: App;
let ipCounter = 0;

before(async () => {
  app = buildServer();
  await app.ready();
});

after(async () => {
  await app.close();
});

function nextIp(): string {
  ipCounter += 1;
  return `10.${Math.floor(ipCounter / 65536) % 250}.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

function samplePath(url: string): string {
  return url.replace(/:[^/]+/g, ORDER_ID);
}

function protectedRoutes() {
  return app.routeTable.filter(
    ({ method, url }) =>
      isProtectedApiPath(method, url) && !isPublicApiPath(method, url),
  );
}

function mockUserLookup(user: Record<string, unknown> | null) {
  const original = Object.getOwnPropertyDescriptor(prisma.user, "findUnique");
  Object.defineProperty(prisma.user, "findUnique", {
    configurable: true,
    value: async () => user,
  });
  return () => {
    if (original) Object.defineProperty(prisma.user, "findUnique", original);
    else Reflect.deleteProperty(prisma.user, "findUnique");
  };
}

function activeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: USER_ID,
    roles: [Role.CLIENT],
    fleetPartnerId: null,
    suspendedAt: null,
    isGuest: false,
    refreshSessions: [
      { revokedAt: null, expiresAt: new Date(Date.now() + 60_000) },
    ],
    ...overrides,
  };
}

function signToken(claims: object = {}): string {
  return app.jwt.sign({
    sub: USER_ID,
    sid: SESSION_ID,
    roles: [Role.CLIENT],
    ...claims,
  });
}

test("route table: every protected route rejects requests without a token", async () => {
  const routes = protectedRoutes();
  assert.ok(routes.length > 50, `expected a large route table, got ${routes.length}`);
  const failures: string[] = [];
  for (const { method, url } of routes) {
    const response = await app.inject({
      method: method as never,
      url: samplePath(url),
      remoteAddress: nextIp(),
    });
    if (response.statusCode !== 401) {
      failures.push(`${method} ${url} -> ${response.statusCode}`);
    }
  }
  assert.deepEqual(failures, [], `unprotected routes:\n${failures.join("\n")}`);
});

test("route table: foreign/anonymous tokens are rejected on every protected route", async () => {
  const routes = protectedRoutes();
  // A syntactically plausible JWT that Vonix never issued (wrong signature).
  const foreignToken = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(
      JSON.stringify({
        sub: USER_ID,
        sid: SESSION_ID,
        roles: ["CLIENT"],
        provider: "anonymous",
        iss: "https://securetoken.google.com/anonymous",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url"),
    "not-a-real-signature",
  ].join(".");
  const failures: string[] = [];
  for (const { method, url } of routes) {
    const response = await app.inject({
      method: method as never,
      url: samplePath(url),
      remoteAddress: nextIp(),
      headers: { authorization: `Bearer ${foreignToken}` },
    });
    if (response.statusCode !== 401) {
      failures.push(`${method} ${url} -> ${response.statusCode}`);
    }
  }
  assert.deepEqual(failures, [], `routes accepting foreign tokens:\n${failures.join("\n")}`);
});

test("route table: suspended users get 403 on every protected route", async () => {
  const restore = mockUserLookup(activeUser({ suspendedAt: new Date() }));
  try {
    const token = signToken();
    const routes = protectedRoutes();
    const failures: string[] = [];
    for (const { method, url } of routes) {
      const response = await app.inject({
        method: method as never,
        url: samplePath(url),
        remoteAddress: nextIp(),
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.statusCode !== 403) {
        failures.push(`${method} ${url} -> ${response.statusCode}`);
      }
    }
    assert.deepEqual(failures, [], `routes not rejecting suspended users:\n${failures.join("\n")}`);
  } finally {
    restore();
  }
});

test("route table: guests are blocked from order/address mutations", async () => {
  const restore = mockUserLookup(activeUser({ isGuest: true }));
  try {
    const token = signToken();
    const guestBlocked = [
      { method: "POST", url: "/v1/orders" },
      { method: "POST", url: "/v1/requests" },
      { method: "POST", url: "/v1/food/orders" },
      { method: "POST", url: "/v1/addresses" },
      { method: "PATCH", url: `/v1/addresses/${ADDRESS_ID}` },
      { method: "DELETE", url: `/v1/addresses/${ADDRESS_ID}` },
    ];
    for (const { method, url } of guestBlocked) {
      const response = await app.inject({
        method: method as never,
        url,
        remoteAddress: nextIp(),
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        payload: "{}",
      });
      assert.equal(
        response.statusCode,
        403,
        `${method} ${url} should reject guests, got ${response.statusCode}`,
      );
      assert.equal(response.json().error?.code, "GUEST_NOT_ALLOWED");
    }
  } finally {
    restore();
  }
});

test("route table: another user's order/address ids return 404", async () => {
  const foreignOrder = {
    id: ORDER_ID,
    customerId: "usr_aaaaaaaa-49ef-4ad0-9fa0-51d492b44b50",
    driver: null,
    merchant: null,
    status: "COMPLETED",
  };
  const orderUnique = Object.getOwnPropertyDescriptor(prisma.order, "findUnique");
  const orderFirst = Object.getOwnPropertyDescriptor(prisma.order, "findFirst");
  const addressFirst = Object.getOwnPropertyDescriptor(prisma.savedAddress, "findFirst");
  const profileUpsert = Object.getOwnPropertyDescriptor(prisma.clientProfile, "upsert");
  Object.defineProperty(prisma.clientProfile, "upsert", {
    configurable: true,
    value: async () => ({ id: "cp_route_table_test" }),
  });
  Object.defineProperty(prisma.order, "findUnique", {
    configurable: true,
    value: async () => foreignOrder,
  });
  Object.defineProperty(prisma.order, "findFirst", {
    configurable: true,
    value: async () => null,
  });
  Object.defineProperty(prisma.savedAddress, "findFirst", {
    configurable: true,
    value: async () => null,
  });
  const restoreUser = mockUserLookup(activeUser());
  try {
    const token = signToken();
    const idorChecks = [
      { method: "GET", url: `/v1/orders/${ORDER_ID}` },
      { method: "POST", url: `/v1/orders/${ORDER_ID}/cancel`, payload: "{}" },
      {
        method: "POST",
        url: `/v1/orders/${ORDER_ID}/reviews`,
        payload: JSON.stringify({ subject: "driver", rating: 5 }),
      },
      {
        method: "POST",
        url: `/v1/orders/${ORDER_ID}/feedback`,
        payload: JSON.stringify({ deliveryRating: 5, merchantRating: 5 }),
      },
      { method: "GET", url: `/v1/tracking/${ORDER_ID}` },
      { method: "DELETE", url: `/v1/requests/${ORDER_ID}` },
      {
        method: "PATCH",
        url: `/v1/addresses/${ADDRESS_ID}`,
        payload: JSON.stringify({ label: "Home" }),
      },
      { method: "DELETE", url: `/v1/addresses/${ADDRESS_ID}` },
    ];
    const failures: string[] = [];
    for (const { method, url, payload } of idorChecks) {
      const response = await app.inject({
        method: method as never,
        url,
        remoteAddress: nextIp(),
        headers: {
          authorization: `Bearer ${token}`,
          ...(payload !== undefined ? { "content-type": "application/json" } : {}),
        },
        payload,
      });
      if (response.statusCode !== 404) {
        failures.push(`${method} ${url} -> ${response.statusCode} ${response.body.slice(0, 120)}`);
      }
    }
    assert.deepEqual(failures, [], `IDOR checks did not return 404:\n${failures.join("\n")}`);
  } finally {
    restoreUser();
    if (orderUnique) Object.defineProperty(prisma.order, "findUnique", orderUnique);
    else Reflect.deleteProperty(prisma.order, "findUnique");
    if (orderFirst) Object.defineProperty(prisma.order, "findFirst", orderFirst);
    else Reflect.deleteProperty(prisma.order, "findFirst");
    if (addressFirst) Object.defineProperty(prisma.savedAddress, "findFirst", addressFirst);
    else Reflect.deleteProperty(prisma.savedAddress, "findFirst");
    if (profileUpsert) Object.defineProperty(prisma.clientProfile, "upsert", profileUpsert);
    else Reflect.deleteProperty(prisma.clientProfile, "upsert");
  }
});
