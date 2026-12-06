import {
  FleetSector,
  OrderLedgerEntryType,
  OrderStatus,
  SettlementParty,
  Prisma,
  PromoDiscountType,
  Role,
  SupportTicketStatus,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { getZoneConditions } from "../geoConditions.js";
import { publishSupportEvent } from "../redis.js";
import { assertStaffAccess } from "../staffAccess.js";

const ALL_STAFF = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.IN_OFFICE_VERIFIER,
  Role.KYC_VERIFIER,
  Role.FINANCE_MANAGER,
  Role.FINANCE_OPS,
  Role.SUPPORT_AGENT,
  Role.GROWTH_PRICING,
] as const;

const OPS_STAFF = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.GROWTH_PRICING,
] as const;

const SUPPORT_STAFF = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.SUPPORT_AGENT,
] as const;

function requireStaff(request: FastifyRequest, roles: readonly Role[]): void {
  if (!request.user?.roles.some((role) => roles.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
  }
}

const SUPPORT_TICKET_STATUSES = Object.values(SupportTicketStatus);

/* ---------- Support & disputes ---------- */

const orderSearchSchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    status: z.string().trim().max(40).optional(),
  })
  .strict();

const ticketQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    status: z.enum(SUPPORT_TICKET_STATUSES as [string, ...string[]]).optional(),
  })
  .strict();

const resolveSchema = z
  .object({
    status: z.enum(SUPPORT_TICKET_STATUSES as [SupportTicketStatus, ...SupportTicketStatus[]]),
    resolution: z.string().trim().min(3).max(1000),
    refundAmd: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();

async function audit(
  adminUserId: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown>,
) {
  await prisma.dispatchAdminAudit.create({
    data: { adminUserId, action, targetType, targetId, details: details as Prisma.InputJsonValue },
  });
}

/* ---------- Pricing zones ---------- */

const zoneSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    radiusMeters: z.number().int().min(200).max(50_000).default(2_000),
    baseMultiplier: z.number().min(1).max(2.5).default(1),
    multiplierCap: z.number().min(1).max(2.5).optional(),
    pricingLocked: z.boolean().optional(),
    isActive: z.boolean().default(true),
  })
  .strict();

/* ---------- Promo codes ---------- */

const promoBaseSchema = z
  .object({
    code: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/),
    description: z.string().trim().max(300).optional(),
    discountType: z.enum(PromoDiscountType),
    discountValue: z.number().int().min(1).max(100_000),
    minOrderAmd: z.number().int().min(0).max(10_000_000).nullable().optional(),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxUsesPerUser: z.number().int().min(1).max(100).nullable().optional(),
    segment: z.string().trim().max(60).optional(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    isActive: z.boolean().default(true),
  })
  .strict();

const promoSchema = promoBaseSchema.superRefine((value, ctx) => {
    if (Date.parse(value.endsAt) <= Date.parse(value.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after start." });
    }
    if (value.discountType === PromoDiscountType.PERCENT && value.discountValue > 100) {
      ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Percent discount cannot exceed 100." });
    }
  });

const promoPatchSchema = promoBaseSchema.partial().omit({ code: true }).strict();

/* ---------- Fleet partners ---------- */

const fleetSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    sector: z.enum(FleetSector).default(FleetSector.MULTI_SECTOR),
    contactName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.string().trim().email().max(160).optional(),
    managerEmail: z.string().trim().email().max(160).optional(),
    payoutSharePercent: z.number().int().min(0).max(50).default(10),
    agencySharePercent: z.number().int().min(0).max(30).default(5),
    isActive: z.boolean().default(true),
  })
  .strict();

const assignSchema = z
  .object({ driverProfileId: z.string().trim().min(1).max(128) })
  .strict();

