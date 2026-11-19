import assert from "node:assert/strict";
import { test } from "node:test";
import { Role } from "@prisma/client";
import { prisma } from "../src/db.js";
import {
  rolesMatchCurrentAccount,
  validateAccessClaims,
} from "../src/accessControl.js";

test("requires JWT role claims to exactly match the current account roles", () => {
  assert.equal(
    rolesMatchCurrentAccount([Role.CLIENT], [Role.CLIENT]),
    true,
  );
  assert.equal(
    rolesMatchCurrentAccount(
      [Role.CLIENT, Role.RIDE_DRIVER],
      [Role.RIDE_DRIVER, Role.CLIENT],
    ),
    true,
  );
  assert.equal(
    rolesMatchCurrentAccount([Role.ADMIN], [Role.CLIENT]),
    false,
  );
  assert.equal(
    rolesMatchCurrentAccount([Role.CLIENT, Role.CLIENT], [Role.CLIENT]),
    false,
  );
});

test("validates access tokens against their active refresh session", async (context) => {
  const userId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
  const userFindUnique = Object.getOwnPropertyDescriptor(prisma.user, "findUnique");
  Object.defineProperty(prisma.user, "findUnique", {
    configurable: true,
    value: async () => ({
      id: userId,
      roles: [Role.CLIENT],
      refreshSessions: [{
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }],
    }),
  });
  context.after(() => {
    if (userFindUnique) Object.defineProperty(prisma.user, "findUnique", userFindUnique);
    else Reflect.deleteProperty(prisma.user, "findUnique");
  });

  const claims = await validateAccessClaims({
    sub: userId,
    sid: "session_cuid_123456789",
    roles: [Role.CLIENT],
  });
  assert.equal(claims.sid, "session_cuid_123456789");
});

test("rejects access tokens after their refresh session is revoked", async (context) => {
  const userId = "usr_7c6d9fd8-49ef-4ad0-9fa0-51d492b44b50";
  const userFindUnique = Object.getOwnPropertyDescriptor(prisma.user, "findUnique");
  Object.defineProperty(prisma.user, "findUnique", {
    configurable: true,
    value: async () => ({
      id: userId,
      roles: [Role.CLIENT],
      refreshSessions: [{
        revokedAt: new Date(),
        expiresAt: new Date(Date.now() + 60_000),
      }],
    }),
  });
  context.after(() => {
    if (userFindUnique) Object.defineProperty(prisma.user, "findUnique", userFindUnique);
    else Reflect.deleteProperty(prisma.user, "findUnique");
  });

  await assert.rejects(
    validateAccessClaims({
      sub: userId,
      sid: "session_cuid_123456789",
      roles: [Role.CLIENT],
    }),
  );
});
