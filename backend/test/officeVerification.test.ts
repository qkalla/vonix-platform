import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role, VerificationStatus } from "@prisma/client";
import { prisma } from "../src/db.js";
import {
  adminVerificationRoutes,
  verificationRoutes,
} from "../src/routes/verification.js";
import "../src/types.js";

type MockTx = Record<string, Record<string, (...args: never[]) => Promise<unknown>>>;

function swap(obj: object, key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(obj, key);
  Object.defineProperty(obj, key, { configurable: true, writable: true, value });
  return () => {
    if (descriptor) Object.defineProperty(obj, key, descriptor);
    else Reflect.deleteProperty(obj, key);
  };
}

function makeApp(user: { sub: string; roles: Role[] }) {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    request.user = { ...user, sid: "test-session" };
  });
  app.register(verificationRoutes, { prefix: "/v1/verification" });
  app.register(adminVerificationRoutes, { prefix: "/v1/admin" });
  return app;
}

test("partner in-office review request flips profile to PENDING_REVIEW once", async (context) => {
  const partner = {
    id: "usr_partner",
    accountId: "VNX-BIZ-ABCDE",
    verificationStatus: VerificationStatus.UNVERIFIED,
    driverProfile: {
      id: "drv_app",
      verificationStatus: VerificationStatus.UNVERIFIED,
      isVerified: false,
    },
    merchantProfile: null,
  };
  const updates: string[] = [];
  const tx: MockTx = {
    user: { update: async () => (updates.push("user"), {}) },
    driverProfile: { update: async () => (updates.push("driver"), {}) },
    merchantProfile: { update: async () => (updates.push("merchant"), {}) },
    verificationAudit: { create: async () => (updates.push("audit"), {}) },
    driverDocument: { updateMany: async () => ({ count: 0 }) },
    merchantDocument: { updateMany: async () => ({ count: 0 }) },
  };
  const restores = [
    swap(prisma.user, "findUnique", async () => partner),
    swap(prisma, "$transaction", async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
  ];
  context.after(() => restores.forEach((restore) => restore()));

  const app = makeApp({ sub: "usr_partner", roles: [Role.RIDE_DRIVER] });
  try {
    await app.ready();
    const first = await app.inject({
      method: "POST",
      url: "/v1/verification/request-office-review",
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().verificationStatus, "PENDING_REVIEW");
    assert.equal(first.json().applicationId, "drv_app");
    assert.deepEqual(updates.sort(), ["audit", "driver", "user"]);

    // Idempotent: a second request while pending must not rewrite state.
    partner.driverProfile.verificationStatus = VerificationStatus.PENDING_REVIEW;
    partner.verificationStatus = VerificationStatus.PENDING_REVIEW;
    const second = await app.inject({
      method: "POST",
      url: "/v1/verification/request-office-review",
    });
    assert.equal(second.statusCode, 200);
    assert.equal(second.json().status, "pending");
  } finally {
    await app.close();
  }
});

test("admin queue rejects non-admin callers and merges driver+merchant entries", async (context) => {
  const reviewer = { id: "usr_admin", accountId: "VNX-ADMIN", roles: [Role.ADMIN] };
  const pendingDriver = {
    id: "drv_pending",
    isVerified: false,
    verificationStatus: VerificationStatus.PENDING_REVIEW,
    vehicleType: "CAR",
    serviceTier: "START",
    createdAt: new Date("2026-11-01T10:00:00Z"),
    user: {
      accountId: "VNX-AAAAA",
      firstName: "Demo",
      lastName: "Driver",
      email: "driver@example.com",
      phone: null,
      roles: [Role.RIDE_DRIVER],
    },
    documents: [
      { type: "DRIVER_LICENSE", status: "PENDING", submittedAt: new Date("2026-11-01T10:00:00Z") },
    ],
  };
  const pendingMerchant = {
    id: "mer_pending",
    isVerified: false,
    verificationStatus: VerificationStatus.PENDING_REVIEW,
    businessName: "Karas",
    category: "FOOD",
    createdAt: new Date("2026-11-02T10:00:00Z"),
    user: {
      accountId: "VNX-BBBBB",
      firstName: "Karas",
      lastName: "Owner",
      email: null,
      phone: "+37410000000",
      roles: [Role.RESTAURANT_OWNER],
    },
    documents: [],
  };
  const restores = [
    swap(prisma.user, "findUnique", async () => reviewer),
    swap(prisma.driverProfile, "findMany", async () => [pendingDriver]),
    swap(prisma.merchantProfile, "findMany", async () => [pendingMerchant]),
  ];
  context.after(() => restores.forEach((restore) => restore()));

  const app = makeApp({ sub: "usr_admin", roles: [Role.ADMIN] });
  try {
    await app.ready();
    const response = await app.inject({ method: "GET", url: "/v1/admin/verification/queue" });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.queue.length, 2);
    const driver = body.queue.find((item: { kind: string }) => item.kind === "driver");
    const merchant = body.queue.find((item: { kind: string }) => item.kind === "merchant");
    assert.equal(driver.accountId, "VNX-AAAAA");
    assert.equal(driver.detail, "CAR · START");
    assert.equal(driver.documents[0].type, "DRIVER_LICENSE");
    assert.equal(merchant.name, "Karas");
    assert.equal(merchant.contact, "+37410000000");
    // Oldest submission first.
    assert.equal(body.queue[0].kind, "driver");
  } finally {
    await app.close();
  }
});

test("admin queue is fail-closed for non-admin roles", async () => {
  const app = makeApp({ sub: "usr_driver", roles: [Role.RIDE_DRIVER] });
  try {
    await app.ready();
    const response = await app.inject({ method: "GET", url: "/v1/admin/verification/queue" });
    assert.equal(response.statusCode, 403);
  } finally {
    await app.close();
  }
});

test("admin reject enforces reviewer identity and writes REJECTED state", async (context) => {
  const reviewer = { id: "usr_admin", accountId: "VNX-ADMIN", roles: [Role.ADMIN] };
  const target = {
    id: "usr_target",
    accountId: "VNX-CCCCC",
    driverProfile: { id: "drv_target" },
    merchantProfile: null,
  };
  const writes: Record<string, unknown>[] = [];
  const tx: MockTx = {
    user: { update: async (args: never) => (writes.push(args as never), {}) },
    driverProfile: { update: async (args: never) => (writes.push(args as never), {}) },
    merchantProfile: { update: async () => ({}) },
    verificationAudit: { create: async (args: never) => (writes.push(args as never), {}) },
  };
  const restores = [
    swap(prisma.user, "findUnique", async ({ where }: { where: { id?: string; accountId?: string } }) =>
      where.accountId ? target : reviewer,
    ),
    swap(prisma, "$transaction", async (cb: (t: unknown) => Promise<unknown>) => cb(tx)),
  ];
  context.after(() => restores.forEach((restore) => restore()));

  const app = makeApp({ sub: "usr_admin", roles: [Role.ADMIN] });
  try {
    await app.ready();

    // Reviewer mismatch must fail closed.
    const mismatch = await app.inject({
      method: "POST",
      url: "/v1/admin/verification/reject",
      payload: {
        accountId: "VNX-CCCCC",
        verifiedByWorkerId: "usr_impostor",
        reason: "Documents are unreadable",
      },
    });
    assert.equal(mismatch.statusCode, 403);
    assert.equal(mismatch.json().code, "REVIEWER_ID_MISMATCH");

    const ok = await app.inject({
      method: "POST",
      url: "/v1/admin/verification/reject",
      payload: {
        accountId: "VNX-CCCCC",
        verifiedByWorkerId: "VNX-ADMIN",
        reason: "Documents are unreadable",
      },
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().verificationStatus, "REJECTED");
    assert.ok(writes.length >= 3, "user + profile + audit writes expected");
    const audit = writes.find(
      (write) => typeof write === "object" && write !== null && "data" in write &&
        (write as { data?: { method?: string } }).data?.method === "IN_OFFICE_REJECTED",
    );
    assert.ok(audit, "rejection must be audited");
  } finally {
    await app.close();
  }
});
