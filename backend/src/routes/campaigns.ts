import { CampaignEventPreset, Role } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";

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
    return { banners: await listActiveCampaignBanners(query.audience, query.locale) };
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
