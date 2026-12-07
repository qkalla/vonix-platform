import { CampaignEventPreset, Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { getInstallIdFromRequest } from "../installIdentity.js";
import { assertPromoTripleLock, promoIdentityHashes } from "../security/antiFraud.js";

const localeSchema = z.enum(["en", "hy", "ru", "fr"]);
const audienceSchema = z.enum(["CLIENT", "BUSINESS"]);
const bannerSchema = z.object({
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9-]+$/),
  eventPreset: z.nativeEnum(CampaignEventPreset).default(CampaignEventPreset.CUSTOM),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  audience: z.array(audienceSchema).min(1).default(["CLIENT", "BUSINESS"]),
  localizedCopy: z.record(
    localeSchema,
    z.object({
      title: z.string().trim().min(1).max(120),
      message: z.string().trim().min(1).max(500),
      actionLabel: z.string().trim().max(48).optional(),
    }).strict(),
  ).refine((copy) => Object.keys(copy).length > 0),
  theme: z.object({
    backgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    foregroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  }).strict(),
  promoCode: z.string().trim().max(64).optional(),
  confetti: z.boolean().default(false),
  isActive: z.boolean().default(false),
}).strict().superRefine((value, context) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
    context.addIssue({
      code: "custom",
      path: ["endsAt"],
      message: "Campaign end must be after its start.",
    });
  }
});

function requireAdmin(roles: readonly string[]): void {
  if (!roles.includes(Role.ADMIN)) {
    throw new ApiError(403, "FORBIDDEN", "Administrator access is required.");
  }
}

export async function listActiveCampaignBanners(
  audience: z.infer<typeof audienceSchema>,
  locale: z.infer<typeof localeSchema>,
) {
  const now = new Date();
  const banners = await prisma.campaignBanner.findMany({
    where: {
      isActive: true,
      startsAt: { lte: now },
      endsAt: { gt: now },
      audience: { has: audience },
    },
    orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      slug: true,
      eventPreset: true,
      startsAt: true,
      endsAt: true,
      localizedCopy: true,
      theme: true,
      promoCode: true,
      confetti: true,
    },
    take: 10,
  });
  return banners.map((banner) => {
    const copy = banner.localizedCopy as Record<string, unknown>;
    return {
      ...banner,
      locale,
      copy: copy[locale] ?? copy.en ?? null,
    };
  }).filter((banner) => banner.copy !== null);
}

