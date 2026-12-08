import type { FastifyRequest } from "fastify";
import { Role } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError, unauthorized } from "./errors.js";
import { effectiveStaffAllowlist, isIpAllowed } from "./ipAllowlist.js";

export interface StaffAccessOptions {
  requireStaffProfile?: boolean;
  enforceNetworkForSuperAdmin?: boolean;
}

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
  Role.LIVE_OPS_LEAD,
  Role.KYC_VERIFIER,
  Role.FINANCE_OPS,
  Role.GROWTH_PRICING,
  Role.SYSTEM_SRE,
  Role.MARKETING_PROMO_MANAGER,
  Role.KYC_ONBOARDING_OFFICER,
  Role.OPERATIONS_DISPATCHER,
];

export function isStaffRole(role: Role | string): boolean {
  return (ALL_STAFF_ROLES as string[]).includes(role);
}

/**
 * Post-authentication staff guard for protected admin routes:
 *  - suspended staff profiles are cut off immediately
 *  - office/worker CIDR allowlists are enforced (SUPER_ADMIN bypasses for
 *    break-glass recovery; an empty allowlist means unrestricted)
 *  - TOTP enrollment is required independently of the IP allowlist
 * Runs after app.authenticate — request.user is populated. Callers may require
 * a profile and disable the SUPER_ADMIN network bypass for stricter surfaces.
 */
export async function assertStaffAccess(
  request: FastifyRequest,
  options: StaffAccessOptions = {},
): Promise<void> {
  const user = request.user;
  if (!user?.sub) {
    if (options.requireStaffProfile) throw unauthorized();
    return;
  }
  const staff = await prisma.staffProfile.findUnique({
    where: { userId: user.sub },
    select: {
      employmentStatus: true,
      allowedCidrs: true,
      totpEnabled: true,
      office: { select: { allowedCidrs: true } },
    },
  });
  const hasStaffRole = (user.roles ?? []).some((r) => isStaffRole(r));
  if (!staff) {
    // Anti-bypass: a user holding a staff role must have a StaffProfile so
    // suspension, allowlists, and 2FA can never be skipped. Only applies to
    // staff-role holders; regular consumers have no profile by design.
    if (
      options.requireStaffProfile ||
      (hasStaffRole && !user.roles?.includes(Role.SUPER_ADMIN))
    ) {
      throw new ApiError(
        403,
        "STAFF_PROFILE_REQUIRED",
        "This staff account has no staff profile. Contact a SUPER_ADMIN.",
      );
    }
    return;
  }
  if (staff.employmentStatus === "SUSPENDED") {
    throw new ApiError(
      403,
      "STAFF_SUSPENDED",
      "This staff account is suspended.",
    );
  }
  if (staff.employmentStatus !== "ACTIVE") {
    throw new ApiError(
      403,
      "STAFF_INACTIVE",
      "This staff account is not active.",
    );
  }
  const allowlist = effectiveStaffAllowlist({
    staffCidrs: staff.allowedCidrs,
    officeCidrs: staff.office?.allowedCidrs ?? [],
  });
  const isSuperAdmin = user.roles?.includes(Role.SUPER_ADMIN) ?? false;
  if (
    allowlist &&
    (!isSuperAdmin || options.enforceNetworkForSuperAdmin) &&
    !isIpAllowed(request.ip, allowlist)
  ) {
    throw new ApiError(
      403,
      "IP_NOT_ALLOWED",
      "Access to the operations portal is restricted to authorized office networks.",
    );
  }
  // Mandatory 2FA for staff. Exempt only the self-service enrollment endpoints
  // so a staff member who has not yet enrolled can reach setup/confirm; every
  // other admin surface stays locked until TOTP is enabled.
  if (!staff.totpEnabled && !isTotpEnrollmentPath(request.url)) {
    throw new ApiError(
      403,
      "TWO_FACTOR_ENROLLMENT_REQUIRED",
      "Two-factor authentication enrollment is required for staff accounts.",
    );
  }
}

function isTotpEnrollmentPath(url: string): boolean {
  return /\/2fa\/(setup|confirm)\b/.test(url);
}
