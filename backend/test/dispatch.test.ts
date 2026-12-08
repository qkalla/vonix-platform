import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import { dispatchRoutes } from "../src/routes/dispatch.js";

type StaffProfileResult = {
  employmentStatus: string;
  allowedCidrs: string[];
  totpEnabled: boolean;
  office: { allowedCidrs: string[] } | null;
};

const DISPATCH_PREFIXES = [
  "/api/dispatch",
  "/api/v1/dispatch",
  "/v1/dispatch",
];

function activeStaff(
  overrides: Partial<StaffProfileResult> = {},
): StaffProfileResult {
  return {
    employmentStatus: "ACTIVE",
    allowedCidrs: [],
    totpEnabled: true,
    office: null,
    ...overrides,
  };
}

function replacePrismaMethod(
  model: object,
  methodName: string,
  implementation: () => unknown,
): () => void {
  const original = Object.getOwnPropertyDescriptor(model, methodName);
  Object.defineProperty(model, methodName, {
    configurable: true,
    value: implementation,
  });
  return () => {
    if (original) Object.defineProperty(model, methodName, original);
    else Reflect.deleteProperty(model, methodName);
  };
}

function createDispatchApp(prefix: string, role: Role | null) {
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    if (role) {
      request.user = {
        sub: "usr_dispatch_test",
        sid: "session_dispatch_test",
        roles: [role],
      };
    }
  });
  app.register(dispatchRoutes, { prefix });
  return app;
}

test("all dispatch aliases enforce staff profile, status, MFA, network, and role", async () => {
  let profile: StaffProfileResult | null = activeStaff();
  const restore = replacePrismaMethod(
    prisma.staffProfile,
    "findUnique",
    async () => profile,
  );
  const scenarios: {
    name: string;
    role: Role | null;
    profile: StaffProfileResult | null;
    statusCode: number;
  }[] = [
    { name: "missing identity", role: null, profile: null, statusCode: 401 },
    { name: "missing staff profile", role: Role.ADMIN, profile: null, statusCode: 403 },
    {
      name: "SUPER_ADMIN missing staff profile",
      role: Role.SUPER_ADMIN,
      profile: null,
      statusCode: 403,
    },
    {
      name: "suspended staff",
      role: Role.ADMIN,
      profile: activeStaff({ employmentStatus: "SUSPENDED" }),
      statusCode: 403,
    },
    {
      name: "non-active staff status",
      role: Role.ADMIN,
      profile: activeStaff({ employmentStatus: "INACTIVE" }),
      statusCode: 403,
    },
    {
      name: "TOTP disabled",
      role: Role.ADMIN,
      profile: activeStaff({ totpEnabled: false }),
      statusCode: 403,
    },
    {
      name: "disallowed source network",
      role: Role.ADMIN,
      profile: activeStaff({ allowedCidrs: ["10.0.0.0/8"] }),
      statusCode: 403,
    },
    {
      name: "unauthorized role",
      role: Role.CLIENT,
      profile: activeStaff(),
      statusCode: 403,
    },
    {
      name: "valid authorized staff",
      role: Role.ADMIN,
      profile: activeStaff({ allowedCidrs: ["127.0.0.0/8"] }),
      statusCode: 200,
    },
  ];

  try {
    for (const prefix of DISPATCH_PREFIXES) {
      for (const scenario of scenarios) {
        profile = scenario.profile;
        const app = createDispatchApp(prefix, scenario.role);
        try {
          const response = await app.inject({
            method: "GET",
            url: "/admin/options",
          });
          assert.equal(
            response.statusCode,
            scenario.statusCode,
            `${prefix} should enforce ${scenario.name}`,
          );
        } finally {
          await app.close();
        }
      }
    }
  } finally {
    restore();
  }
});

test("dispatch aliases enforce configured network restrictions for SUPER_ADMIN", async () => {
  const restore = replacePrismaMethod(
    prisma.staffProfile,
    "findUnique",
    async () => activeStaff({ allowedCidrs: ["10.0.0.0/8"] }),
  );
  try {
    for (const prefix of DISPATCH_PREFIXES) {
      const app = createDispatchApp(prefix, Role.SUPER_ADMIN);
      try {
        const response = await app.inject({
          method: "GET",
          url: "/admin/options",
        });
        assert.equal(response.statusCode, 403, `${prefix} must enforce the configured allowlist`);
      } finally {
        await app.close();
      }
    }
  } finally {
    restore();
  }
});

test("dispatch mutations on every alias reject staff without TOTP", async () => {
  const restore = replacePrismaMethod(
    prisma.staffProfile,
    "findUnique",
    async () => activeStaff({ totpEnabled: false }),
  );
  try {
    for (const prefix of DISPATCH_PREFIXES) {
      const app = createDispatchApp(prefix, Role.ADMIN);
      try {
        const response = await app.inject({
          method: "POST",
          url: "/admin/customers/compensation",
          payload: {
            customerId: "usr_customer_test",
            amountCoins: 100,
            reason: "Test-only authorization denial",
          },
        });
        assert.equal(response.statusCode, 403, `${prefix} must guard mutations`);
      } finally {
        await app.close();
      }
    }
  } finally {
    restore();
  }
});

test("customer dispatch tickets remain outside the staff-only guard", async () => {
  let staffLookupCount = 0;
  const restoreStaff = replacePrismaMethod(
    prisma.staffProfile,
    "findUnique",
    async () => {
      staffLookupCount += 1;
      return null;
    },
  );
  const restoreTickets = replacePrismaMethod(
    prisma.supportTicket,
    "findMany",
    async () => [],
  );
  const app = createDispatchApp("/api/v1/dispatch", Role.CLIENT);
  try {
    const response = await app.inject({
      method: "GET",
      url: "/tickets",
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { tickets: [] });
    assert.equal(staffLookupCount, 0);
  } finally {
    await app.close();
    restoreTickets();
    restoreStaff();
  }
});
