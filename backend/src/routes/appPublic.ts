import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { queryCache } from "../cache.js";
import { ApiError } from "../errors.js";
import { env } from "../config.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { effectiveSeasonalTheme, effectiveAmbientEffect } from "./adminRemoteConfig.js";
import { listActiveCampaignBanners } from "./campaigns.js";
import { resolveActiveCelebration } from "../celebrations.js";
import { listPublicPromos } from "../promoPricing.js";
import { smsDeliveryEnabled } from "../smsProvider.js";
import { deliveryZoneContainsPoint } from "../merchantDeliveryPricing.js";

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

const ANNOUNCEMENT_PLACEMENTS = [
  "POPUP",
  "POPUP_MODAL",
  "HOME_HEADER",
  "HOME_BOTTOM",
  "MAIN_HOME_BANNER",
  "SERVICE_OPENING_HEADER",
  "VERTICAL_PROMO_STRIP",
  "FOOD_HEADER",
  "MARKET_HEADER",
  "SHOPS_HEADER",
  "PHARMACY_HEADER",
  "BEAUTY_HEADER",
  "RIDE_HEADER",
  "MOPED_HEADER",
  "CARGO_HEADER",
  "DELIVERY_HEADER",
  "SPONSORED_TOP_RESULT",
] as const;
const PROMOTION_SERVICES = [
  "ALL",
  "RIDE",
  "MOPED",
  "CARGO",
  "DELIVERY",
  "RESTAURANT",
  "GROCERY",
  "PHARMACY",
  "SHOP",
  "BEAUTY",
] as const;

const announcementQuerySchema = z
  .object({
    locale: z.enum(["en", "hy", "ru", "fr"]).default("en"),
    segment: z
      .enum(["ALL", "NEW_USERS", "INACTIVE_14D", "RIDERS", "FOOD_CUSTOMERS"])
      .default("ALL"),
    type: z.enum(["POPUP", "BANNER", "PUSH"]).optional(),
    placement: z.enum(ANNOUNCEMENT_PLACEMENTS).optional(),
    service: z.enum(PROMOTION_SERVICES).optional(),
    lat: z.coerce.number().finite().min(-90).max(90).optional(),
    lng: z.coerce.number().finite().min(-180).max(180).optional(),
  })
  .strict()
  .refine((value) => (value.lat === undefined) === (value.lng === undefined), {
    message: "Both latitude and longitude are required together.",
  });

/** Optional Bearer auth for public endpoints — returns user id or null. */
async function optionalUserId(request: FastifyRequest): Promise<string | null> {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  try {
    await request.jwtVerify();
    return request.user?.sub ?? null;
  } catch {
    return null;
  }
}

function requestDeviceId(request: FastifyRequest): string | null {
  try {
    return getInstallIdFromRequest(request);
  } catch {
    return null;
  }
}

const FREQUENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function listLocalizedActiveAnnouncements(
  locale: "en" | "hy" | "ru" | "fr",
  segment: "ALL" | "NEW_USERS" | "INACTIVE_14D" | "RIDERS" | "FOOD_CUSTOMERS" = "ALL",
  type?: "POPUP" | "BANNER" | "PUSH",
  options?: {
    placement?: string | undefined;
    service?: string | undefined;
    location?: { lat: number; lng: number } | undefined;
    userId?: string | null | undefined;
    deviceId?: string | null | undefined;
  },
) {
  const now = new Date();
  const matchingZoneIds = options?.location
    ? (
        await prisma.deliveryZone.findMany({
          where: { isActive: true },
          select: { id: true, polygon: true },
        })
      )
        .filter((zone) =>
          deliveryZoneContainsPoint(zone.polygon, options.location!),
        )
        .map((zone) => zone.id)
    : [];
  const rows = await prisma.announcement.findMany({
    where: {
      isActive: true,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gte: now } }],
      AND: [
        { OR: [{ segment: "ALL" }, { segment }] },
        {
          OR: [
            { targetZoneId: null },
            ...(options?.location ? [{ targetZoneId: { in: matchingZoneIds } }] : []),
          ],
        },
        ...(options?.service
          ? [{ OR: [{ service: options.service }, { service: "ALL" }, { service: null }] }]
          : []),
      ],
      ...(type ? { type } : {}),
      ...(options?.placement ? { placement: options.placement } : {}),
    },
    orderBy: [{ slot: "asc" }, { priority: "desc" }, { startsAt: "desc" }],
    take: 4,
    include: {
      merchant: {
        select: { id: true, businessName: true, slug: true, imageUrl: true, category: true },
      },
    },
  });
  const popupRows = rows.filter(
    (row) =>
      row.placement === "POPUP" ||
      row.placement === "POPUP_MODAL" ||
      (row.placement === null && row.type === "POPUP"),
  );
  // Server-side frequency cap: at most `frequencyCap` impressions per
  // user/device inside a rolling 24h window for modal popups only.
  const windowStart = new Date(now.getTime() - FREQUENCY_WINDOW_MS);
  const hasIdentity = Boolean(options?.userId || options?.deviceId);
  const frequencyHits = hasIdentity && popupRows.length
    ? await prisma.announcementFrequencyHit.groupBy({
        by: ["announcementId"],
        where: {
          announcementId: { in: popupRows.map((row) => row.id) },
          shownAt: { gte: windowStart },
          OR: [
            ...(options?.userId ? [{ userId: options.userId }] : []),
            ...(options?.deviceId ? [{ deviceId: options.deviceId }] : []),
          ],
        },
        _count: { _all: true },
      })
    : [];
  const hitsByAnnouncement = new Map(
    frequencyHits.map((hit) => [hit.announcementId, hit._count._all]),
  );
  return rows
    .filter((row) => {
      const isPopup =
        row.placement === "POPUP" ||
        row.placement === "POPUP_MODAL" ||
        (row.placement === null && row.type === "POPUP");
      return (
        !isPopup ||
        !hasIdentity ||
        row.frequencyCap <= 0 ||
        (hitsByAnnouncement.get(row.id) ?? 0) < row.frequencyCap
      );
    })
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
        placement: row.placement,
        service: row.service,
        merchantId: row.merchantId,
        title: pick(row.titleEn, row.titleHy, row.titleRu, row.titleFr),
        body: pick(row.bodyEn, row.bodyHy, row.bodyRu, row.bodyFr),
        imageUrl: row.bannerImageUrl ?? row.imageUrl,
        badgeText: row.badgeText,
        promoCode: row.promoCode,
        accentColor: row.accentColor,
        ctaLabel: row.ctaLabel,
        ctaRoute: row.ctaRoute,
        frequencyCap: row.frequencyCap,
        themeStyle: row.themeStyle,
        merchant: row.merchant
          ? {
              id: row.merchant.id,
              businessName: row.merchant.businessName,
              slug: row.merchant.slug,
              imageUrl: row.merchant.imageUrl,
              category: row.merchant.category,
            }
          : null,
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        priority: row.priority,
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
    const cached = (await queryCache.getOrFetch(
      `app:config:${query.audience}:${query.locale}`,
      async () => {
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
          seasonalThemeStartsAt: remote?.seasonalThemeStartsAt?.toISOString() ?? null,
          seasonalThemeEndsAt: remote?.seasonalThemeEndsAt?.toISOString() ?? null,
          defaultLocale: "en",
          supportedLocales: ["en", "hy", "ru", "fr"],
          currency: "AMD",
          celebration: await resolveActiveCelebration(query.locale).catch(
            () => null,
          ),
          turnstileSiteKey: env.CLOUDFLARE_TURNSTILE_SITE_KEY || null,
          turnstileRequired: Boolean(
            env.CLOUDFLARE_TURNSTILE_SECRET_KEY && env.CLOUDFLARE_TURNSTILE_REQUIRED,
          ),
          smsDeliveryEnabled: smsDeliveryEnabled(),
        };
      },
      { ttlMs: 30_000 },
    )) as {
      promotions: unknown[];
      promos: unknown[];
      merchantOverrides: unknown[];
      banners: ReturnType<typeof toFeaturedBanner>[];
      announcements: unknown[];
      minAppVersion: string | null;
      latestAppVersion: string | null;
      iosStoreUrl: string | null;
      androidStoreUrl: string | null;
      maintenanceMode: boolean;
      maintenanceServices: string[];
      maintenanceMessage: string | null;
      testerAllowlist: string[];
      forceUpdate: boolean;
      seasonalTheme: string;
      seasonalThemeStartsAt: string | null;
      seasonalThemeEndsAt: string | null;
      defaultLocale: string;
      supportedLocales: string[];
      currency: string;
      celebration: unknown;
      turnstileSiteKey: string | null;
      turnstileRequired: boolean;
      smsDeliveryEnabled: boolean;
    };
    return {
      config: {
        promotions: cached.promotions,
        promos: cached.promos,
        merchantOverrides: cached.merchantOverrides,
        banners: cached.banners,
        announcements: cached.announcements,
        minAppVersion: cached.minAppVersion,
        latestAppVersion: cached.latestAppVersion,
        iosStoreUrl: cached.iosStoreUrl,
        androidStoreUrl: cached.androidStoreUrl,
        maintenanceMode: cached.maintenanceMode,
        maintenanceServices: cached.maintenanceServices,
        maintenanceMessage: cached.maintenanceMessage,
        testerAllowlist: cached.testerAllowlist,
        forceUpdate: cached.forceUpdate,
        seasonalTheme: cached.seasonalTheme,
        seasonalThemeStartsAt: cached.seasonalThemeStartsAt,
        seasonalThemeEndsAt: cached.seasonalThemeEndsAt,
        defaultLocale: cached.defaultLocale,
        supportedLocales: cached.supportedLocales,
        currency: cached.currency,
        celebration: cached.celebration,
        turnstileSiteKey: cached.turnstileSiteKey,
        turnstileRequired: cached.turnstileRequired,
        smsDeliveryEnabled: cached.smsDeliveryEnabled,
      },
    };
  });

  /**
   * Lightweight OTA seasonal theme for the consumer home overlay. Single
   * indexed read of the global remote-config row — no catalog queries — so the
   * app can poll it cheaply and fail silently to "none" when a theme is off.
   */
  app.get("/theme", async (_request, reply) => {
    // Short TTL: OPS pushes must stop (or start) the overlay within ~30s with no
    // app update, so the client polls this cheap indexed read.
    reply.header("Cache-Control", "public, max-age=15, s-maxage=30, stale-while-revalidate=60");
    const cached = await queryCache.getOrFetch<{
      theme: string;
      startsAt: string | null;
      endsAt: string | null;
      ambientEffect: string;
      accentColor: string | null;
      badgeColor: string | null;
      assets: unknown;
    }>(
      "app:theme:current",
      async () => {
        const none = {
          theme: "NONE",
          startsAt: null,
          endsAt: null,
          ambientEffect: "NONE",
          accentColor: null,
          badgeColor: null,
          assets: null,
        };
        let remote: {
          seasonalTheme: string;
          seasonalThemeStartsAt: Date | null;
          seasonalThemeEndsAt: Date | null;
          ambientEffect: string;
          themeAccentColor: string | null;
          themeBadgeColor: string | null;
          themeAssets: unknown;
        } | null = null;
        try {
          remote = await prisma.appRemoteConfig.findUnique({
            where: { id: "global" },
            select: {
              seasonalTheme: true,
              seasonalThemeStartsAt: true,
              seasonalThemeEndsAt: true,
              ambientEffect: true,
              themeAccentColor: true,
              themeBadgeColor: true,
              themeAssets: true,
            },
          });
        } catch {
          remote = null;
        }
        if (!remote) return none;
        const theme = effectiveSeasonalTheme(remote);
        const ambientEffect = effectiveAmbientEffect({
          ...remote,
          ambientEffect: remote.ambientEffect ?? "NONE",
        });
        return {
          theme: theme === "DEFAULT" ? "NONE" : theme,
          startsAt: remote.seasonalThemeStartsAt?.toISOString() ?? null,
          endsAt: remote.seasonalThemeEndsAt?.toISOString() ?? null,
          // When ambientEffect is NONE (or the theme is off) the client renders
          // no overlay — this is what stops snow/petals instantly OTA.
          ambientEffect,
          accentColor: remote.themeAccentColor ?? null,
          badgeColor: remote.themeBadgeColor ?? null,
          assets: remote.themeAssets ?? null,
        };
      },
      { ttlMs: 30_000 },
    );
    return cached;
  });

  /** Active marketing announcements for the requesting locale/segment. */
  app.get("/announcements", async (request) => {
    const query = announcementQuerySchema.parse(request.query ?? {});
    const [userId, deviceId] = await Promise.all([
      optionalUserId(request),
      Promise.resolve(requestDeviceId(request)),
    ]);
    const announcements = await listLocalizedActiveAnnouncements(
      query.locale,
      query.segment,
      query.type,
      {
        placement: query.placement,
        service: query.service,
        ...(query.lat !== undefined && query.lng !== undefined
          ? { location: { lat: query.lat, lng: query.lng } }
          : {}),
        userId,
        deviceId,
      },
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
  app.get("/active", async (request, reply) => {
    const query = announcementQuerySchema.parse(request.query ?? {});
    const [userId, deviceId] = await Promise.all([
      optionalUserId(request),
      Promise.resolve(requestDeviceId(request)),
    ]);
    const [promos, campaigns] = await Promise.all([
      listPublicPromos(),
      listLocalizedActiveAnnouncements(
        query.locale,
        query.segment,
        query.type,
        {
          placement: query.placement,
          service: query.service,
          ...(query.lat !== undefined && query.lng !== undefined
            ? { location: { lat: query.lat, lng: query.lng } }
            : {}),
          userId,
          deviceId,
        },
      ),
    ]);
    reply.header("Cache-Control", "public, max-age=60");
    return { promotions: promos, promos, campaigns };
  });
};

export const announcementPublicRoutes: FastifyPluginAsync = async (app) => {
  app.post("/:id/impression", async (request) => {
    const { id } = z
      .object({ id: z.string().trim().min(1).max(128) })
      .parse(request.params);
    const [userId, deviceId] = await Promise.all([
      optionalUserId(request),
      Promise.resolve(requestDeviceId(request)),
    ]);
    try {
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const existingHit = await prisma.announcementFrequencyHit.findFirst({
        where: {
          announcementId: id,
          shownAt: { gte: dayStart },
          OR: [
            ...(userId ? [{ userId }] : []),
            ...(deviceId ? [{ deviceId }] : []),
          ],
        },
        select: { id: true },
      });
      if (existingHit) {
        const existing = await prisma.announcement.findUnique({
          where: { id },
          select: { id: true, impressions: true, clicks: true },
        });
        if (!existing) throw new Error("missing announcement");
        return { ok: true, deduplicated: true, announcement: existing };
      }
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.announcement.update({
          where: { id },
          data: { impressions: { increment: 1 } },
          select: { id: true, impressions: true, clicks: true },
        });
        await tx.announcementFrequencyHit.create({
          data: {
            announcementId: id,
            ...(userId ? { userId } : {}),
            ...(deviceId ? { deviceId } : {}),
          },
        });
        return result;
      });
      return { ok: true, deduplicated: false, announcement: updated };
    } catch {
      throw new ApiError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
  });

  app.post("/:id/click", async (request) => {
    const { id } = z
      .object({ id: z.string().trim().min(1).max(128) })
      .parse(request.params);
    try {
      const [userId, deviceId] = await Promise.all([
        optionalUserId(request),
        Promise.resolve(requestDeviceId(request)),
      ]);
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const existingHit = await prisma.announcementClickHit.findFirst({
        where: {
          announcementId: id,
          clickedAt: { gte: dayStart },
          OR: [
            ...(userId ? [{ userId }] : []),
            ...(deviceId ? [{ deviceId }] : []),
          ],
        },
        select: { id: true },
      });
      if (existingHit) {
        const existing = await prisma.announcement.findUnique({
          where: { id },
          select: { id: true, impressions: true, clicks: true },
        });
        if (!existing) throw new Error("missing announcement");
        return { ok: true, deduplicated: true, announcement: existing };
      }
      const updated = await prisma.$transaction(async (tx) => {
        const result = await tx.announcement.update({
          where: { id },
          data: { clicks: { increment: 1 } },
          select: { id: true, impressions: true, clicks: true },
        });
        await tx.announcementClickHit.create({
          data: {
            announcementId: id,
            ...(userId ? { userId } : {}),
            ...(deviceId ? { deviceId } : {}),
          },
        });
        return result;
      });
      return { ok: true, deduplicated: false, announcement: updated };
    } catch {
      throw new ApiError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
    }
  });
};
