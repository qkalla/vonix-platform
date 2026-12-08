import type { FastifyRequest } from "fastify";
import { Role } from "@prisma/client";
import { ApiError } from "./errors.js";
import { isDispatchAdminPath } from "./security/dispatchAdminPath.js";

/**
 * Strict per-view RBAC for the VONIX OPS control plane.
 * Mirrors the STAFF_ROLES → view map in admin-web/app.js so the UI and the
 * API enforce the same boundaries. SUPER_ADMIN and ADMIN retain full access.
 */

const FULL_ACCESS: Role[] = [Role.SUPER_ADMIN, Role.ADMIN];

export const STAFF_VIEW_ROLES: Record<string, Role[]> = {
  verification: [...FULL_ACCESS, Role.IN_OFFICE_VERIFIER, Role.KYC_OFFICER, Role.KYC_VERIFIER, Role.KYC_ONBOARDING_OFFICER, Role.OPERATIONS_MANAGER],
  partners: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.KYC_ONBOARDING_OFFICER],
  operations: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.OPS_DISPATCHER, Role.OPERATIONS_DISPATCHER, Role.LIVE_OPS_LEAD, Role.SUPPORT_AGENT],
  maps: [...FULL_ACCESS, Role.OPERATIONS_MANAGER, Role.OPS_DISPATCHER, Role.OPERATIONS_DISPATCHER, Role.LIVE_OPS_LEAD, Role.SYSTEM_SRE],
  system: [...FULL_ACCESS, Role.OPERATIONS_MANAGER, Role.LIVE_OPS_LEAD, Role.SYSTEM_SRE],
  finance: [...FULL_ACCESS, Role.FINANCE_MANAGER, Role.FINANCE_ACCOUNTANT, Role.FINANCE_OPS],
  support: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.SUPPORT_AGENT],
  pricing: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.GROWTH_PRICING],
  promos: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.FINANCE_MANAGER, Role.MARKETING_MANAGER, Role.MARKETING_PROMO_MANAGER, Role.GROWTH_PRICING],
  fleet: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.OPS_DISPATCHER, Role.OPERATIONS_DISPATCHER, Role.LIVE_OPS_LEAD],
  fleets: [...FULL_ACCESS, Role.FINANCE_MANAGER, Role.FINANCE_ACCOUNTANT, Role.FINANCE_OPS, Role.OPERATIONS_MANAGER],
  staff: [...FULL_ACCESS, Role.OFFICE_MANAGER],
  remoteconfig: [...FULL_ACCESS, Role.SYSTEM_SRE],
  auditlog: [...FULL_ACCESS, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.OFFICE_MANAGER, Role.FINANCE_MANAGER, Role.FINANCE_ACCOUNTANT, Role.KYC_OFFICER, Role.KYC_VERIFIER, Role.KYC_ONBOARDING_OFFICER, Role.MARKETING_MANAGER, Role.MARKETING_PROMO_MANAGER, Role.LIVE_OPS_LEAD, Role.FINANCE_OPS, Role.GROWTH_PRICING, Role.SYSTEM_SRE, Role.SUPPORT_AGENT],
  celebrations: [...FULL_ACCESS, Role.OPERATIONS_MANAGER, Role.MARKETING_MANAGER, Role.GROWTH_PRICING],
  offices: [...FULL_ACCESS, Role.OFFICE_MANAGER, Role.OPERATIONS_MANAGER, Role.LIVE_OPS_LEAD],
  workers: [...FULL_ACCESS, Role.OFFICE_MANAGER, Role.OPERATIONS_MANAGER, Role.LIVE_OPS_LEAD],
  announcements: [...FULL_ACCESS, Role.OPERATIONS_MANAGER, Role.MARKETING_MANAGER, Role.MARKETING_PROMO_MANAGER, Role.GROWTH_PRICING, Role.LIVE_OPS_LEAD],
  legal: [...FULL_ACCESS, Role.FINANCE_MANAGER, Role.KYC_OFFICER, Role.KYC_VERIFIER],
  compliance: [...FULL_ACCESS, Role.IN_OFFICE_VERIFIER, Role.KYC_OFFICER, Role.KYC_VERIFIER, Role.KYC_ONBOARDING_OFFICER],
  orders: [...FULL_ACCESS, Role.OPERATIONS_AGENT, Role.OPERATIONS_MANAGER, Role.SUPERVISOR, Role.OPS_DISPATCHER, Role.OPERATIONS_DISPATCHER, Role.LIVE_OPS_LEAD, Role.FINANCE_ACCOUNTANT, Role.FINANCE_OPS, Role.SUPPORT_AGENT],
};

function pathOnly(url: string): string {
  return url.split("?")[0] ?? url;
}

