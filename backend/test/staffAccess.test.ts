import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import { isIpAllowed } from "../src/ipAllowlist.js";
import { assertStaffAccess } from "../src/staffAccess.js";

type StaffProfileResult = {
  employmentStatus: string;
  allowedCidrs: string[];
  totpEnabled: boolean;
  office: { allowedCidrs: string[] } | null;
};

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

function replaceStaffProfile(
  result: StaffProfileResult | null,
): () => void {
  const model = prisma.staffProfile;
  const original = Object.getOwnPropertyDescriptor(model, "findUnique");
  Object.defineProperty(model, "findUnique", {
    configurable: true,
    value: async () => result,
  });
  return () => {
    if (original) Object.defineProperty(model, "findUnique", original);
    else Reflect.deleteProperty(model, "findUnique");
  };
}

async function checkStaffAccess(
  profile: StaffProfileResult | null,
  role: Role | null = Role.ADMIN,
): Promise<number> {
  const restore = replaceStaffProfile(profile);
  const app = Fastify();
  app.decorate("authenticate", async (request) => {
    if (role) {
      request.user = {
        sub: "usr_staff_access_test",
        sid: "session_staff_access_test",
        roles: [role],
      };
    }
  });
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request, {
      requireStaffProfile: true,
      enforceNetworkForSuperAdmin: true,
    });
  });
  app.get("/", async () => ({ ok: true }));
  try {
    const response = await app.inject({ method: "GET", url: "/" });
    return response.statusCode;
  } finally {
    await app.close();
    restore();
  }
}

test("empty worker and office allowlists do not bypass mandatory TOTP", async () => {
  assert.equal(
    await checkStaffAccess(activeStaff({ totpEnabled: false })),
    403,
    "an empty worker list with no office list must still require TOTP",
  );
  assert.equal(
    await checkStaffAccess(
      activeStaff({
        allowedCidrs: [],
        office: { allowedCidrs: [] },
        totpEnabled: false,
      }),
    ),
    403,
    "empty worker and office lists must still require TOTP",
  );
});

test("empty allowlists leave network unrestricted but retain TOTP assurance", async () => {
  assert.equal(await checkStaffAccess(activeStaff()), 200);
});

test("configured allowlists deny wrong IPs and allow matching IPs with TOTP", async () => {
  assert.equal(
    await checkStaffAccess(activeStaff({ allowedCidrs: ["10.0.0.0/8"] })),
    403,
  );
  assert.equal(
    await checkStaffAccess(activeStaff({ allowedCidrs: ["127.0.0.0/8"] })),
    200,
  );
  assert.equal(
    await checkStaffAccess(
      activeStaff({ office: { allowedCidrs: ["10.0.0.0/8"] } }),
    ),
    403,
    "an empty worker list must fall back to the office allowlist",
  );
  assert.equal(
    await checkStaffAccess(
      activeStaff({ office: { allowedCidrs: ["127.0.0.0/8"] } }),
    ),
    200,
    "the configured office allowlist must allow a matching source IP",
  );
});

test("suspended staff are denied regardless of an empty allowlist", async () => {
  assert.equal(
    await checkStaffAccess(activeStaff({ employmentStatus: "SUSPENDED" })),
    403,
  );
});

test("a configured allowlist rejects requests without a source IP", () => {
  assert.equal(isIpAllowed("", ["127.0.0.0/8"]), false);
});