export async function adminEnterpriseRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  /* ===== Support & dispute CRM ===== */

  app.get("/support/orders", async (request) => {
    requireStaff(request, SUPPORT_STAFF);
    const { q, status } = orderSearchSchema.parse(request.query ?? {});
    const statusFilter =
      status && Object.values(OrderStatus).includes(status as OrderStatus)
        ? { status: status as OrderStatus }
        : {};
    const orders = await prisma.order.findMany({
      where: {
        AND: [
          statusFilter,
          q
            ? {
                OR: [
                  { id: { contains: q, mode: "insensitive" } },
                  { pickupLabel: { contains: q, mode: "insensitive" } },
                  { dropoffLabel: { contains: q, mode: "insensitive" } },
                  { customer: { OR: [
                    { firstName: { contains: q, mode: "insensitive" } },
                    { lastName: { contains: q, mode: "insensitive" } },
                    { phone: { contains: q, mode: "insensitive" } },
                    { email: { contains: q, mode: "insensitive" } },
                  ] } },
                ],
              }
            : {},
        ],
      },
      select: {
        id: true, type: true, status: true, fareAmd: true, paymentMethod: true,
        pickupLabel: true, dropoffLabel: true, createdAt: true,
        customer: { select: { id: true, firstName: true, lastName: true, phone: true } },
        driver: { select: { id: true, user: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return { orders };
  });

  app.get("/support/tickets", async (request) => {
    requireStaff(request, SUPPORT_STAFF);
    const { q, status } = ticketQuerySchema.parse(request.query ?? {});
    const tickets = await prisma.supportTicket.findMany({
      where: {
        AND: [
          status ? { status: status as SupportTicketStatus } : {},
          q
            ? {
                OR: [
                  { subject: { contains: q, mode: "insensitive" } },
                  { message: { contains: q, mode: "insensitive" } },
                  { customer: { OR: [
                    { firstName: { contains: q, mode: "insensitive" } },
                    { lastName: { contains: q, mode: "insensitive" } },
                    { phone: { contains: q, mode: "insensitive" } },
                  ] } },
                  { orderId: { contains: q, mode: "insensitive" } },
                  { referenceId: { contains: q, mode: "insensitive" } },
                ],
              }
            : {},
        ],
      },
      include: {
        customer: { select: { id: true, firstName: true, lastName: true, phone: true } },
        assignedAgent: { select: { id: true, firstName: true, lastName: true } },
        rating: { select: { rating: true, feedback: true, createdAt: true } },
        order: { select: { id: true, status: true, type: true, fareAmd: true } },
        chatMessages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { author: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return { tickets };
  });

  /* Per-agent support quality: avg rating, resolved volume, low-rating flags. */
  app.get("/support/agent-stats", async (request) => {
    requireStaff(request, SUPPORT_STAFF);
    const grouped = await prisma.supportTicketRating.groupBy({
      by: ["agentId"],
      _avg: { rating: true },
      _count: { _all: true },
    });
    const agentIds = grouped.map((g) => g.agentId).filter((id): id is string => Boolean(id));
    const [agents, resolvedCounts, lowRatings] = await Promise.all([
      agentIds.length
        ? prisma.user.findMany({
            where: { id: { in: agentIds } },
            select: { id: true, firstName: true, lastName: true, roles: true },
          })
        : Promise.resolve([]),
      agentIds.length
        ? prisma.supportTicket.groupBy({
            by: ["assignedAgentId"],
            where: { assignedAgentId: { in: agentIds }, status: { in: ["RESOLVED", "CLOSED"] } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      agentIds.length
        ? prisma.supportTicketRating.groupBy({
            by: ["agentId"],
            where: { agentId: { in: agentIds }, rating: { lte: 2 } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);
    const agentMap = new Map(agents.map((a) => [a.id, a]));
    const resolvedMap = new Map(resolvedCounts.map((r) => [r.assignedAgentId, r._count._all]));
    const lowMap = new Map(lowRatings.map((r) => [r.agentId, r._count._all]));
    return {
      agents: grouped
        .filter((g) => g.agentId)
        .map((g) => {
          const agent = agentMap.get(g.agentId!);
          const low = lowMap.get(g.agentId!) ?? 0;
          const avg = g._avg.rating ?? 0;
          return {
            agentId: g.agentId,
            name: agent ? `${agent.firstName} ${agent.lastName}`.trim() : "Unknown agent",
            roles: agent?.roles ?? [],
            avgRating: Math.round(avg * 10) / 10,
            totalRatings: g._count._all,
            resolvedChats: resolvedMap.get(g.agentId!) ?? 0,
            lowRatings: low,
            flagged: low >= 2 || (g._count._all >= 3 && avg < 3),
          };
        })
        .sort((a, b) => a.avgRating - b.avgRating),
    };
  });

  app.post("/support/tickets/:ticketId/resolve", async (request) => {
    requireStaff(request, SUPPORT_STAFF);
    const { ticketId } = z.object({ ticketId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = resolveSchema.parse(request.body);
    const result = await prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({ where: { id: ticketId } });
      if (!ticket) throw new ApiError(404, "NOT_FOUND", "Ticket not found.");
      const updated = await tx.supportTicket.update({
        where: { id: ticketId },
        data: { status: input.status, resolution: input.resolution },
      });
      if (input.refundAmd && input.refundAmd > 0 && ticket.orderId) {
        const order = await tx.order.findUnique({
          where: { id: ticket.orderId },
          select: { id: true, driverProfileId: true, merchantId: true },
        });
        if (order) {
          const party = order.driverProfileId
            ? SettlementParty.DRIVER
            : SettlementParty.VONIX;
          const accountId = order.driverProfileId ?? "vonix_platform";
          const existing = await tx.orderLedgerEntry.findUnique({
            where: {
              orderId_party_entryType: {
                orderId: order.id,
                party,
                entryType: OrderLedgerEntryType.REFUND,
              },
            },
          });
          if (existing) {
            await tx.orderLedgerEntry.update({
              where: { id: existing.id },
              data: {
                grossAmd: existing.grossAmd + input.refundAmd,
                payoutAmd: existing.payoutAmd + input.refundAmd,
              },
            });
          } else {
            await tx.orderLedgerEntry.create({
              data: {
                orderId: order.id,
                party,
                entryType: OrderLedgerEntryType.REFUND,
                accountId,
                driverProfileId: order.driverProfileId,
                merchantId: order.merchantId,
                grossAmd: input.refundAmd,
                commissionAmd: 0,
                payoutAmd: input.refundAmd,
              },
            });
          }
          if (order.driverProfileId) {
            await tx.driverWallet.updateMany({
              where: { driverProfileId: order.driverProfileId },
              data: { escrowBalanceAmd: { decrement: input.refundAmd } },
            });
          }
        }
      }
      if (input.refundAmd && input.refundAmd > 0) {
        await tx.dispatchAdminAudit.create({
          data: {
            adminUserId: request.user.sub,
            action: "SUPPORT_REFUND_ISSUED",
            targetType: "SUPPORT_TICKET",
            targetId: ticketId,
            details: {
              orderId: ticket.orderId,
              customerId: ticket.customerId,
              amountAmd: input.refundAmd,
              resolution: input.resolution,
            },
          },
        });
      }
      await tx.dispatchAdminAudit.create({
        data: {
          adminUserId: request.user.sub,
          action: "SUPPORT_TICKET_RESOLVED",
          targetType: "SUPPORT_TICKET",
          targetId: ticketId,
          details: { status: input.status, refundAmd: input.refundAmd ?? 0 },
        },
      });
      return updated;
    });
    void publishSupportEvent({
      type: "support.ticket",
      ticketId,
      status: input.status,
      at: new Date().toISOString(),
    });
    return result;
  });

  /* ===== Geofencing & surge zones ===== */

  app.get("/pricing/zones", async (request) => {
    requireStaff(request, ALL_STAFF);
    const zones = await prisma.pricingZone.findMany({ orderBy: { name: "asc" } });
    return { zones };
  });

  app.get("/pricing/zones/live", async (request) => {
    requireStaff(request, ALL_STAFF);
    const zones = await prisma.pricingZone.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    const live = await Promise.all(
      zones.map(async (zone) => {
        const conditions = await getZoneConditions(
          Number(zone.latitude),
          Number(zone.longitude),
        );
        return {
          id: zone.id,
          name: zone.name,
          baseMultiplier: Number(zone.baseMultiplier),
          multiplierCap: zone.multiplierCap === null ? null : Number(zone.multiplierCap),
          pricingLocked: zone.pricingLocked,
          manualOverrideUntil: zone.manualOverrideUntil,
          h3Cell: conditions.h3Cell,
          weather: conditions.weather,
          traffic: conditions.traffic,
          weatherSource: conditions.weatherSource,
          trafficSource: conditions.trafficSource,
          conditionsFetchedAt: conditions.fetchedAt,
        };
      }),
    );
    return { zones: live, fetchedAt: new Date().toISOString() };
  });

  app.post("/pricing/zones", async (request) => {
    requireStaff(request, OPS_STAFF);
    const input = zoneSchema.parse(request.body);
    const zone = await prisma.pricingZone.create({
      data: {
        name: input.name,
        latitude: input.latitude,
        longitude: input.longitude,
        radiusMeters: input.radiusMeters,
        baseMultiplier: input.baseMultiplier,
        ...(input.multiplierCap !== undefined
          ? { multiplierCap: input.multiplierCap }
          : {}),
        ...(input.pricingLocked !== undefined
          ? { pricingLocked: input.pricingLocked }
          : {}),
        isActive: input.isActive,
      },
    });
    await audit(request.user.sub, "PRICING_ZONE_CREATED", "PRICING_ZONE", zone.id, { name: zone.name });
    return zone;
  });

  app.patch("/pricing/zones/:zoneId", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { zoneId } = z.object({ zoneId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = zoneSchema.partial().strict().parse(request.body);
    const data: Prisma.PricingZoneUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.latitude !== undefined) data.latitude = input.latitude;
    if (input.longitude !== undefined) data.longitude = input.longitude;
    if (input.radiusMeters !== undefined) data.radiusMeters = input.radiusMeters;
    if (input.baseMultiplier !== undefined) {
      data.baseMultiplier = input.baseMultiplier;
      data.manualOverrideUntil = new Date(Date.now() + 60 * 60 * 1000);
    }
    if (input.multiplierCap !== undefined) data.multiplierCap = input.multiplierCap;
    if (input.pricingLocked !== undefined) data.pricingLocked = input.pricingLocked;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    const zone = await prisma.pricingZone.update({ where: { id: zoneId }, data });
    await audit(request.user.sub, "PRICING_ZONE_UPDATED", "PRICING_ZONE", zoneId, input as Record<string, unknown>);
    return zone;
  });

  app.delete("/pricing/zones/:zoneId", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { zoneId } = z.object({ zoneId: z.string().min(1).max(128) }).strict().parse(request.params);
    await prisma.pricingZone.delete({ where: { id: zoneId } });
    await audit(request.user.sub, "PRICING_ZONE_DELETED", "PRICING_ZONE", zoneId, {});
    return { deleted: true };
  });

  /* ===== Promo codes ===== */

  app.get("/promos", async (request) => {
    requireStaff(request, ALL_STAFF);
    const promos = await prisma.promoCode.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { redemptions: true } } },
      take: 200,
    });
    return { promos };
  });

  app.post("/promos", async (request) => {
    requireStaff(request, OPS_STAFF);
    const input = promoSchema.parse(request.body);
    const promo = await prisma.promoCode.create({
      data: {
        code: input.code.toUpperCase(),
        description: input.description ?? null,
        discountType: input.discountType,
        discountValue: input.discountValue,
        minOrderAmd: input.minOrderAmd ?? null,
        maxUses: input.maxUses ?? null,
        maxUsesPerUser: input.maxUsesPerUser ?? null,
        segment: input.segment ?? null,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        isActive: input.isActive,
      },
    });
    await audit(request.user.sub, "PROMO_CREATED", "PROMO_CODE", promo.id, { code: promo.code });
    return promo;
  });

  app.patch("/promos/:promoId", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { promoId } = z.object({ promoId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = promoPatchSchema.parse(request.body);
    const data: Record<string, unknown> = { ...input };
    if (input.startsAt) data.startsAt = new Date(input.startsAt);
    if (input.endsAt) data.endsAt = new Date(input.endsAt);
    const promo = await prisma.promoCode.update({ where: { id: promoId }, data });
    await audit(request.user.sub, "PROMO_UPDATED", "PROMO_CODE", promoId, data);
    return promo;
  });

  app.get("/promos/validate", async (request) => {
    const { code, orderAmd } = z
      .object({
        code: z.string().trim().min(3).max(40),
        orderAmd: z.coerce.number().int().min(0).max(10_000_000).default(0),
      })
      .strict()
      .parse(request.query ?? {});
    const promo = await prisma.promoCode.findUnique({
      where: { code: code.toUpperCase() },
    });
    const now = new Date();
    const valid =
      promo &&
      promo.isActive &&
      promo.startsAt <= now &&
      promo.endsAt >= now &&
      (promo.maxUses === null || promo.usedCount < promo.maxUses);
    if (!valid) {
      return { valid: false, discountAmd: 0 };
    }
    const discountAmd =
      promo.discountType === PromoDiscountType.PERCENT
        ? Math.min(orderAmd, Math.round((orderAmd * promo.discountValue) / 100))
        : Math.min(orderAmd, promo.discountValue);
    return {
      valid: true,
      code: promo.code,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      discountAmd,
      endsAt: promo.endsAt.toISOString(),
    };
  });

  /* ===== Sub-fleet / taxi park ===== */

  app.get("/fleet/partners", async (request) => {
    requireStaff(request, ALL_STAFF);
    const partners = await prisma.fleetPartner.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { assignments: { where: { endedAt: null } } } },
        assignments: {
          where: { endedAt: null },
          select: {
            id: true,
            assignedAt: true,
            driver: {
              select: {
                id: true,
                isOnline: true,
                isVerified: true,
                serviceTier: true,
                vehicleType: true,
                user: { select: { firstName: true, lastName: true, phone: true } },
              },
            },
          },
        },
      },
    });
    return { partners };
  });

  app.post("/fleet/partners", async (request) => {
    requireStaff(request, OPS_STAFF);
    const input = fleetSchema.parse(request.body);
    const partner = await prisma.fleetPartner.create({
      data: {
        name: input.name,
        sector: input.sector,
        contactName: input.contactName ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        managerEmail: input.managerEmail ?? null,
        payoutSharePercent: input.payoutSharePercent,
        agencySharePercent: input.agencySharePercent,
        isActive: input.isActive,
      },
    });
    await audit(request.user.sub, "FLEET_PARTNER_CREATED", "FLEET_PARTNER", partner.id, { name: partner.name });
    return partner;
  });

  app.patch("/fleet/partners/:partnerId", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { partnerId } = z.object({ partnerId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = fleetSchema.partial().strict().parse(request.body);
    const data: Prisma.FleetPartnerUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.sector !== undefined) data.sector = input.sector;
    if (input.contactName !== undefined) data.contactName = input.contactName ?? null;
    if (input.phone !== undefined) data.phone = input.phone ?? null;
    if (input.email !== undefined) data.email = input.email ?? null;
    if (input.managerEmail !== undefined) data.managerEmail = input.managerEmail ?? null;
    if (input.payoutSharePercent !== undefined) data.payoutSharePercent = input.payoutSharePercent;
    if (input.agencySharePercent !== undefined) data.agencySharePercent = input.agencySharePercent;
    if (input.isActive !== undefined) data.isActive = input.isActive;
    const partner = await prisma.fleetPartner.update({ where: { id: partnerId }, data });
    await audit(request.user.sub, "FLEET_PARTNER_UPDATED", "FLEET_PARTNER", partnerId, input as Record<string, unknown>);
    return partner;
  });

  app.post("/fleet/partners/:partnerId/drivers", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { partnerId } = z.object({ partnerId: z.string().min(1).max(128) }).strict().parse(request.params);
    const { driverProfileId } = assignSchema.parse(request.body);
    const [partner, driver] = await Promise.all([
      prisma.fleetPartner.findUnique({ where: { id: partnerId }, select: { id: true, isActive: true } }),
      prisma.driverProfile.findUnique({ where: { id: driverProfileId }, select: { id: true } }),
    ]);
    if (!partner?.isActive) throw new ApiError(404, "NOT_FOUND", "Fleet partner not found or inactive.");
    if (!driver) throw new ApiError(404, "NOT_FOUND", "Driver not found.");
    const assignment = await prisma.driverFleetAssignment.upsert({
      where: { driverProfileId },
      create: { fleetPartnerId: partnerId, driverProfileId },
      update: { fleetPartnerId: partnerId, endedAt: null, assignedAt: new Date() },
    });
    await audit(request.user.sub, "FLEET_DRIVER_ASSIGNED", "FLEET_PARTNER", partnerId, { driverProfileId });
    return assignment;
  });

  app.post("/fleet/assignments/:assignmentId/end", async (request) => {
    requireStaff(request, OPS_STAFF);
    const { assignmentId } = z.object({ assignmentId: z.string().min(1).max(128) }).strict().parse(request.params);
    const assignment = await prisma.driverFleetAssignment.update({
      where: { id: assignmentId },
      data: { endedAt: new Date() },
    });
    await audit(request.user.sub, "FLEET_DRIVER_UNASSIGNED", "FLEET_PARTNER", assignment.fleetPartnerId, { assignmentId });
    return assignment;
  });

  app.get("/fleet/overview", async (request) => {
    requireStaff(request, ALL_STAFF);
    const partners = await prisma.fleetPartner.findMany({
      where: { isActive: true },
      include: {
        _count: { select: { assignments: { where: { endedAt: null } } } },
        assignments: {
          where: { endedAt: null },
          select: {
            driver: {
              select: {
                isOnline: true,
                completedTrips: true,
                wallet: { select: { escrowBalanceAmd: true } },
              },
            },
          },
        },
      },
    });
    return {
      partners: partners.map((p) => ({
        id: p.id,
        name: p.name,
        sector: p.sector,
        managerEmail: p.managerEmail,
        payoutSharePercent: p.payoutSharePercent,
        agencySharePercent: p.agencySharePercent,
        activeDrivers: p._count.assignments,
        onlineDrivers: p.assignments.filter((a) => a.driver.isOnline).length,
        completedTrips: p.assignments.reduce((sum, a) => sum + a.driver.completedTrips, 0),
        fleetEscrowAmd: p.assignments.reduce((sum, a) => sum + (a.driver.wallet?.escrowBalanceAmd ?? 0), 0),
      })),
    };
  });
}

export async function adminEventsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    const queryToken = (request.query as { token?: string } | undefined)?.token;
    if (queryToken && !request.headers.authorization) {
      request.headers.authorization = `Bearer ${queryToken}`;
    }
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/events", async (request, reply) => {
    requireStaff(request, ALL_STAFF);
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    reply.raw.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);
    const push = async () => {
      try {
        const [activeOrders, onlineDrivers, openTickets, pendingVerification] =
          await Promise.all([
            prisma.order.count({
              where: { status: { in: [OrderStatus.REQUESTED, OrderStatus.ACCEPTED, OrderStatus.DRIVER_EN_ROUTE, OrderStatus.PICKED_UP, OrderStatus.IN_TRANSIT] } },
            }),
            prisma.driverProfile.count({ where: { isOnline: true } }),
            prisma.supportTicket.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
            Promise.all([
              prisma.driverProfile.count({
                where: { verificationStatus: { in: ["PENDING_REVIEW", "UNVERIFIED"] } },
              }),
              prisma.merchantProfile.count({
                where: { verificationStatus: { in: ["PENDING_REVIEW", "UNVERIFIED"] } },
              }),
            ]).then(([d, m]) => d + m),
          ]);
        reply.raw.write(`data: ${JSON.stringify({
          type: "metrics",
          activeOrders, onlineDrivers, openTickets, pendingVerification,
          at: new Date().toISOString(),
        })}\n\n`);
      } catch { /* transient DB error — next tick retries */ }
    };
    const timer = setInterval(push, 5_000);
    request.raw.on("close", () => clearInterval(timer));
    return reply;
  });
}
