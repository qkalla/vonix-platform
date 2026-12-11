import { Prisma, Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { getRoadRouteMetrics } from "../dispatchService.js";
import { recordAdminAudit } from "../audit.js";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import {
  DELIVERY_VERTICALS,
  calculateMerchantDeliveryPrice,
  deliveryPricingRulePatchSchema,
  deliveryPricingRuleSchema,
  deliveryZonePatchSchema,
  deliveryZoneSchema,
  getDefaultDeliveryPricingRule,
} from "../merchantDeliveryPricing.js";
import { ALL_STAFF_ROLES, assertStaffAccess } from "../staffAccess.js";
import { generateTotpSecret, totpAuthUri, verifyTotp } from "../totp.js";
import { adjustVonixCoins } from "../vonixCoins.js";
import {
  PARTICLE_STYLES,
  ensureCelebrationSeeds,
} from "../celebrations.js";
import {
  aiGenerateSchema,
  CAMPAIGN_PLACEMENTS,
  generateCampaignCreative,
} from "../campaignAi.js";
import {
  campaignWindowSchema,
  localizedCampaignCopy,
} from "../campaignValidation.js";

const STAFF_ONLY = ALL_STAFF_ROLES;
const WRITE_ADMIN = [Role.SUPER_ADMIN, Role.ADMIN] as const;
const DELIVERY_PRICING_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.GROWTH_PRICING,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
] as const;
const HR_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.OFFICE_MANAGER,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
] as const;
const MARKETING_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.MARKETING_MANAGER,
  Role.MARKETING_PROMO_MANAGER,
  Role.GROWTH_PRICING,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
] as const;
const BONUS_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.MARKETING_MANAGER,
  Role.GROWTH_PRICING,
  Role.FINANCE_MANAGER,
  Role.FINANCE_OPS,
  Role.FINANCE_ACCOUNTANT,
  Role.SUPPORT_AGENT,
] as const;

function requireRoles(request: FastifyRequest, roles: readonly Role[]): void {
  const userRoles = request.user?.roles ?? [];
  if (!userRoles.some((r) => roles.includes(r))) {
    throw new ApiError(403, "FORBIDDEN", "Insufficient staff role.");
  }
}


const SEGMENTS = ["ALL", "NEW_USERS", "INACTIVE_14D", "RIDERS", "FOOD_CUSTOMERS"] as const;

