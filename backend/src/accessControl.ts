import { Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "./db.js";
import { ApiError, accountDeactivatedError, unauthorized } from "./errors.js";
import { userIdSchema } from "./entityIds.js";
import type { AccessClaims } from "./types.js";
import { isSessionRevokedInRedis } from "./sessions.js";

const accessClaimsSchema = z.object({
  sub: userIdSchema,
  sid: z.string().min(1).max(64),
  roles: z.array(z.enum(Role)).min(1),
}).passthrough();

export function rolesMatchCurrentAccount(
  tokenRoles: readonly Role[],
  currentRoles: readonly Role[],
): boolean {
  const distinctTokenRoles = [...new Set(tokenRoles)].sort();
  const distinctCurrentRoles = [...new Set(currentRoles)].sort();
  return tokenRoles.length === distinctTokenRoles.length &&
    distinctTokenRoles.length === distinctCurrentRoles.length &&
    distinctTokenRoles.every((role, index) => role === distinctCurrentRoles[index]);
}

export async function validateAccessClaims(
  claims: unknown,
): Promise<AccessClaims> {
  const parsed = accessClaimsSchema.safeParse(claims);
  if (!parsed.success) throw unauthorized();

  const user = await prisma.user.findUnique({
    where: { id: parsed.data.sub },
    select: {
      id: true,
      roles: true,
      fleetPartnerId: true,
      suspendedAt: true,
      deactivatedAt: true,
      isGuest: true,
      refreshSessions: {
        where: { id: parsed.data.sid },
        select: { revokedAt: true, expiresAt: true },
      },
    },
  });
  if (!user) throw unauthorized();
  if (user.deactivatedAt) throw accountDeactivatedError();
  if (user.suspendedAt) {
    throw new ApiError(403, "ACCOUNT_SUSPENDED", "This account has been suspended.");
  }

  const [session] = user.refreshSessions;
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= new Date()
  ) {
    throw unauthorized();
  }
  // Explicit device revocation marker — reject immediately so a token from a
  // revoked session can never be reused, regardless of JWT expiry.
  if (await isSessionRevokedInRedis(parsed.data.sid)) {
    throw new ApiError(401, "SESSION_REVOKED", "This device was signed out. Sign in again.");
  }

  if (!rolesMatchCurrentAccount(parsed.data.roles, user.roles)) {
    throw new ApiError(403, "ROLE_CLAIMS_STALE", "Sign in again to refresh account permissions.");
  }

  return {
    sub: user.id,
    sid: parsed.data.sid,
    roles: user.roles,
    ...(user.fleetPartnerId ? { fleetPartnerId: user.fleetPartnerId } : {}),
    isGuest: user.isGuest,
  };
}

export async function authenticateAccessToken(
  app: FastifyInstance,
  token: string,
): Promise<AccessClaims> {
  let claims: unknown;
  try {
    claims = app.jwt.verify(token);
  } catch {
    throw unauthorized();
  }
  return validateAccessClaims(claims);
}

export function requireAnyRole(
  roles: Role[],
  allowed: readonly Role[],
  message = "This account cannot perform this action.",
): void {
  if (!roles.some((role) => allowed.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", message);
  }
}

export const DRIVER_ROLES = [
  Role.RIDE_DRIVER,
  Role.MOPED_COURIER,
  Role.CARGO_DRIVER,
] as const;

export const MERCHANT_ROLES = [
  Role.RESTAURANT_OWNER,
  Role.GROCERY_OWNER,
  Role.PHARMA_BEAUTY_OWNER,
] as const;
