import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { env } from "../config.js";
import { effectiveSeasonalTheme } from "./adminRemoteConfig.js";
import { listActiveCampaignBanners } from "./campaigns.js";
import { resolveActiveCelebration } from "../celebrations.js";
import { listPublicPromos } from "../promoPricing.js";
import { smsDeliveryEnabled } from "../smsProvider.js";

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

const announcementQuerySchema = z
  .object({
    locale: z.enum(["en", "hy", "ru", "fr"]).default("en"),
    segment: z
      .enum(["ALL", "NEW_USERS", "INACTIVE_14D", "RIDERS", "FOOD_CUSTOMERS"])
      .default("ALL"),
    type: z.enum(["POPUP", "BANNER", "PUSH"]).optional(),
  })
  .strict();

export async function listLocalizedActiveAnnouncements(
  locale: "en" | "hy" | "ru" | "fr",
  segment: "ALL" | "NEW_USERS" | "INACTIVE_14D" | "RIDERS" | "FOOD_CUSTOMERS" = "ALL",
  type?: "POPUP" | "BANNER" | "PUSH",
) {
  const now = new Date();
  const rows = await prisma.announcement.findMany({
    where: {
      isActive: true,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      ...(type ? { type } : {}),
    },
    orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
    take: 20,
  });
  return rows
    .filter((row) => row.segment === "ALL" || row.segment === segment)
    .map((row) => {
      const pick = (
        en: string,
        hy: string | null,
        ru: string | null,
        fr: string | null,
      ) => {
        const v =
          locale === "hy" ? hy : locale === "ru" ? ru : locale === "fr" ? fr : en;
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
        startsAt: row.startsAt,
        endsAt: row.endsAt,
      };
    });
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
    const publicPromos = await listPublicPromos().catch(() => []);
    let banners: ReturnType<typeof toFeaturedBanner>[] = [];
    try {
      const active = await listActiveCampaignBanners(query.audience, query.locale);
      banners = active.map(toFeaturedBanner);
    } catch {
      banners = [];
    }
    const announcements = await listLocalizedActiveAnnouncements(
      query.locale,
      "ALL",
    ).catch(() => []);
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
        promotions: publicPromos,
        promos: publicPromos,
        merchantOverrides: [],
        banners,
        announcements,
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
        celebration: await resolveActiveCelebration(query.locale).catch(
          () => null,
        ),
        // Public site key only — the secret never leaves the backend.
        turnstileSiteKey: env.CLOUDFLARE_TURNSTILE_SITE_KEY || null,
        turnstileRequired: Boolean(
          env.CLOUDFLARE_TURNSTILE_SECRET_KEY && env.CLOUDFLARE_TURNSTILE_REQUIRED,
        ),
        // Lets clients show "Skip for now" on phone verification while the
        // paid SMS gateway is disabled ($0 email-OTP activation).
        smsDeliveryEnabled: smsDeliveryEnabled(),
      },
    };
  });

  /** Active marketing announcements for the requesting locale/segment. */
  app.get("/announcements", async (request) => {
    const query = announcementQuerySchema.parse(request.query ?? {});
    const announcements = await listLocalizedActiveAnnouncements(
      query.locale,
      query.segment,
      query.type,
    );
    return { announcements };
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
    const promos = await listPublicPromos();
    return { promotions: promos, promos };
  });
};

export const announcementPublicRoutes: FastifyPluginAsync = async (app) => {
  app.post("/:id/impression", async (request) => {
    const { id } = z
      .object({ id: z.string().trim().min(1).max(128) })
      .parse(request.params);
    try {
      const updated = await prisma.announcement.update({
        where: { id },
        data: { impressions: { increment: 1 } },
        select: { id: true, impressions: true, clicks: true },
      });
      return { ok: true, announcement: updated };
    } catch {
      throw new ApiError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
  });

  app.post("/:id/click", async (request) => {
    const { id } = z
      .object({ id: z.string().trim().min(1).max(128) })
      .parse(request.params);
    try {
      const updated = await prisma.announcement.update({
        where: { id },
        data: { clicks: { increment: 1 } },
        select: { id: true, impressions: true, clicks: true },
      });
      return { ok: true, announcement: updated };
    } catch {
      throw new ApiError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
  });
};