const celebrationSchema = z.object({
  key: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(120),
  nameHy: z.string().max(120).nullable().optional(),
  nameRu: z.string().max(120).nullable().optional(),
  nameFr: z.string().max(120).nullable().optional(),
  greetingEn: z.string().max(300).nullable().optional(),
  greetingHy: z.string().max(300).nullable().optional(),
  greetingRu: z.string().max(300).nullable().optional(),
  greetingFr: z.string().max(300).nullable().optional(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  recursAnnually: z.boolean().optional(),
  particleStyle: z.enum(PARTICLE_STYLES).nullable().optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  isActive: z.boolean().optional(),
  priority: z.number().int().min(0).max(100).optional(),
}).strict();

const officeSchema = z.object({
  name: z.string().trim().min(2).max(160),
  nameHy: z.string().max(160).nullable().optional(),
  nameRu: z.string().max(160).nullable().optional(),
  nameFr: z.string().max(160).nullable().optional(),
  city: z.string().max(120).nullable().optional(),
  district: z.string().max(120).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  workingHours: z.string().max(200).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  allowedCidrs: z.array(z.string().trim().min(1).max(64)).max(100).optional(),
  isActive: z.boolean().optional(),
}).strict();

const workerUpdateSchema = z.object({
  officeId: z.string().max(64).nullable().optional(),
  employeeCode: z.string().trim().min(2).max(40).nullable().optional(),
  jobTitle: z.string().max(120).nullable().optional(),
  employmentStatus: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  allowedCidrs: z.array(z.string().trim().min(1).max(64)).max(100).optional(),
}).strict();

const announcementBaseSchema = z.object({
  type: z.enum(["POPUP", "BANNER", "PUSH"]),
  placement: z.enum(CAMPAIGN_PLACEMENTS).nullable().optional(),
  service: z.enum(["ALL", "RIDE", "MOPED", "CARGO", "DELIVERY", "RESTAURANT", "GROCERY", "PHARMACY", "SHOP", "BEAUTY"]).nullable().optional(),
  merchantId: z.string().trim().min(4).max(64).nullable().optional(),
  targetZoneId: z.string().cuid().nullable().optional(),
  bannerImageUrl: z.string().trim().min(8).max(400_000).nullable().optional(),
  themeStyle: z.record(z.string(), z.unknown()).nullable().optional(),
  titleEn: z.string().trim().min(2).max(200),
  titleHy: z.string().max(200).nullable().optional(),
  titleRu: z.string().max(200).nullable().optional(),
  titleFr: z.string().max(200).nullable().optional(),
  bodyEn: z.string().trim().min(2).max(2000),
  bodyHy: z.string().max(2000).nullable().optional(),
  bodyRu: z.string().max(2000).nullable().optional(),
  bodyFr: z.string().max(2000).nullable().optional(),
  imageUrl: z.url().max(1000).nullable().optional(),
  badgeText: z.string().trim().max(50).nullable().optional(),
  promoCode: z.string().trim().max(40).nullable().optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  ctaLabel: z.string().max(80).nullable().optional(),
  ctaRoute: z.string().max(200).nullable().optional(),
  segment: z.enum(SEGMENTS).optional(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().nullable().optional(),
  frequencyCap: z.number().int().min(1).max(100).optional(),
  priority: z.number().int().min(0).max(100).optional(),
  /** Ordered promo card slot (1..3) for FOOD_HEADER / MARKET_HEADER rails. */
  slot: z.number().int().min(1).max(3).nullable().optional(),
  isActive: z.boolean().optional(),
}).strict();

/**
 * Zod v4 forbids `.partial()` on an object schema that carries refinements.
 * The update/stop PATCH routes only need a partial shape, so the refinement is
 * attached to the full create schema while `announcementBaseSchema` stays a
 * refinement-free object that can safely be `.partial()`-derived.
 */
const announcementSchema = announcementBaseSchema.superRefine((value, context) => {
  if (!value.isActive) return;
  if (!value.bannerImageUrl && !value.imageUrl) {
    context.addIssue({
      code: "custom",
      path: ["bannerImageUrl"],
      message: "Live campaigns require a banner image.",
    });
  }
  if (!value.ctaRoute || !/^\/(?:store\/|services\/|ride-selection|moped|cargo|checkout)/.test(value.ctaRoute)) {
    context.addIssue({
      code: "custom",
      path: ["ctaRoute"],
      message: "Live campaigns require a valid app CTA route.",
    });
  }
  if (
    (value.placement === "FOOD_HEADER" || value.placement === "MARKET_HEADER") &&
    (value.slot == null)
  ) {
    context.addIssue({
      code: "custom",
      path: ["slot"],
      message: "Header promo cards must occupy slot 1, 2 or 3.",
    });
  }
  if (
    value.placement === "SPONSORED_FOOD_TOP" ||
    value.placement === "SPONSORED_MARKET_TOP"
  ) {
    if (!value.merchantId) {
      context.addIssue({
        code: "custom",
        path: ["merchantId"],
        message: "Sponsored placements require an existing merchant.",
      });
    }
  }
});
const legalSchema = z.object({
  kind: z.enum(["TERMS", "PRIVACY"]),
  locale: z.enum(["en", "hy", "ru", "fr"]).default("en"),
  title: z.string().trim().min(2).max(200),
  body: z.string().trim().min(10).max(200_000),
  requiresReconsent: z.boolean().optional(),
}).strict();

const bonusSchema = z.object({
  userId: z.string().trim().min(4).max(64),
  amount: z.number().int().min(1).max(1_000_000),
  direction: z.enum(["GRANT", "DEDUCT"]),
  reason: z.string().trim().min(3).max(300),
}).strict();

export async function adminEnterpriseOpsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  /* ================= Commerce delivery zones & distance pricing ================= */

  app.get("/delivery-zones", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const zones = await prisma.deliveryZone.findMany({
      orderBy: [{ priority: "desc" }, { updatedAt: "desc" }],
      take: 250,
    });
    return {
      zones: zones.map((zone) => ({
        ...zone,
        includedKm: Number(zone.includedKm),
        surgeMultiplier: Number(zone.surgeMultiplier),
        maxDeliveryKm: Number(zone.maxDeliveryKm),
      })),
    };
  });

  app.post("/delivery-zones", async (request, reply) => {
    requireRoles(request, DELIVERY_PRICING_WRITE);
    const input = deliveryZoneSchema.parse(request.body ?? {});
    const zone = await prisma.deliveryZone.create({
      data: {
        ...input,
        includedKm: new Prisma.Decimal(input.includedKm),
        surgeMultiplier: new Prisma.Decimal(input.surgeMultiplier),
        maxDeliveryKm: new Prisma.Decimal(input.maxDeliveryKm),
        isActive: input.isActive ?? true,
        priority: input.priority ?? 0,
      },
    });
    await recordAdminAudit(request, {
      action: "delivery-zone.create",
      entityType: "DeliveryZone",
      entityId: zone.id,
      metadata: { name: zone.name, serviceTypes: zone.serviceTypes },
    });
    return reply.code(201).send({
      zone: {
        ...zone,
        includedKm: Number(zone.includedKm),
        surgeMultiplier: Number(zone.surgeMultiplier),
        maxDeliveryKm: Number(zone.maxDeliveryKm),
      },
    });
  });

  app.patch("/delivery-zones/:id", async (request) => {
    requireRoles(request, DELIVERY_PRICING_WRITE);
    const { id } = z.object({ id: z.string().trim().min(8).max(64) }).parse(request.params);
    const patch = deliveryZonePatchSchema.parse(request.body ?? {});
    const existing = await prisma.deliveryZone.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "DELIVERY_ZONE_NOT_FOUND", "Delivery zone not found.");
    const zone = await prisma.deliveryZone.update({
      where: { id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.polygon !== undefined ? { polygon: patch.polygon } : {}),
        ...(patch.serviceTypes !== undefined ? { serviceTypes: patch.serviceTypes } : {}),
        ...(patch.baseFeeAmd !== undefined ? { baseFeeAmd: patch.baseFeeAmd } : {}),
        ...(patch.includedKm !== undefined
          ? { includedKm: new Prisma.Decimal(patch.includedKm) }
          : {}),
        ...(patch.perKmAmd !== undefined ? { perKmAmd: patch.perKmAmd } : {}),
        ...(patch.minOrderAmd !== undefined ? { minOrderAmd: patch.minOrderAmd } : {}),
        ...(patch.freeDeliveryThresholdAmd !== undefined
          ? { freeDeliveryThresholdAmd: patch.freeDeliveryThresholdAmd }
          : {}),
        ...(patch.surgeMultiplier !== undefined
          ? { surgeMultiplier: new Prisma.Decimal(patch.surgeMultiplier) }
          : {}),
        ...(patch.maxDeliveryKm !== undefined
          ? { maxDeliveryKm: new Prisma.Decimal(patch.maxDeliveryKm) }
          : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      },
    });
    await recordAdminAudit(request, {
      action: "delivery-zone.update",
      entityType: "DeliveryZone",
      entityId: zone.id,
      metadata: { changed: Object.keys(patch) },
    });
    return {
      zone: {
        ...zone,
        includedKm: Number(zone.includedKm),
        surgeMultiplier: Number(zone.surgeMultiplier),
        maxDeliveryKm: Number(zone.maxDeliveryKm),
      },
    };
  });

  app.delete("/delivery-zones/:id", async (request) => {
    requireRoles(request, DELIVERY_PRICING_WRITE);
    const { id } = z.object({ id: z.string().trim().min(8).max(64) }).parse(request.params);
    const existing = await prisma.deliveryZone.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, "DELIVERY_ZONE_NOT_FOUND", "Delivery zone not found.");
    await prisma.deliveryZone.delete({ where: { id } });
    await recordAdminAudit(request, {
      action: "delivery-zone.delete",
      entityType: "DeliveryZone",
      entityId: id,
    });
    return { ok: true };
  });

  app.get("/delivery-zones/default-rule", async (request) => {
    requireRoles(request, STAFF_ONLY);
    return { rule: await getDefaultDeliveryPricingRule(prisma) };
  });

  app.patch("/delivery-zones/default-rule", async (request) => {
    requireRoles(request, DELIVERY_PRICING_WRITE);
    const patch = deliveryPricingRulePatchSchema.parse(request.body ?? {});
    const current = await getDefaultDeliveryPricingRule(prisma);
    const next = deliveryPricingRuleSchema.parse({ ...current, ...patch });
    const rule = await prisma.deliveryPricingRule.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        ...next,
        includedKm: new Prisma.Decimal(next.includedKm),
        surgeMultiplier: new Prisma.Decimal(next.surgeMultiplier),
        maxDeliveryKm: new Prisma.Decimal(next.maxDeliveryKm),
      },
      update: {
        ...next,
        includedKm: new Prisma.Decimal(next.includedKm),
        surgeMultiplier: new Prisma.Decimal(next.surgeMultiplier),
        maxDeliveryKm: new Prisma.Decimal(next.maxDeliveryKm),
      },
    });
    await recordAdminAudit(request, {
      action: "delivery-pricing.default-rule.update",
      entityType: "DeliveryPricingRule",
      entityId: "default",
      metadata: { changed: Object.keys(patch) },
    });
    return {
      rule: {
        baseFeeAmd: rule.baseFeeAmd,
        includedKm: Number(rule.includedKm),
        perKmAmd: rule.perKmAmd,
        minOrderAmd: rule.minOrderAmd,
        freeDeliveryThresholdAmd: rule.freeDeliveryThresholdAmd,
        surgeMultiplier: Number(rule.surgeMultiplier),
        maxDeliveryKm: Number(rule.maxDeliveryKm),
      },
    };
  });

  app.post("/delivery-zones/quote-preview", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const input = z.object({
      vertical: z.enum(DELIVERY_VERTICALS),
      store: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict(),
      customer: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).strict(),
      subtotalAmd: z.number().int().min(0).max(10_000_000),
    }).strict().parse(request.body ?? {});
    const route = await getRoadRouteMetrics(input.store, input.customer);
    const quote = await calculateMerchantDeliveryPrice(prisma, {
      vertical: input.vertical,
      store: input.store,
      customer: input.customer,
      distanceKm: route.distanceMeters / 1000,
      subtotalAmd: input.subtotalAmd,
      merchant: {
        deliveryFeeOverrideAmd: null,
        deliveryFreeThresholdAmd: null,
        deliveryPromoFeeAmd: null,
      },
    });
    return { ...quote, distanceKm: Number(quote.distanceKm.toFixed(2)) };
  });

  /* ================= Celebrations & Holiday Engine ================= */

  app.get("/celebrations", async (request) => {
    requireRoles(request, STAFF_ONLY);
    await ensureCelebrationSeeds();
    const rows = await prisma.celebrationCampaign.findMany({
      orderBy: [{ priority: "desc" }, { startsAt: "asc" }],
    });
    return { celebrations: rows };
  });

  app.post("/celebrations", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const input = celebrationSchema.parse(request.body ?? {});
    if (new Date(input.startsAt) >= new Date(input.endsAt)) {
      throw new ApiError(400, "INVALID_RANGE", "endsAt must be after startsAt.");
    }
    const campaignData = {
      name: input.name,
      nameHy: input.nameHy ?? null,
      nameRu: input.nameRu ?? null,
      nameFr: input.nameFr ?? null,
      greetingEn: input.greetingEn ?? null,
      greetingHy: input.greetingHy ?? null,
      greetingRu: input.greetingRu ?? null,
      greetingFr: input.greetingFr ?? null,
      startsAt: new Date(input.startsAt),
      endsAt: new Date(input.endsAt),
      recursAnnually: input.recursAnnually ?? false,
      particleStyle: input.particleStyle ?? null,
      accentColor: input.accentColor ?? null,
      isActive: input.isActive ?? true,
      priority: input.priority ?? 0,
    };
    const row = await prisma.celebrationCampaign.upsert({
      where: { key: input.key },
      update: campaignData,
      create: { key: input.key, ...campaignData },
    });
    await recordAdminAudit(request, {
      action: "celebration.upsert",
      entityType: "CelebrationCampaign",
      entityId: row.key,
      metadata: { key: row.key },
    });
    return { celebration: row };
  });

  app.patch("/celebrations/:key", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const { key } = z.object({ key: z.string().min(2).max(40) }).parse(request.params);
    const patch = celebrationSchema.partial().omit({ key: true }).parse(request.body ?? {});
    const data: Prisma.CelebrationCampaignUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.nameHy !== undefined) data.nameHy = patch.nameHy;
    if (patch.nameRu !== undefined) data.nameRu = patch.nameRu;
    if (patch.nameFr !== undefined) data.nameFr = patch.nameFr;
    if (patch.greetingEn !== undefined) data.greetingEn = patch.greetingEn;
    if (patch.greetingHy !== undefined) data.greetingHy = patch.greetingHy;
    if (patch.greetingRu !== undefined) data.greetingRu = patch.greetingRu;
    if (patch.greetingFr !== undefined) data.greetingFr = patch.greetingFr;
    if (patch.startsAt !== undefined) data.startsAt = new Date(patch.startsAt);
    if (patch.endsAt !== undefined) data.endsAt = new Date(patch.endsAt);
    if (patch.recursAnnually !== undefined) data.recursAnnually = patch.recursAnnually;
    if (patch.particleStyle !== undefined) data.particleStyle = patch.particleStyle;
    if (patch.accentColor !== undefined) data.accentColor = patch.accentColor;
    if (patch.isActive !== undefined) data.isActive = patch.isActive;
    if (patch.priority !== undefined) data.priority = patch.priority;
    const row = await prisma.celebrationCampaign.update({ where: { key }, data });
    await recordAdminAudit(request, {
      action: "celebration.update",
      entityType: "CelebrationCampaign",
      entityId: key,
      metadata: { changed: Object.keys(patch) },
    });
    return { celebration: row };
  });

  app.delete("/celebrations/:key", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const { key } = z.object({ key: z.string().min(2).max(40) }).parse(request.params);
    await prisma.celebrationCampaign.delete({ where: { key } });
    await recordAdminAudit(request, {
      action: "celebration.delete",
      entityType: "CelebrationCampaign",
      entityId: key,
    });
    return { ok: true };
  });

  /* ================= Offices ================= */

  app.get("/offices", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const offices = await prisma.office.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { staff: true } } },
    });
    return { offices };
  });

  app.post("/offices", async (request) => {
    requireRoles(request, HR_WRITE);
    const input = officeSchema.parse(request.body ?? {});
    const office = await prisma.office.create({
      data: {
        name: input.name,
        nameHy: input.nameHy ?? null,
        nameRu: input.nameRu ?? null,
        nameFr: input.nameFr ?? null,
        city: input.city ?? null,
        district: input.district ?? null,
        address: input.address ?? null,
        workingHours: input.workingHours ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        phone: input.phone ?? null,
        allowedCidrs: input.allowedCidrs ?? [],
        isActive: input.isActive ?? true,
      },
    });
    await recordAdminAudit(request, {
      action: "office.create",
      entityType: "Office",
      entityId: office.id,
      metadata: { name: office.name },
    });
    return { office };
  });

  app.patch("/offices/:id", async (request) => {
    requireRoles(request, HR_WRITE);
    const { id } = z.object({ id: z.string().min(4).max(64) }).parse(request.params);
    const patch = officeSchema.partial().parse(request.body ?? {});
    const data: Prisma.OfficeUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.nameHy !== undefined) data.nameHy = patch.nameHy;
    if (patch.nameRu !== undefined) data.nameRu = patch.nameRu;
    if (patch.nameFr !== undefined) data.nameFr = patch.nameFr;
    if (patch.city !== undefined) data.city = patch.city;
    if (patch.district !== undefined) data.district = patch.district;
    if (patch.address !== undefined) data.address = patch.address;
    if (patch.workingHours !== undefined) data.workingHours = patch.workingHours;
    if (patch.latitude !== undefined) data.latitude = patch.latitude;
    if (patch.longitude !== undefined) data.longitude = patch.longitude;
    if (patch.phone !== undefined) data.phone = patch.phone;
    if (patch.allowedCidrs !== undefined) data.allowedCidrs = patch.allowedCidrs;
    if (patch.isActive !== undefined) data.isActive = patch.isActive;
    const office = await prisma.office.update({ where: { id }, data });
    await recordAdminAudit(request, {
      action: "office.update",
      entityType: "Office",
      entityId: id,
      metadata: { changed: Object.keys(patch) },
    });
    return { office };
  });

  /* ================= Workers / Staff ================= */

  app.get("/workers", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const staff = await prisma.staffProfile.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            roles: true,
            suspendedAt: true,
          },
        },
        office: { select: { id: true, name: true } },
      },
    });
    return { workers: staff };
  });

  app.post("/workers", async (request) => {
    requireRoles(request, HR_WRITE);
    const input = z
      .object({
        userId: z.string().min(4).max(64),
        officeId: z.string().max(64).nullable().optional(),
        employeeCode: z.string().trim().min(2).max(40).nullable().optional(),
        jobTitle: z.string().max(120).nullable().optional(),
        roles: z.array(z.nativeEnum(Role)).min(1).max(10).optional(),
      })
      .strict()
      .parse(request.body ?? {});
    const user = await prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (input.roles) {
      const nonStaff = input.roles.filter((r) => !ALL_STAFF_ROLES.includes(r));
      if (nonStaff.length > 0) {
        throw new ApiError(400, "INVALID_ROLES", "Only staff roles can be assigned here.");
      }
      // Anti-escalation: only a SUPER_ADMIN may grant the SUPER_ADMIN role.
      if (
        input.roles.includes(Role.SUPER_ADMIN) &&
        !request.user?.roles?.includes(Role.SUPER_ADMIN)
      ) {
        throw new ApiError(403, "FORBIDDEN", "Only a SUPER_ADMIN can grant SUPER_ADMIN.");
      }
      await prisma.user.update({ where: { id: user.id }, data: { roles: input.roles } });
    }
    const staff = await prisma.staffProfile.upsert({
      where: { userId: user.id },
      update: {
        ...(input.officeId !== undefined ? { officeId: input.officeId } : {}),
        ...(input.employeeCode !== undefined ? { employeeCode: input.employeeCode } : {}),
        ...(input.jobTitle !== undefined ? { jobTitle: input.jobTitle } : {}),
      },
      create: {
        userId: user.id,
        officeId: input.officeId ?? null,
        employeeCode: input.employeeCode ?? null,
        jobTitle: input.jobTitle ?? null,
      },
    });
    await recordAdminAudit(request, {
      action: "worker.assign",
      entityType: "StaffProfile",
      entityId: user.id,
      metadata: { roles: input.roles ?? null },
    });
    return { worker: staff };
  });

  app.get("/workers/:userId/detail", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
    const staff = await prisma.staffProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            roles: true,
            suspendedAt: true,
            accountId: true,
          },
        },
        office: { select: { id: true, name: true } },
      },
    });
    if (!staff) throw new ApiError(404, "NOT_FOUND", "No staff profile for this user.");
    const [openTickets, auditRows, manager] = await Promise.all([
      prisma.supportTicket.count({
        where: {
          assignedStaffId: staff.id,
          status: { in: ["OPEN", "IN_PROGRESS"] },
        },
      }),
      prisma.auditLog.findMany({
        where: { actorId: userId },
        orderBy: { createdAt: "desc" },
        take: 15,
        select: {
          action: true,
          entityType: true,
          entityId: true,
          createdAt: true,
          ip: true,
        },
      }),
      staff.officeId
        ? prisma.staffProfile.findFirst({
            where: {
              officeId: staff.officeId,
              employmentStatus: "ACTIVE",
              user: { roles: { has: Role.OFFICE_MANAGER } },
            },
            include: {
              user: { select: { firstName: true, lastName: true, email: true } },
            },
          })
        : prisma.staffProfile.findFirst({
            where: {
              employmentStatus: "ACTIVE",
              user: { roles: { has: Role.SUPER_ADMIN } },
            },
            include: {
              user: { select: { firstName: true, lastName: true, email: true } },
            },
          }),
    ]);
    return {
      worker: staff,
      reportingManager: manager?.user
        ? {
            name: `${manager.user.firstName} ${manager.user.lastName}`.trim(),
            email: manager.user.email,
            jobTitle: manager.jobTitle,
          }
        : null,
      openTickets,
      recentActions: auditRows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  });

  app.patch("/workers/:userId", async (request) => {
    requireRoles(request, HR_WRITE);
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
    const patch = workerUpdateSchema.parse(request.body ?? {});
    const staff = await prisma.staffProfile.findUnique({ where: { userId } });
    if (!staff) throw new ApiError(404, "NOT_FOUND", "No staff profile for this user.");
    const updated = await prisma.staffProfile.update({
      where: { userId },
      data: {
        ...(patch.officeId !== undefined ? { officeId: patch.officeId } : {}),
        ...(patch.employeeCode !== undefined ? { employeeCode: patch.employeeCode } : {}),
        ...(patch.jobTitle !== undefined ? { jobTitle: patch.jobTitle } : {}),
        ...(patch.employmentStatus !== undefined
          ? { employmentStatus: patch.employmentStatus }
          : {}),
        ...(patch.allowedCidrs !== undefined ? { allowedCidrs: patch.allowedCidrs } : {}),
      },
      include: {
        user: {
          select: { id: true, email: true, firstName: true, lastName: true, roles: true },
        },
        office: true,
      },
    });
    await recordAdminAudit(request, {
      action: "worker.update",
      entityType: "StaffProfile",
      entityId: userId,
      metadata: { changed: Object.keys(patch) },
    });
    return { worker: updated };
  });

  app.post("/workers/:userId/2fa/setup", async (request) => {
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
    const isSelf = userId === request.user?.sub;
    requireRoles(request, isSelf ? STAFF_ONLY : HR_WRITE);
    const staff = await prisma.staffProfile.findUnique({
      where: { userId },
      include: { user: { select: { email: true } } },
    });
    if (!staff) throw new ApiError(404, "NOT_FOUND", "No staff profile for this user.");
    if (staff.totpEnabled) {
      throw new ApiError(409, "ALREADY_ENABLED", "2FA is already enabled for this worker.");
    }
    const secret = generateTotpSecret();
    await prisma.staffProfile.update({
      where: { userId },
      data: { totpSecret: secret, totpEnabled: false },
    });
    return {
      secret,
      otpauthUrl: totpAuthUri(secret, staff.user.email ?? userId),
    };
  });

  app.post("/workers/:userId/2fa/confirm", async (request) => {
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
    const isSelf = userId === request.user?.sub;
    requireRoles(request, isSelf ? STAFF_ONLY : HR_WRITE);
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(request.body ?? {});
    const staff = await prisma.staffProfile.findUnique({ where: { userId } });
    if (!staff?.totpSecret) {
      throw new ApiError(400, "NO_PENDING_2FA", "Run 2FA setup first.");
    }
    if (!verifyTotp(staff.totpSecret, code)) {
      throw new ApiError(400, "INVALID_CODE", "The authentication code is invalid.");
    }
    await prisma.staffProfile.update({ where: { userId }, data: { totpEnabled: true } });
    await recordAdminAudit(request, {
      action: "worker.2fa.enable",
      entityType: "StaffProfile",
      entityId: userId,
    });
    return { enabled: true };
  });

  app.post("/workers/:userId/2fa/disable", async (request) => {
    requireRoles(request, [Role.SUPER_ADMIN]);
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(request.body ?? {});
    const staff = await prisma.staffProfile.findUnique({ where: { userId } });
    if (!staff?.totpSecret || !staff.totpEnabled) {
      throw new ApiError(400, "NOT_ENABLED", "2FA is not enabled for this worker.");
    }
    if (!verifyTotp(staff.totpSecret, code)) {
      throw new ApiError(400, "INVALID_CODE", "The authentication code is invalid.");
    }
    await prisma.staffProfile.update({
      where: { userId },
      data: { totpEnabled: false, totpSecret: null },
    });
    await recordAdminAudit(request, {
      action: "worker.2fa.disable",
      entityType: "StaffProfile",
      entityId: userId,
    });
    return { enabled: false };
  });

  /* ================= Announcements & Popups ================= */

  app.get("/announcements", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const rows = await prisma.announcement.findMany({
      orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
      take: 200,
      include: {
        merchant: { select: { id: true, businessName: true, slug: true, category: true } },
      },
    });
    return { announcements: rows };
  });

  /** $0 AI campaign generator — localized copy + SVG banner creative. */
  app.post("/announcements/ai-generate", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const input = aiGenerateSchema.parse(request.body ?? {});
    let merchantName: string | null = input.merchantName ?? null;
    if (input.merchantId) {
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id: input.merchantId },
        select: { businessName: true },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
      }
      merchantName = merchant.businessName;
    }
    const creative = await generateCampaignCreative(input, merchantName);
    return { creative };
  });

  app.post("/announcements", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const input = announcementSchema.parse(request.body ?? {});
    campaignWindowSchema.parse({
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    const copy = localizedCampaignCopy(input);
    if (input.merchantId) {
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id: input.merchantId },
        select: { id: true },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
      }
    }
    if (input.targetZoneId) {
      const zone = await prisma.deliveryZone.findUnique({
        where: { id: input.targetZoneId },
        select: { id: true, isActive: true },
      });
      if (!zone || !zone.isActive) {
        throw new ApiError(400, "INVALID_TARGET_ZONE", "Select an active delivery zone.");
      }
    }
    const row = await prisma.announcement.create({
      data: {
        type: input.type,
        placement: input.placement ?? null,
        service: input.service ?? null,
        targetZoneId: input.targetZoneId ?? null,
        merchantId: input.merchantId ?? null,
        bannerImageUrl: input.bannerImageUrl ?? null,
        ...(input.themeStyle != null
          ? { themeStyle: input.themeStyle as Prisma.InputJsonValue }
          : {}),
        ...copy,
        imageUrl: input.imageUrl ?? null,
        badgeText: input.badgeText ?? null,
        promoCode: input.promoCode ?? null,
        accentColor: input.accentColor ?? null,
        ctaLabel: input.ctaLabel ?? null,
        ctaRoute: input.ctaRoute ?? null,
        segment: input.segment ?? "ALL",
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        frequencyCap: input.frequencyCap ?? 3,
        priority: input.priority ?? 0,
        ...(input.slot != null ? { slot: input.slot } : {}),
        isActive: input.isActive ?? true,
        createdById: request.user.sub,
        updatedById: request.user.sub,
      },
    });
    await recordAdminAudit(request, {
      action: "announcement.create",
      entityType: "Announcement",
      entityId: row.id,
      metadata: { type: row.type, segment: row.segment },
    });
    return { announcement: row };
  });

  app.patch("/announcements/:id", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const { id } = z.object({ id: z.string().min(4).max(64) }).parse(request.params);
    const patch = announcementBaseSchema.partial().parse(request.body ?? {});
    const data: Prisma.AnnouncementUpdateInput = {};
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.placement !== undefined) data.placement = patch.placement;
    if (patch.service !== undefined) data.service = patch.service;
    if (patch.merchantId !== undefined) {
      if (patch.merchantId) {
        const merchant = await prisma.merchantProfile.findUnique({
          where: { id: patch.merchantId },
          select: { id: true },
        });
        if (!merchant) {
          throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
        }
      }
      data.merchant = patch.merchantId
        ? { connect: { id: patch.merchantId } }
        : { disconnect: true };
    }
    if (patch.targetZoneId !== undefined) {
      if (patch.targetZoneId) {
        const zone = await prisma.deliveryZone.findUnique({
          where: { id: patch.targetZoneId },
          select: { id: true, isActive: true },
        });
        if (!zone || !zone.isActive) {
          throw new ApiError(400, "INVALID_TARGET_ZONE", "Select an active delivery zone.");
        }
        data.targetZone = { connect: { id: patch.targetZoneId } };
      } else {
        data.targetZone = { disconnect: true };
      }
    }
    if (patch.bannerImageUrl !== undefined) data.bannerImageUrl = patch.bannerImageUrl;
    if (patch.themeStyle !== undefined) {
      data.themeStyle = patch.themeStyle as Prisma.InputJsonValue;
    }
    const copyFields = [
      patch.titleEn, patch.titleHy, patch.titleRu, patch.titleFr,
      patch.bodyEn, patch.bodyHy, patch.bodyRu, patch.bodyFr,
    ];
    const windowChanged = patch.startsAt !== undefined || patch.endsAt !== undefined;
    if (copyFields.some((value) => value !== undefined) || windowChanged) {
      const current = await prisma.announcement.findUnique({
        where: { id },
        select: {
          titleEn: true, titleHy: true, titleRu: true, titleFr: true,
          bodyEn: true, bodyHy: true, bodyRu: true, bodyFr: true,
          startsAt: true, endsAt: true,
        },
      });
      if (!current) {
        throw new ApiError(404, "ANNOUNCEMENT_NOT_FOUND", "Announcement not found.");
      }
      if (windowChanged) {
        campaignWindowSchema.parse({
          startsAt: patch.startsAt ?? current.startsAt.toISOString(),
          endsAt: patch.endsAt !== undefined
            ? patch.endsAt
            : current.endsAt?.toISOString() ?? null,
        });
      }
      if (copyFields.some((value) => value !== undefined)) {
        Object.assign(data, localizedCampaignCopy({
          titleEn: patch.titleEn ?? current.titleEn,
          titleHy: patch.titleHy ?? current.titleHy,
          titleRu: patch.titleRu ?? current.titleRu,
          titleFr: patch.titleFr ?? current.titleFr,
          bodyEn: patch.bodyEn ?? current.bodyEn,
          bodyHy: patch.bodyHy ?? current.bodyHy,
          bodyRu: patch.bodyRu ?? current.bodyRu,
          bodyFr: patch.bodyFr ?? current.bodyFr,
        }));
      }
    }
    if (patch.imageUrl !== undefined) data.imageUrl = patch.imageUrl;
    if (patch.badgeText !== undefined) data.badgeText = patch.badgeText;
    if (patch.promoCode !== undefined) data.promoCode = patch.promoCode;
    if (patch.accentColor !== undefined) data.accentColor = patch.accentColor;
    if (patch.ctaLabel !== undefined) data.ctaLabel = patch.ctaLabel;
    if (patch.ctaRoute !== undefined) data.ctaRoute = patch.ctaRoute;
    if (patch.segment !== undefined) data.segment = patch.segment;
    if (patch.startsAt !== undefined) data.startsAt = new Date(patch.startsAt);
    if (patch.endsAt !== undefined) {
      data.endsAt = patch.endsAt ? new Date(patch.endsAt) : null;
    }
    if (patch.frequencyCap !== undefined) data.frequencyCap = patch.frequencyCap;
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.slot !== undefined) data.slot = patch.slot;
    if (patch.isActive !== undefined) data.isActive = patch.isActive;
    data.updatedById = request.user.sub;
    const row = await prisma.announcement.update({ where: { id }, data });
    await recordAdminAudit(request, {
      action: "announcement.update",
      entityType: "Announcement",
      entityId: id,
      metadata: { changed: Object.keys(patch) },
    });
    return { announcement: row };
  });

  app.get("/promotions", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const now = new Date();
    const campaigns = await prisma.announcement.findMany({
      orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
      take: 200,
      include: {
        merchant: { select: { id: true, businessName: true, category: true } },
      },
    });
    const actorIds = [
      ...new Set(
        campaigns.flatMap((campaign) =>
          [campaign.createdById, campaign.updatedById].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ),
    ];
    const actors = actorIds.length
      ? await prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, firstName: true, lastName: true, email: true },
        })
      : [];
    const actorsById = new Map(actors.map((actor) => [actor.id, actor]));
    return {
      campaigns: campaigns.map((campaign) => ({
        ...campaign,
        state: !campaign.isActive
          ? "PAUSED"
          : campaign.startsAt > now
            ? "SCHEDULED"
            : campaign.endsAt && campaign.endsAt <= now
              ? "EXPIRED"
              : "LIVE",
        createdBy: campaign.createdById
          ? actorsById.get(campaign.createdById) ?? null
          : null,
        updatedBy: campaign.updatedById
          ? actorsById.get(campaign.updatedById) ?? null
          : null,
      })),
    };
  });

  app.get("/promotions/merchants", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const merchants = await prisma.merchantProfile.findMany({
      where: { isVerified: true, acceptsOrders: true },
      orderBy: [{ businessName: "asc" }, { id: "asc" }],
      take: 200,
      select: {
        id: true,
        businessName: true,
        category: true,
        imageUrl: true,
        storeSettings: true,
      },
    });
    return {
      merchants: merchants.map(({ storeSettings, ...merchant }) => {
        const settings =
          storeSettings &&
          typeof storeSettings === "object" &&
          !Array.isArray(storeSettings)
            ? (storeSettings as Record<string, unknown>)
            : {};
        const coverImageUrl = settings.coverImageUrl;
        return {
          ...merchant,
          coverImageUrl:
            typeof coverImageUrl === "string" &&
            /^https:\/\//i.test(coverImageUrl)
              ? coverImageUrl
              : null,
        };
      }),
    };
  });

  app.post("/promotions", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const input = announcementSchema.parse(request.body ?? {});
    campaignWindowSchema.parse({
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    const copy = localizedCampaignCopy(input);
    if (input.merchantId) {
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id: input.merchantId },
        select: { id: true },
      });
      if (!merchant) {
        throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
      }
    }
    const row = await prisma.announcement.create({
      data: {
        type: input.type,
        placement: input.placement ?? null,
        service: input.service ?? null,
        merchantId: input.merchantId ?? null,
        bannerImageUrl: input.bannerImageUrl ?? null,
        ...(input.themeStyle != null
          ? { themeStyle: input.themeStyle as Prisma.InputJsonValue }
          : {}),
        ...copy,
        imageUrl: input.imageUrl ?? null,
        badgeText: input.badgeText ?? null,
        promoCode: input.promoCode ?? null,
        accentColor: input.accentColor ?? null,
        ctaLabel: input.ctaLabel ?? null,
        ctaRoute: input.ctaRoute ?? null,
        segment: input.segment ?? "ALL",
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        frequencyCap: input.frequencyCap ?? 3,
        priority: input.priority ?? 0,
        isActive: input.isActive ?? true,
        createdById: request.user.sub,
        updatedById: request.user.sub,
      },
    });
    await recordAdminAudit(request, {
      action: "promotion.create",
      entityType: "Announcement",
      entityId: row.id,
      metadata: {
        placement: row.placement,
        service: row.service,
        startsAt: row.startsAt.toISOString(),
      },
    });
    return { campaign: row };
  });

  app.patch("/promotions/:id", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const { id } = z.object({ id: z.string().min(4).max(64) }).parse(request.params);
    const patch = announcementBaseSchema.partial().parse(request.body ?? {});
    const data: Prisma.AnnouncementUpdateInput = { updatedById: request.user.sub };
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.placement !== undefined) data.placement = patch.placement;
    if (patch.service !== undefined) data.service = patch.service;
    if (patch.merchantId !== undefined) {
      if (patch.merchantId) {
        const merchant = await prisma.merchantProfile.findUnique({
          where: { id: patch.merchantId },
          select: { id: true },
        });
        if (!merchant) {
          throw new ApiError(404, "MERCHANT_NOT_FOUND", "Merchant not found.");
        }
      }
      data.merchant = patch.merchantId
        ? { connect: { id: patch.merchantId } }
        : { disconnect: true };
    }
    if (patch.bannerImageUrl !== undefined) data.bannerImageUrl = patch.bannerImageUrl;
    if (patch.themeStyle !== undefined) {
      data.themeStyle = patch.themeStyle as Prisma.InputJsonValue;
    }
    const copyFields = [
      patch.titleEn, patch.titleHy, patch.titleRu, patch.titleFr,
      patch.bodyEn, patch.bodyHy, patch.bodyRu, patch.bodyFr,
    ];
    const windowChanged = patch.startsAt !== undefined || patch.endsAt !== undefined;
    if (copyFields.some((value) => value !== undefined) || windowChanged) {
      const current = await prisma.announcement.findUnique({
        where: { id },
        select: {
          titleEn: true, titleHy: true, titleRu: true, titleFr: true,
          bodyEn: true, bodyHy: true, bodyRu: true, bodyFr: true,
          startsAt: true, endsAt: true,
        },
      });
      if (!current) {
        throw new ApiError(404, "PROMOTION_NOT_FOUND", "Promotion not found.");
      }
      if (windowChanged) {
        campaignWindowSchema.parse({
          startsAt: patch.startsAt ?? current.startsAt.toISOString(),
          endsAt: patch.endsAt !== undefined
            ? patch.endsAt
            : current.endsAt?.toISOString() ?? null,
        });
      }
      if (copyFields.some((value) => value !== undefined)) {
        Object.assign(data, localizedCampaignCopy({
          titleEn: patch.titleEn ?? current.titleEn,
          titleHy: patch.titleHy ?? current.titleHy,
          titleRu: patch.titleRu ?? current.titleRu,
          titleFr: patch.titleFr ?? current.titleFr,
          bodyEn: patch.bodyEn ?? current.bodyEn,
          bodyHy: patch.bodyHy ?? current.bodyHy,
          bodyRu: patch.bodyRu ?? current.bodyRu,
          bodyFr: patch.bodyFr ?? current.bodyFr,
        }));
      }
    }
    if (patch.imageUrl !== undefined) data.imageUrl = patch.imageUrl;
    if (patch.badgeText !== undefined) data.badgeText = patch.badgeText;
    if (patch.promoCode !== undefined) data.promoCode = patch.promoCode;
    if (patch.accentColor !== undefined) data.accentColor = patch.accentColor;
    if (patch.ctaLabel !== undefined) data.ctaLabel = patch.ctaLabel;
    if (patch.ctaRoute !== undefined) data.ctaRoute = patch.ctaRoute;
    if (patch.segment !== undefined) data.segment = patch.segment;
    if (patch.startsAt !== undefined) data.startsAt = new Date(patch.startsAt);
    if (patch.endsAt !== undefined) {
      data.endsAt = patch.endsAt ? new Date(patch.endsAt) : null;
    }
    if (patch.frequencyCap !== undefined) data.frequencyCap = patch.frequencyCap;
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.isActive !== undefined) data.isActive = patch.isActive;
    const row = await prisma.announcement.update({ where: { id }, data });
    await recordAdminAudit(request, {
      action: "promotion.update",
      entityType: "Announcement",
      entityId: id,
      metadata: { changed: Object.keys(patch) },
    });
    return { campaign: row };
  });

  app.delete("/promotions/:id", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const { id } = z.object({ id: z.string().min(4).max(64) }).parse(request.params);
    const existing = await prisma.announcement.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new ApiError(404, "PROMOTION_NOT_FOUND", "Promotion not found.");
    }
    await prisma.announcement.delete({ where: { id } });
    await recordAdminAudit(request, {
      action: "promotion.delete",
      entityType: "Announcement",
      entityId: id,
    });
    return { deleted: true };
  });

  /* ================= Support agent performance (Admin/Super Admin only) ================= */

  app.get("/support/ratings", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const [ratedTickets, closedCounts] = await Promise.all([
      prisma.supportTicket.findMany({
        where: { rating: { isNot: null } },
        select: {
          id: true,
          createdAt: true,
          status: true,
          assignedAgentId: true,
          assignedStaffId: true,
          assignedStaffCode: true,
          assignedStaffName: true,
          rating: { select: { rating: true, feedback: true, createdAt: true } },
          chatMessages: {
            where: { author: "AGENT" },
            orderBy: { createdAt: "asc" },
            take: 1,
            select: { createdAt: true },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 2000,
      }),
      prisma.supportTicket.groupBy({
        by: ["assignedAgentId"],
        where: {
          assignedAgentId: { not: null },
          status: { in: ["CLOSED", "RESOLVED"] },
        },
        _count: { _all: true },
      }),
    ]);
    const closedByAgent = new Map(
      closedCounts.map((row) => [row.assignedAgentId, row._count._all]),
    );
    const agents = new Map<
      string,
      {
        agentId: string;
        staffCode: string | null;
        name: string;
        closedTickets: number;
        ratedTickets: number;
        ratingSum: number;
        responseMinutesSum: number;
        responseSamples: number;
        notes: { ticketId: string; rating: number; feedback: string | null; at: string }[];
      }
    >();
    for (const ticket of ratedTickets) {
      const agentKey = ticket.assignedAgentId ?? ticket.assignedStaffId;
      if (!agentKey || !ticket.rating) continue;
      const entry = agents.get(agentKey) ?? {
        agentId: agentKey,
        staffCode: ticket.assignedStaffCode,
        name: ticket.assignedStaffName ?? "Support agent",
        closedTickets: closedByAgent.get(ticket.assignedAgentId ?? "") ?? 0,
        ratedTickets: 0,
        ratingSum: 0,
        responseMinutesSum: 0,
        responseSamples: 0,
        notes: [],
      };
      entry.ratedTickets += 1;
      entry.ratingSum += ticket.rating.rating;
      const firstAgentReply = ticket.chatMessages[0]?.createdAt;
      if (firstAgentReply) {
        entry.responseMinutesSum += Math.max(
          0,
          (firstAgentReply.getTime() - ticket.createdAt.getTime()) / 60_000,
        );
        entry.responseSamples += 1;
      }
      if (ticket.rating.feedback) {
        entry.notes.push({
          ticketId: ticket.id,
          rating: ticket.rating.rating,
          feedback: ticket.rating.feedback,
          at: ticket.rating.createdAt.toISOString(),
        });
      }
      agents.set(agentKey, entry);
    }
    const leaderboard = [...agents.values()]
      .map((agent) => ({
        ...agent,
        avgRating:
          agent.ratedTickets > 0
            ? Math.round((agent.ratingSum / agent.ratedTickets) * 100) / 100
            : null,
        avgResponseMinutes:
          agent.responseSamples > 0
            ? Math.round(agent.responseMinutesSum / agent.responseSamples)
            : null,
      }))
      .sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0));
    return { agents: leaderboard };
  });

  /* ================= Legal documents ================= */

  app.get("/legal", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const rows = await prisma.legalDocument.findMany({
      orderBy: [{ kind: "asc" }, { locale: "asc" }, { version: "desc" }],
      take: 200,
    });
    return { documents: rows };
  });

  app.post("/legal", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const input = legalSchema.parse(request.body ?? {});
    const latest = await prisma.legalDocument.findFirst({
      where: { kind: input.kind, locale: input.locale },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const row = await prisma.legalDocument.create({
      data: {
        kind: input.kind,
        locale: input.locale,
        version: (latest?.version ?? 0) + 1,
        title: input.title,
        body: input.body,
        requiresReconsent: input.requiresReconsent ?? false,
        createdById: request.user.sub,
      },
    });
    await recordAdminAudit(request, {
      action: "legal.publish",
      entityType: "LegalDocument",
      entityId: row.id,
      metadata: { kind: row.kind, locale: row.locale, version: row.version },
    });
    return { document: row };
  });

  /* ================= Bonus points (Vonix Coins ledger) ================= */

  app.post("/bonus/grant", async (request) => {
    requireRoles(request, BONUS_WRITE);
    const input = bonusSchema.parse(request.body ?? {});
    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true, accountId: true },
    });
    if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
    const balance = await prisma.$transaction((tx) =>
      adjustVonixCoins(tx, {
        userId: user.id,
        amountCoins: input.amount,
        type: input.direction === "GRANT" ? "BONUS_GRANT" : "BONUS_DEDUCT",
        now: new Date(),
      }),
    );
    await recordAdminAudit(request, {
      action: `bonus.${input.direction.toLowerCase()}`,
      entityType: "User",
      entityId: user.id,
      metadata: {
        amount: input.amount,
        reason: input.reason,
        accountId: user.accountId,
        balanceAfter: balance,
      },
    });
    return { balance };
  });
}
