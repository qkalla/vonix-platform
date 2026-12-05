import { Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { recordAdminAudit } from "../audit.js";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess } from "../staffAccess.js";

const READ_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.IN_OFFICE_VERIFIER,
  Role.FINANCE_MANAGER,
  Role.FINANCE_OPS,
  Role.SUPPORT_AGENT,
  Role.GROWTH_PRICING,
  Role.SYSTEM_SRE,
] as const;

const WRITE_ROLES = [Role.ADMIN, Role.SUPER_ADMIN, Role.SYSTEM_SRE] as const;

const SERVICES = ["ride", "cargo", "moped", "food", "market", "shop"] as const;
const THEMES = ["DEFAULT", "NEW_YEAR", "HOLIDAY", "SUMMER"] as const;

const remoteConfigSchema = z.object({
  maintenanceMode: z.boolean().optional(),
  maintenanceServices: z.array(z.enum(SERVICES)).max(SERVICES.length).optional(),
  maintenanceMessage: z.string().max(500).nullable().optional(),
  testerAllowlist: z.array(z.string().min(3).max(254)).max(500).optional(),
  minAppVersion: z.string().max(32).nullable().optional(),
  latestAppVersion: z.string().max(32).nullable().optional(),
  iosStoreUrl: z.url().max(500).nullable().optional(),
  androidStoreUrl: z.url().max(500).nullable().optional(),
  forceUpdate: z.boolean().optional(),
  seasonalTheme: z.enum(THEMES).optional(),
  seasonalThemeStartsAt: z.iso.datetime().nullable().optional(),
  seasonalThemeEndsAt: z.iso.datetime().nullable().optional(),
  surgeMinMultiplier: z.number().min(1).max(3).optional(),
  surgeMaxMultiplier: z.number().min(1).max(3).optional(),
}).strict();

function requireRole(request: FastifyRequest, roles: readonly Role[]): void {
  if (!request.user?.roles?.some((r) => roles.includes(r))) {
    throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
  }
}

async function getOrCreateConfig() {
  return prisma.appRemoteConfig.upsert({
    where: { id: "global" },
    update: {},
    create: { id: "global" },
  });
}

export function effectiveSeasonalTheme(config: {
  seasonalTheme: string;
  seasonalThemeStartsAt: Date | null;
  seasonalThemeEndsAt: Date | null;
}, now = new Date()): string {
  if (config.seasonalTheme === "DEFAULT") return "DEFAULT";
  if (config.seasonalThemeStartsAt && now < config.seasonalThemeStartsAt) return "DEFAULT";
  if (config.seasonalThemeEndsAt && now > config.seasonalThemeEndsAt) return "DEFAULT";
  return config.seasonalTheme;
}

export async function adminRemoteConfigRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/remote-config", async (request) => {
    requireRole(request, READ_ROLES);
    const config = await getOrCreateConfig();
    return {
      remoteConfig: {
        ...config,
        effectiveSeasonalTheme: effectiveSeasonalTheme(config),
      },
    };
  });

  app.put("/remote-config", async (request) => {
    requireRole(request, WRITE_ROLES);
    const input = remoteConfigSchema.parse(request.body ?? {});
    await getOrCreateConfig();
    if (
      input.seasonalThemeStartsAt &&
      input.seasonalThemeEndsAt &&
      new Date(input.seasonalThemeStartsAt) >= new Date(input.seasonalThemeEndsAt)
    ) {
      throw new ApiError(400, "INVALID_RANGE", "Seasonal window start must be before end.");
    }
    const updated = await prisma.appRemoteConfig.update({
      where: { id: "global" },
      data: {
        ...(input.maintenanceMode !== undefined ? { maintenanceMode: input.maintenanceMode } : {}),
        ...(input.maintenanceServices !== undefined ? { maintenanceServices: input.maintenanceServices } : {}),
        ...(input.maintenanceMessage !== undefined ? { maintenanceMessage: input.maintenanceMessage } : {}),
        ...(input.testerAllowlist !== undefined ? { testerAllowlist: input.testerAllowlist } : {}),
        ...(input.minAppVersion !== undefined ? { minAppVersion: input.minAppVersion } : {}),
        ...(input.latestAppVersion !== undefined ? { latestAppVersion: input.latestAppVersion } : {}),
        ...(input.iosStoreUrl !== undefined ? { iosStoreUrl: input.iosStoreUrl } : {}),
        ...(input.androidStoreUrl !== undefined ? { androidStoreUrl: input.androidStoreUrl } : {}),
        ...(input.forceUpdate !== undefined ? { forceUpdate: input.forceUpdate } : {}),
        ...(input.seasonalTheme !== undefined ? { seasonalTheme: input.seasonalTheme } : {}),
        ...(input.seasonalThemeStartsAt !== undefined ? { seasonalThemeStartsAt: input.seasonalThemeStartsAt ? new Date(input.seasonalThemeStartsAt) : null } : {}),
        ...(input.seasonalThemeEndsAt !== undefined ? { seasonalThemeEndsAt: input.seasonalThemeEndsAt ? new Date(input.seasonalThemeEndsAt) : null } : {}),
        ...(input.surgeMinMultiplier !== undefined ? { surgeMinMultiplier: input.surgeMinMultiplier } : {}),
        ...(input.surgeMaxMultiplier !== undefined ? { surgeMaxMultiplier: input.surgeMaxMultiplier } : {}),
        updatedById: request.user.sub,
      },
    });
    await recordAdminAudit(request, {
      action: "remote_config.update",
      entityType: "AppRemoteConfig",
      entityId: "global",
      metadata: { changed: Object.keys(input) },
    });
    return { remoteConfig: { ...updated, effectiveSeasonalTheme: effectiveSeasonalTheme(updated) } };
  });

  app.get("/audit-log", async (request) => {
    requireRole(request, READ_ROLES);
    const query = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        cursor: z.string().max(64).optional(),
        action: z.string().max(120).optional(),
        actorId: z.string().max(64).optional(),
      })
      .parse(request.query ?? {});
    const rows = await prisma.auditLog.findMany({
      where: {
        ...(query.action ? { action: { contains: query.action, mode: "insensitive" as const } } : {}),
        ...(query.actorId ? { actorId: query.actorId } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > query.limit;
    const page = hasMore ? rows.slice(0, query.limit) : rows;
    return {
      entries: page,
      nextCursor: hasMore ? page[page.length - 1]?.id ?? null : null,
    };
  });
}
