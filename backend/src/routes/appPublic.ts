import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { effectiveSeasonalTheme } from "./adminRemoteConfig.js";
import { listActiveCampaignBanners } from "./campaigns.js";

const publicQuerySchema = z.object({
  audience: z.enum(["CLIENT", "BUSINESS"]).default("CLIENT"),
  locale: z.enum(["en", "hy", "ru", "fr"]).default("en"),
}).strict();

type BannerCopy = { title?: unknown; message?: unknown } | null;

function toFeaturedBanner(banner: {
  id: string;
  slug: string;
  promoCode: string | null;
  theme: unknown;
  copy: BannerCopy;
}) {
  const copy = banner.copy ?? {};
  const theme =
    banner.theme && typeof banner.theme === "object" && !Array.isArray(banner.theme)
      ? (banner.theme as Record<string, unknown>)
      : {};
  return {
    id: banner.slug,
    title: typeof copy.title === "string" ? copy.title : banner.slug,
    ...(typeof copy.message === "string" ? { subtitle: copy.message } : {}),
    ...(banner.promoCode ? { promoCode: banner.promoCode } : {}),
    ...(typeof theme.accentColor === "string"
      ? { badgeColor: theme.accentColor }
      : {}),
  };
}

/**
 * Public, unauthenticated dashboard-driven config endpoints consumed by the
 * mobile app (services/promotions.ts). Both are intentionally read-only and
 * return safe defaults so the app never breaks when the dashboard has no
 * campaigns configured.
 */
export const appConfigRoutes: FastifyPluginAsync = async (app) => {
  app.get("/config", async (request) => {
    const query = publicQuerySchema.parse(request.query ?? {});
    let banners: ReturnType<typeof toFeaturedBanner>[] = [];
    try {
      const active = await listActiveCampaignBanners(query.audience, query.locale);
      banners = active.map(toFeaturedBanner);
    } catch {
      banners = [];
    }
    let remote: {
      maintenanceMode: boolean;
      maintenanceServices: string[];
      maintenanceMessage: string | null;
      testerAllowlist: string[];
      minAppVersion: string | null;
      latestAppVersion: string | null;
      iosStoreUrl: string | null;
      androidStoreUrl: string | null;
      forceUpdate: boolean;
      seasonalTheme: string;
      seasonalThemeStartsAt: Date | null;
      seasonalThemeEndsAt: Date | null;
    } | null = null;
    try {
      remote = await prisma.appRemoteConfig.findUnique({ where: { id: "global" } });
    } catch {
      remote = null;
    }
    return {
      config: {
        promotions: [],
        promos: [],
        merchantOverrides: [],
        banners,
        minAppVersion: remote?.minAppVersion ?? null,
        latestAppVersion: remote?.latestAppVersion ?? null,
        iosStoreUrl: remote?.iosStoreUrl ?? null,
        androidStoreUrl: remote?.androidStoreUrl ?? null,
        maintenanceMode: remote?.maintenanceMode ?? false,
        maintenanceServices: remote?.maintenanceServices ?? [],
        maintenanceMessage: remote?.maintenanceMessage ?? null,
        testerAllowlist: remote?.testerAllowlist ?? [],
        forceUpdate: remote?.forceUpdate ?? false,
        seasonalTheme: remote ? effectiveSeasonalTheme(remote) : "DEFAULT",
        defaultLocale: "en",
        supportedLocales: ["en", "hy", "ru", "fr"],
        currency: "AMD",
      },
    };
  });
};

export const promotionRoutes: FastifyPluginAsync = async (app) => {
  app.get("/active", async (request) => {
    publicQuerySchema.parse(request.query ?? {});
    return { promotions: [], promos: [] };
  });
};