export async function campaignRoutes(app: FastifyInstance): Promise<void> {
  app.get("/active", async (request) => {
    const query = z.object({
      audience: audienceSchema.default("CLIENT"),
      locale: localeSchema.default("en"),
    }).strict().parse(request.query);
    const now = new Date();
    const [banners, promotions] = await Promise.all([
      listActiveCampaignBanners(query.audience, query.locale),
      prisma.announcement.findMany({
        where: {
          isActive: true,
          segment: "ALL",
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gte: now } }],
        },
        orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
        take: 50,
        select: {
          id: true,
          type: true,
          placement: true,
          service: true,
          merchantId: true,
          bannerImageUrl: true,
          imageUrl: true,
          titleEn: true,
          titleHy: true,
          titleRu: true,
          titleFr: true,
          bodyEn: true,
          bodyHy: true,
          bodyRu: true,
          bodyFr: true,
          badgeText: true,
          promoCode: true,
          accentColor: true,
          ctaLabel: true,
          ctaRoute: true,
          startsAt: true,
          endsAt: true,
          priority: true,
        },
      }),
    ]);
    return {
      banners,
      promotions: promotions.map((promotion) => ({
        ...promotion,
        title:
          (query.locale === "hy" ? promotion.titleHy
            : query.locale === "ru" ? promotion.titleRu
              : query.locale === "fr" ? promotion.titleFr
                : promotion.titleEn) ?? promotion.titleEn,
        body:
          (query.locale === "hy" ? promotion.bodyHy
            : query.locale === "ru" ? promotion.bodyRu
              : query.locale === "fr" ? promotion.bodyFr
                : promotion.bodyEn) ?? promotion.bodyEn,
        imageUrl: promotion.bannerImageUrl ?? promotion.imageUrl,
        state: "ACTIVE" as const,
      })),
    };
  });

  app.post("/", { preHandler: app.authenticate }, async (request, reply) => {
    requireAdmin(request.user.roles);
    const input = bannerSchema.parse(request.body);
    const banner = await prisma.campaignBanner.create({
      data: {
        slug: input.slug,
        eventPreset: input.eventPreset,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        audience: input.audience,
        localizedCopy: input.localizedCopy,
        theme: input.theme,
        ...(input.promoCode ? { promoCode: input.promoCode } : {}),
        confetti: input.confetti,
        isActive: input.isActive,
        createdById: request.user.sub,
      },
    });
    return reply.code(201).send({ banner });
  });

  /**
   * Promo redemption with triple-lock identity enforcement. One redemption
   * per (user | device fingerprint | card hash | phone/install hash); any
   * cross-principal reuse is rejected and flagged for anti-fraud review.
   */
  app.post("/promos/redeem", { preHandler: app.authenticate }, async (request) => {
    const input = z.object({
      code: z.string().trim().min(2).max(64),
      orderId: z.string().trim().max(64).optional(),
      deviceFingerprint: z.string().trim().max(128).optional(),
      cardHash: z.string().trim().max(128).optional(),
    }).strict().parse(request.body ?? {});

    const promo = await prisma.promoCode.findUnique({ where: { code: input.code } });
    const now = new Date();
    if (!promo || !promo.isActive || promo.startsAt > now || promo.endsAt <= now) {
      throw new ApiError(404, "PROMO_INVALID", "This promo code is not valid.");
    }
    if (promo.maxUses !== null && promo.usedCount >= promo.maxUses) {
      throw new ApiError(409, "PROMO_EXHAUSTED", "This promo code has reached its usage limit.");
    }

    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true, phone: true },
    });
    if (!user) throw new ApiError(401, "UNAUTHORIZED", "Authentication is required.");

    const installId = getInstallIdFromRequest(request);
    const hashes = promoIdentityHashes({
      phone: user.phone,
      installId,
      deviceFingerprint: input.deviceFingerprint ?? null,
      cardHash: input.cardHash ?? null,
    });

    const redemption = await prisma.$transaction(async (tx) => {
      await assertPromoTripleLock(tx, {
        userId: user.id,
        promoCodeId: promo.id,
        deviceFingerprint: hashes.deviceFingerprint ?? null,
        cardHash: hashes.cardHash ?? null,
        phoneHash: hashes.phoneHash ?? null,
        installHash: hashes.installHash ?? null,
      });
      // Atomic usage cap: only increment when still under maxUses.
      if (promo.maxUses !== null) {
        const bumped = await tx.promoCode.updateMany({
          where: { id: promo.id, usedCount: { lt: promo.maxUses } },
          data: { usedCount: { increment: 1 } },
        });
        if (bumped.count === 0) {
          throw new ApiError(409, "PROMO_EXHAUSTED", "This promo code has reached its usage limit.");
        }
      } else {
        await tx.promoCode.update({ where: { id: promo.id }, data: { usedCount: { increment: 1 } } });
      }
      const created = await tx.promoRedemption.create({
        data: {
          promoCodeId: promo.id,
          userId: user.id,
          orderId: input.orderId ?? null,
          amountAmd: promo.discountType === "FIXED_AMD" ? promo.discountValue : 0,
          deviceFingerprint: hashes.deviceFingerprint ?? null,
          cardHash: hashes.cardHash ?? null,
        },
      });
      if (promo.maxUsesPerUser !== null) {
        await tx.promoClaimLedger.create({
          data: {
            promoCodeId: promo.id,
            promoRedemptionId: created.id,
            userId: user.id,
            phoneHash: hashes.phoneHash ?? null,
            deviceHash: hashes.installHash ?? null,
          },
        });
      }
      return created;
    });
    return { redemption };
  });

  app.patch("/:bannerId/active", { preHandler: app.authenticate }, async (request) => {
    requireAdmin(request.user.roles);
    const { bannerId } = z.object({
      bannerId: z.string().min(1).max(128),
    }).strict().parse(request.params);
    const input = z.object({ isActive: z.boolean() }).strict().parse(request.body);
    const result = await prisma.campaignBanner.updateMany({
      where: { id: bannerId },
      data: { isActive: input.isActive },
    });
    if (result.count !== 1) {
      throw new ApiError(404, "CAMPAIGN_NOT_FOUND", "Campaign banner not found.");
    }
    return {
      banner: await prisma.campaignBanner.findUniqueOrThrow({
        where: { id: bannerId },
      }),
    };
  });
}
