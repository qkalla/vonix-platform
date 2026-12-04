import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { env } from "../config.js";
import { effectiveSeasonalTheme } from "./adminRemoteConfig.js";
import { listActiveCampaignBanners } from "./campaigns.js";
import { resolveActiveCelebration } from "../celebrations.js";
import {
  buildConfigEtag,
  getCachedAppConfig,
  setCachedAppConfig,
} from "../appConfigCache.js";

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
export { invalidateAppConfigCache } from "../appConfigCache.js";

export const appConfigRoutes: FastifyPluginAsync = async (app) => {
  app.get("/config", async (request, reply) => {
    const query = publicQuerySchema.parse(request.query ?? {});
    const cacheKey = `${query.audience}:${query.locale}`;
    const cached = getCachedAppConfig(cacheKey);
    if (cached) {
      reply
        .header("Cache-Control", "public, max-age=30")
        .header("ETag", cached.etag);
      if (request.headers["if-none-match"] === cached.etag) {
        return reply.code(304).send();
      }
      return cached.body;
    }
    // Independent lookups run in parallel — banners, remote config and the
    // celebration resolver do not depend on each other.
    const [bannersResult, remote, celebration] = await Promise.all([
      listActiveCampaignBanners(query.audience, query.locale)
        .then((active) => active.map(toFeaturedBanner))
        .catch(() => [] as ReturnType<typeof toFeaturedBanner>[]),
      prisma.appRemoteConfig
        .findUnique({ where: { id: "global" } })
        .catch(() => null),
      resolveActiveCelebration(query.locale).catch(() => null),
    ]);
    const body = {
      config: {
        promotions: [],
        promos: [],
        merchantOverrides: [],
        banners: bannersResult,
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
        celebration,
        // Public site key only — the secret never leaves the backend.
        turnstileSiteKey: env.CLOUDFLARE_TURNSTILE_SITE_KEY || null,
        turnstileRequired: Boolean(
          env.CLOUDFLARE_TURNSTILE_SECRET_KEY && env.CLOUDFLARE_TURNSTILE_REQUIRED,
        ),
      },
    };
    const etag = buildConfigEtag(body);
    setCachedAppConfig(cacheKey, body, etag);
    reply
      .header("Cache-Control", "public, max-age=30")
      .header("ETag", etag);
    if (request.headers["if-none-match"] === etag) {
      return reply.code(304).send();
    }
    return body;
  });

  /** Active marketing announcements for the requesting locale/segment. */
  app.get("/announcements", async (request) => {
    const query = z
      .object({
        locale: z.enum(["en", "hy", "ru", "fr"]).default("en"),
        segment: z
          .enum(["ALL", "NEW_USERS", "INACTIVE_14D", "RIDERS", "FOOD_CUSTOMERS"])
          .default("ALL"),
        type: z.enum(["POPUP", "BANNER", "PUSH"]).optional(),
      })
      .strict()
      .parse(request.query ?? {});
    const now = new Date();
    const rows = await prisma.announcement.findMany({
      where: {
        isActive: true,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        ...(query.type ? { type: query.type } : {}),
      },
      orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
      take: 20,
    });
    const localized = rows
      .filter((row) => row.segment === "ALL" || row.segment === query.segment)
      .map((row) => {
        const pick = (
          en: string,
          hy: string | null,
          ru: string | null,
          fr: string | null,
        ) => {
          const v =
            query.locale === "hy" ? hy : query.locale === "ru" ? ru : query.locale === "fr" ? fr : en;
          return v ?? en;
        };
        return {
          id: row.id,
          type: row.type,
          title: pick(row.titleEn, row.titleHy, row.titleRu, row.titleFr),
          body: pick(row.bodyEn, row.bodyHy, row.bodyRu, row.bodyFr),
          imageUrl: row.imageUrl,
          ctaLabel: row.ctaLabel,
          ctaRoute: row.ctaRoute,
          frequencyCap: row.frequencyCap,
        };
      });
    return { announcements: localized };
  });

  /**
   * Merchant "Instagram-to-Door" direct link: /v1/app/storefront/:slug.
   * Public, read-only storefront card for shareable vonix.am/s/:slug links.
   * Orders placed through this surface use the lower direct-link commission
   * tier configured in AppRemoteConfig.directLinkCommissionPercent.
   */
  app.get("/storefront/:slug", async (request) => {
    const { slug } = z
      .object({ slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/) })
      .parse(request.params);
    const merchant = await prisma.merchantProfile.findFirst({
      where: { slug, isVerified: true, acceptsOrders: true },
      select: {
        id: true,
        businessName: true,
        slug: true,
        category: true,
        address: true,
        latitude: true,
        longitude: true,
        imageUrl: true,
        storeSettings: true,
      },
    });
    if (!merchant) {
      throw new ApiError(404, "STOREFRONT_NOT_FOUND", "This store link is not active.");
    }
    const config = await prisma.appRemoteConfig.findUnique({
      where: { id: "global" },
      select: { directLinkCommissionPercent: true },
    });
    return {
      storefront: {
        ...merchant,
        latitude: Number(merchant.latitude),
        longitude: Number(merchant.longitude),
        directLinkCommissionPercent: config?.directLinkCommissionPercent ?? 4,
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
