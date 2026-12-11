import { Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { recordAdminAudit } from "../audit.js";
import { queryCache } from "../cache.js";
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
const THEMES = ["DEFAULT", "CLASSIC", "NEW_YEAR", "HOLIDAY", "SUMMER"] as const;
// Ambient particle effects pushed to the client app OTA. NONE stops any overlay.
const AMBIENT_EFFECTS = [
  "NONE",
  "SNOW",
  "PETALS",
  "CONFETTI",
  "STARS",
  "WATER_SPARKLE",
] as const;

const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, "Use a #RRGGBB hex color");

// Bounded set of OTA celebration assets (keys or URLs) the client can render.
const themeAssetsSchema = z
  .object({
    celebrationName: z.string().max(120).optional(),
    greetingEn: z.string().max(200).optional(),
    greetingHy: z.string().max(200).optional(),
    greetingRu: z.string().max(200).optional(),
    greetingFr: z.string().max(200).optional(),
    accentColor: hexColor.optional(),
    badgeColor: hexColor.optional(),
    bannerImageUrl: z.url().max(500).optional(),
    iconUrl: z.url().max(500).optional(),
  })
  .partial()
  .nullable();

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
  ambientEffect: z.enum(AMBIENT_EFFECTS).optional(),
  themeAccentColor: hexColor.nullable().optional(),
  themeBadgeColor: hexColor.nullable().optional(),
  themeAssets: themeAssetsSchema.optional(),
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
  // DEFAULT / CLASSIC both mean "no seasonal skin"; CLASSIC is the legacy alias.
  if (config.seasonalTheme === "DEFAULT" || config.seasonalTheme === "CLASSIC") {
    return "DEFAULT";
  }
  if (config.seasonalThemeStartsAt && now < config.seasonalThemeStartsAt) return "DEFAULT";
  if (config.seasonalThemeEndsAt && now > config.seasonalThemeEndsAt) return "DEFAULT";
  return config.seasonalTheme;
}

/**
 * Ambient effect actually pushed to clients. When the effective theme is off
 * (DEFAULT/CLASSIC or outside its window), the effect is forced to NONE so the
 * overlay stops immediately on every screen without an app update.
 */
export function effectiveAmbientEffect(config: {
  seasonalTheme: string;
  seasonalThemeStartsAt: Date | null;
  seasonalThemeEndsAt: Date | null;
  ambientEffect: string;
}, now = new Date()): string {
  const theme = effectiveSeasonalTheme(config, now);
  if (theme === "DEFAULT") return "NONE";
  const effect = config.ambientEffect;
  return (AMBIENT_EFFECTS as readonly string[]).includes(effect) ? effect : "NONE";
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
        effectiveAmbientEffect: effectiveAmbientEffect({
          ...config,
          ambientEffect: config.ambientEffect ?? "NONE",
        }),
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
        ...(input.ambientEffect !== undefined ? { ambientEffect: input.ambientEffect } : {}),
        ...(input.themeAccentColor !== undefined ? { themeAccentColor: input.themeAccentColor } : {}),
        ...(input.themeBadgeColor !== undefined ? { themeBadgeColor: input.themeBadgeColor } : {}),
        ...(input.themeAssets !== undefined && input.themeAssets !== null
          ? { themeAssets: input.themeAssets }
          : {}),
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
    // Bust the public OTA theme feed so a pushed theme/ambient change reaches
    // the client app immediately instead of after the 30s cache TTL.
    queryCache.invalidate("app:theme:current");
    return {
      remoteConfig: {
        ...updated,
        effectiveSeasonalTheme: effectiveSeasonalTheme(updated),
        effectiveAmbientEffect: effectiveAmbientEffect({
          ...updated,
          ambientEffect: updated.ambientEffect ?? "NONE",
        }),
      },
    };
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
