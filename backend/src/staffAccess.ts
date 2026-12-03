import type { FastifyRequest } from "fastify";
import { Role } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";
import { effectiveStaffAllowlist, isIpAllowed } from "./ipAllowlist.js";

/** Every role that grants access to the company operations surface. */
export const ALL_STAFF_ROLES: Role[] = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.SUPERVISOR,
  Role.IN_OFFICE_VERIFIER,
  Role.FINANCE_MANAGER,
  Role.SUPPORT_AGENT,
  Role.OFFICE_MANAGER,
  Role.OPS_DISPATCHER,
  Role.FINANCE_ACCOUNTANT,
  Role.KYC_OFFICER,
  Role.MARKETING_MANAGER,
];

export function isStaffRole(role: Role | string): boolean {
  return (ALL_STAFF_ROLES as string[]).includes(role);
}

/**
 * Post-authentication staff guard applied to every /v1/admin route:
 *  - suspended staff profiles are cut off immediately
 *  - office/worker CIDR allowlists are enforced (SUPER_ADMIN bypasses for
 *    break-glass recovery; an empty allowlist means unrestricted)
 * Runs after app.authenticate — request.user is populated.
 */
export async function assertStaffAccess(request: FastifyRequest): Promise<void> {
  const user = request.user;
  if (!user?.sub) return;
  const staff = await prisma.staffProfile.findUnique({
    where: { userId: user.sub },
    select: {
      employmentStatus: true,
      allowedCidrs: true,
      office: { select: { allowedCidrs: true } },
    },
  });
  if (!staff) return; // non-staff callers are handled by per-route role checks
  if (staff.employmentStatus === "SUSPENDED") {
    throw new ApiError(403, "STAFF_SUSPENDED", "This staff account is suspended.");
  }
  const allowlist = effectiveStaffAllowlist({
    staffCidrs: staff.allowedCidrs,
    officeCidrs: staff.office?.allowedCidrs ?? [],
  });
  if (!allowlist) return;
  const isSuperAdmin = user.roles?.includes(Role.SUPER_ADMIN) ?? false;
  if (!isSuperAdmin && !isIpAllowed(request.ip, allowlist)) {
    throw new ApiError(
      403,
      "IP_NOT_ALLOWED",
      "Access to the operations portal is restricted to authorized office networks.",
    );
  }
}
