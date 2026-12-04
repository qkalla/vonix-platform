import { OrderStatus, OrderType, Prisma, Role } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { recordAdminAudit } from "../audit.js";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { ALL_STAFF_ROLES, assertStaffAccess } from "../staffAccess.js";
import { generateTotpSecret, totpAuthUri, verifyTotp } from "../totp.js";
import { adjustVonixCoins } from "../vonixCoins.js";
import { fleetWalletSummary } from "./fleet.js";
import {
  PARTICLE_STYLES,
  ensureCelebrationSeeds,
} from "../celebrations.js";

const STAFF_ONLY = ALL_STAFF_ROLES;
const WRITE_ADMIN = [Role.SUPER_ADMIN, Role.ADMIN] as const;
const HR_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.OFFICE_MANAGER,
  Role.OPERATIONS_MANAGER,
] as const;
const MARKETING_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.MARKETING_MANAGER,
  Role.OPERATIONS_MANAGER,
] as const;
const BONUS_WRITE = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.MARKETING_MANAGER,
  Role.FINANCE_MANAGER,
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

const announcementSchema = z.object({
  type: z.enum(["POPUP", "BANNER", "PUSH"]),
  titleEn: z.string().trim().min(2).max(200),
  titleHy: z.string().max(200).nullable().optional(),
  titleRu: z.string().max(200).nullable().optional(),
  titleFr: z.string().max(200).nullable().optional(),
  bodyEn: z.string().trim().min(2).max(2000),
  bodyHy: z.string().max(2000).nullable().optional(),
  bodyRu: z.string().max(2000).nullable().optional(),
  bodyFr: z.string().max(2000).nullable().optional(),
  imageUrl: z.url().max(1000).nullable().optional(),
  ctaLabel: z.string().max(80).nullable().optional(),
  ctaRoute: z.string().max(200).nullable().optional(),
  segment: z.enum(SEGMENTS).optional(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().nullable().optional(),
  frequencyCap: z.number().int().min(1).max(100).optional(),
  priority: z.number().int().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
}).strict();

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

  /* ================= Orders & Rides directory ================= */

  const ordersQuerySchema = z
    .object({
      status: z.string().trim().max(40).optional(),
      type: z.string().trim().max(40).optional(),
      q: z.string().trim().max(120).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(100),
    })
    .strict();

  app.get("/orders", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const query = ordersQuerySchema.parse(request.query ?? {});
    const where: Prisma.OrderWhereInput = {};
    if (query.status) {
      where.status = query.status as OrderStatus;
    }
    if (query.type) {
      where.type = query.type as OrderType;
    }
    if (query.q) {
      const term = query.q;
      where.OR = [
        { pickupLabel: { contains: term, mode: "insensitive" } },
        { dropoffLabel: { contains: term, mode: "insensitive" } },
        { customer: { accountId: { contains: term, mode: "insensitive" } } },
        { customer: { firstName: { contains: term, mode: "insensitive" } } },
        { customer: { lastName: { contains: term, mode: "insensitive" } } },
        { merchant: { businessName: { contains: term, mode: "insensitive" } } },
      ];
    }
    const orders = await prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: query.limit,
      select: {
        id: true,
        orderNumber: true,
        type: true,
        status: true,
        paymentMethod: true,
        fareAmd: true,
        currency: true,
        pickupLabel: true,
        dropoffLabel: true,
        isOnHold: true,
        createdAt: true,
        completedAt: true,
        customer: {
          select: { accountId: true, firstName: true, lastName: true },
        },
        driver: {
          select: {
            user: {
              select: { accountId: true, firstName: true, lastName: true },
            },
          },
        },
        merchant: { select: { businessName: true } },
      },
    });
    return {
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        type: o.type,
        status: o.status,
        paymentMethod: o.paymentMethod,
        fareAmd: o.fareAmd,
        currency: o.currency,
        pickupLabel: o.pickupLabel,
        dropoffLabel: o.dropoffLabel,
        isOnHold: o.isOnHold,
        createdAt: o.createdAt.toISOString(),
        completedAt: o.completedAt?.toISOString() ?? null,
        customer: {
          accountId: o.customer.accountId,
          name: `${o.customer.firstName} ${o.customer.lastName}`.trim(),
        },
        driver: o.driver
          ? {
              accountId: o.driver.user.accountId,
              name: `${o.driver.user.firstName} ${o.driver.user.lastName}`.trim(),
            }
          : null,
        merchant: o.merchant?.businessName ?? null,
      })),
    };
  });

  /* ================= Fleet registry & batch payouts ================= */

  app.get("/fleets", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const fleets = await prisma.fleet.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        owner: { select: { accountId: true, firstName: true, lastName: true } },
        _count: { select: { drivers: true } },
        payouts: {
          where: { status: "PENDING" },
          select: { id: true, amountAmd: true, createdAt: true },
        },
      },
    });
    return {
      fleets: fleets.map((f) => ({
        id: f.id,
        name: f.name,
        legalEntityType: f.legalEntityType,
        tin: f.tin,
        iban: f.iban,
        idramPhone: f.idramPhone,
        owner: {
          accountId: f.owner.accountId,
          name: `${f.owner.firstName} ${f.owner.lastName}`.trim(),
        },
        driverCount: f._count.drivers,
        pendingPayouts: f.payouts,
        createdAt: f.createdAt.toISOString(),
      })),
    };
  });

  app.get("/fleets/:fleetId/wallet", async (request) => {
    requireRoles(request, STAFF_ONLY);
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    const fleet = await prisma.fleet.findUnique({
      where: { id: fleetId },
      select: { id: true, name: true },
    });
    if (!fleet) throw new ApiError(404, "FLEET_NOT_FOUND", "Fleet not found.");
    return { fleet, wallet: await fleetWalletSummary(fleetId) };
  });

  const fleetPayoutActionSchema = z
    .object({ action: z.enum(["PAID", "FAILED"]), note: z.string().max(300).optional() })
    .strict();

  app.post("/fleets/payouts/:payoutId/resolve", async (request) => {
    requireRoles(request, WRITE_ADMIN);
    const { payoutId } = z
      .object({ payoutId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    const input = fleetPayoutActionSchema.parse(request.body);
    const payout = await prisma.fleetPayout.findUnique({
      where: { id: payoutId },
      select: { id: true, fleetId: true, status: true },
    });
    if (!payout) throw new ApiError(404, "PAYOUT_NOT_FOUND", "Payout not found.");
    if (payout.status !== "PENDING") {
      throw new ApiError(409, "PAYOUT_RESOLVED", "Payout already resolved.");
    }
    const updated = await prisma.fleetPayout.update({
      where: { id: payoutId },
      data: {
        status: input.action,
        processedAt: new Date(),
        ...(input.note ? { note: input.note } : {}),
      },
    });
    await recordAdminAudit(request, {
      action: `fleet_payout.${input.action.toLowerCase()}`,
      entityType: "FleetPayout",
      entityId: payoutId,
      metadata: { fleetId: payout.fleetId, amountAmd: updated.amountAmd },
    });
    return { payout: updated };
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
    requireRoles(request, HR_WRITE);
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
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
    requireRoles(request, HR_WRITE);
    const { userId } = z.object({ userId: z.string().min(4).max(64) }).parse(request.params);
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
    requireRoles(request, WRITE_ADMIN);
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
    });
    return { announcements: rows };
  });

  app.post("/announcements", async (request) => {
    requireRoles(request, MARKETING_WRITE);
    const input = announcementSchema.parse(request.body ?? {});
    const row = await prisma.announcement.create({
      data: {
        type: input.type,
        titleEn: input.titleEn,
        titleHy: input.titleHy ?? null,
        titleRu: input.titleRu ?? null,
        titleFr: input.titleFr ?? null,
        bodyEn: input.bodyEn,
        bodyHy: input.bodyHy ?? null,
        bodyRu: input.bodyRu ?? null,
        bodyFr: input.bodyFr ?? null,
        imageUrl: input.imageUrl ?? null,
        ctaLabel: input.ctaLabel ?? null,
        ctaRoute: input.ctaRoute ?? null,
        segment: input.segment ?? "ALL",
        startsAt: new Date(input.startsAt),
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        frequencyCap: input.frequencyCap ?? 3,
        priority: input.priority ?? 0,
        isActive: input.isActive ?? true,
        createdById: request.user.sub,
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
    const patch = announcementSchema.partial().parse(request.body ?? {});
    const data: Prisma.AnnouncementUpdateInput = {};
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.titleEn !== undefined) data.titleEn = patch.titleEn;
    if (patch.titleHy !== undefined) data.titleHy = patch.titleHy;
    if (patch.titleRu !== undefined) data.titleRu = patch.titleRu;
    if (patch.titleFr !== undefined) data.titleFr = patch.titleFr;
    if (patch.bodyEn !== undefined) data.bodyEn = patch.bodyEn;
    if (patch.bodyHy !== undefined) data.bodyHy = patch.bodyHy;
    if (patch.bodyRu !== undefined) data.bodyRu = patch.bodyRu;
    if (patch.bodyFr !== undefined) data.bodyFr = patch.bodyFr;
    if (patch.imageUrl !== undefined) data.imageUrl = patch.imageUrl;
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
      action: "announcement.update",
      entityType: "Announcement",
      entityId: id,
      metadata: { changed: Object.keys(patch) },
    });
    return { announcement: row };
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