/** Maps an admin API path or protected dispatch alias to its OPS view id. */
export function adminViewForPath(url: string): string | null {
  const path = pathOnly(url);
  if (isDispatchAdminPath(path)) return "operations";
  const m = /^\/(?:api\/)?(?:v1\/)?admin\/?(.*)$/.exec(path);
  if (!m) return null;
  const rest = `/${m[1] ?? ""}`;

  // Order matters: most specific prefixes first.
  if (rest.startsWith("/verification/documents")) return "compliance";
  if (rest.startsWith("/verification") || rest.startsWith("/kyc")) return "verification";
  if (rest.startsWith("/partners") || rest.startsWith("/accounts")) return "partners";
  if (rest.startsWith("/orders") && (rest.includes("/control") || rest.includes("/reassign"))) return "operations";
  if (rest.startsWith("/orders") || rest.startsWith("/rides")) return "orders";
  if (rest.startsWith("/overview") || rest.startsWith("/operations") || rest.startsWith("/live") || rest.startsWith("/dispatch")) return "operations";
  if (rest.startsWith("/map") || rest.startsWith("/geo")) return "maps";
  if (rest.startsWith("/system") || rest.startsWith("/security") && !rest.startsWith("/security/surge")) return "system";
  if (rest.startsWith("/security/surge")) return "pricing";
  if (rest.startsWith("/health") || rest.startsWith("/sentinel") || rest.startsWith("/threats")) return "system";
  if (rest.startsWith("/finance")) return "finance";
  if (rest.startsWith("/support") || rest.startsWith("/tickets")) return "support";
  if (rest.startsWith("/pricing")) return "pricing";
  if (rest.startsWith("/promos") || rest.startsWith("/promotions")) return "promos";
  if (rest.startsWith("/fleet/")) return "fleet";
  if (rest.startsWith("/fleets")) return "fleets";
  if (rest.startsWith("/staff")) return "staff";
  if (rest.startsWith("/remote-config") || rest.startsWith("/config")) return "remoteconfig";
  if (rest.startsWith("/audit")) return "auditlog";
  if (rest.startsWith("/celebrations") || rest.startsWith("/campaigns")) return "celebrations";
  if (rest.startsWith("/offices")) return "offices";
  if (rest.startsWith("/workers")) return "workers";
  if (rest.startsWith("/announcements")) return "announcements";
  if (rest.startsWith("/legal")) return "legal";
  if (rest.startsWith("/compliance") || rest.startsWith("/documents")) return "compliance";
  return null;
}

/** True for any URL under the admin API surface. */
export function isAdminApiPath(url: string): boolean {
  const path = pathOnly(url);
  return (
    /^\/(?:api\/)?(?:v1\/)?admin\//.test(path) ||
    isDispatchAdminPath(path)
  );
}

/**
 * Enforces the per-view role matrix. Returns silently for non-admin paths;
 * unmapped admin paths fall back to requiring any staff role.
 */
export function requireAdminView(request: FastifyRequest): void {
  if (!isAdminApiPath(request.url)) return;
  // Unauthenticated requests (e.g. static portal assets pre-login) pass
  // through — per-route authenticate hooks still gate the actual APIs.
  if (!request.user?.sub) return;
  const view = adminViewForPath(request.url);
  const roles = request.user?.roles ?? [];
  if (view) {
    const allowed = STAFF_VIEW_ROLES[view] ?? [];
    if (!roles.some((r) => allowed.includes(r as Role))) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        `Your role does not have access to ${view}.`,
      );
    }
    return;
  }
  // Unmapped admin endpoint — require at least one OPS staff role.
  const anyStaff = Object.values(STAFF_VIEW_ROLES).some((set) =>
    roles.some((r) => set.includes(r as Role)),
  );
  if (!anyStaff) {
    throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
  }
}

/** Roles allowed to approve refunds above the SUPPORT-agent ceiling. */
const REFUND_ESCALATION_ROLES: Role[] = [
  ...FULL_ACCESS,
  Role.FINANCE_MANAGER,
  Role.FINANCE_ACCOUNTANT,
  Role.FINANCE_OPS,
  Role.OPERATIONS_MANAGER,
];

export const SUPPORT_REFUND_CAP_AMD = 5_000;

/**
 * SUPPORT agents may issue refunds up to 5,000 AMD; anything larger requires
 * an escalated ticket or a finance/admin role.
 */
export function assertRefundAllowed(
  request: FastifyRequest,
  refundAmd: number,
  ticketEscalated: boolean,
): void {
  if (!refundAmd || refundAmd <= SUPPORT_REFUND_CAP_AMD) return;
  const roles = request.user?.roles ?? [];
  if (roles.some((r) => REFUND_ESCALATION_ROLES.includes(r as Role))) return;
  if (ticketEscalated) return;
  throw new ApiError(
    403,
    "REFUND_CAP_EXCEEDED",
    `Refunds above ${SUPPORT_REFUND_CAP_AMD.toLocaleString("en-US")} AMD require finance approval or a cross-department escalation.`,
  );
}
