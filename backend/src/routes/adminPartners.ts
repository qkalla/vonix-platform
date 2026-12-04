import {
  CatalogCategory,
  Prisma,
  Role,
  ServiceTier,
  VehicleType,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hashSecret } from "../security.js";
import { z } from "zod";
import { prisma } from "../db.js";
import { recordAdminAudit } from "../audit.js";
import { ApiError } from "../errors.js";
import { ALL_STAFF_ROLES, assertStaffAccess, isStaffRole } from "../staffAccess.js";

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
  Role.FLEET_PARTNER_ADMIN,
] as const;

const WRITE_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.FINANCE_OPS,
] as const;

const SUPER_ADMIN_ONLY = [Role.SUPER_ADMIN] as const;

const STAFF_ROLE_VALUES: Role[] = [...ALL_STAFF_ROLES, Role.FLEET_PARTNER_ADMIN];

function requireStaff(request: FastifyRequest, roles: readonly Role[]): void {
  if (!request.user?.roles.some((role) => roles.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", "Staff access is required.");
  }
}

const directoryQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    kind: z.enum(["driver", "merchant", "user"]).optional(),
    sector: z.string().trim().min(1).max(60).optional(),
    suspended: z.enum(["true", "false"]).optional(),
  })
  .strict();

const patchSchema = z
  .object({
    serviceTier: z.enum(ServiceTier).optional(),
    vehicleType: z.enum(VehicleType).optional(),
    vehicleMake: z.string().trim().min(1).max(40).nullable().optional(),
    vehicleModel: z.string().trim().min(1).max(60).nullable().optional(),
    vehicleYear: z.number().int().min(1990).max(2100).nullable().optional(),
    vehicleColor: z.string().trim().min(1).max(40).nullable().optional(),
    vehicleRegistration: z.string().trim().min(2).max(32).optional(),
    category: z.enum(CatalogCategory).optional(),
    isSponsored: z.boolean().optional(),
    featuredRank: z.number().int().min(0).max(999).nullable().optional(),
    acceptsOrders: z.boolean().optional(),
  })
  .strict();

const freezeSchema = z
  .object({ reason: z.string().trim().min(3).max(300) })
  .strict();

const userSelect = {
  id: true,
  accountId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  roles: true,
  verificationStatus: true,
  suspendedAt: true,
  suspensionReason: true,
} as const;

function userSearchFilter(q: string) {
  return {
    OR: [
      { firstName: { contains: q, mode: "insensitive" as const } },
      { lastName: { contains: q, mode: "insensitive" as const } },
      { email: { contains: q, mode: "insensitive" as const } },
      { phone: { contains: q, mode: "insensitive" as const } },
      { accountId: { contains: q, mode: "insensitive" as const } },
    ],
  };
}

function suspendedUserFilter(suspended: "true" | "false" | undefined) {
  if (!suspended) return {};
  return { suspendedAt: suspended === "true" ? { not: null } : null };
}

const MERCHANT_SECTOR: Record<CatalogCategory, string> = {
  FOOD: "Restaurant",
  GROCERY: "Grocery",
  PHARMACY: "Pharmacy",
  SHOP: "Shop",
  BEAUTY: "Beauty",
};

function driverSector(serviceTier: ServiceTier | null, vehicleType: VehicleType | null) {
  if (serviceTier === ServiceTier.CARGO) return "Cargo & Moped";
  if (
    serviceTier === ServiceTier.MOPED_EXPRESS ||
    serviceTier === ServiceTier.FOOD_DELIVERY ||
    serviceTier === ServiceTier.GROCERY ||
    serviceTier === ServiceTier.PHARMACY ||
    vehicleType === VehicleType.MOPED ||
    vehicleType === VehicleType.MOTORCYCLE
  ) {
    return "Cargo & Moped";
  }
  return "Rides";
}

export async function adminPartnerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/partners", async (request) => {
    requireStaff(request, READ_ROLES);
    const query = directoryQuerySchema.parse(request.query ?? {});
    const userText = query.q ? userSearchFilter(query.q) : {};
    const userSuspended = suspendedUserFilter(query.suspended);
    const merchantText = query.q
      ? {
          OR: [
            { user: userText },
            { businessName: { contains: query.q, mode: "insensitive" as const } },
          ],
        }
      : {};

    const [drivers, merchants, users] = await Promise.all([
      query.kind === "merchant" || query.kind === "user"
        ? Promise.resolve([])
        : prisma.driverProfile.findMany({
            where: { user: { AND: [userText, userSuspended] } },
            select: {
              id: true,
              vehicleType: true,
              serviceTier: true,
              vehicleMake: true,
              vehicleModel: true,
              vehicleYear: true,
              vehicleColor: true,
              vehicleRegistration: true,
              isVerified: true,
              isOnline: true,
              verificationStatus: true,
              createdAt: true,
              user: { select: userSelect },
            },
            orderBy: { createdAt: "desc" },
            take: 200,
          }),
      query.kind === "driver" || query.kind === "user"
        ? Promise.resolve([])
        : prisma.merchantProfile.findMany({
            where: {
              AND: [merchantText, { user: userSuspended }],
            },
            select: {
              id: true,
              businessName: true,
              category: true,
              isVerified: true,
              verificationStatus: true,
              isSponsored: true,
              featuredRank: true,
              acceptsOrders: true,
              createdAt: true,
              user: { select: userSelect },
            },
            orderBy: [{ isSponsored: "desc" }, { featuredRank: "asc" }, { createdAt: "desc" }],
            take: 200,
          }),
      query.kind === "driver" || query.kind === "merchant"
        ? Promise.resolve([])
        : prisma.user.findMany({
            where: { AND: [userText, userSuspended] },
            select: userSelect,
            orderBy: { createdAt: "desc" },
            take: 200,
          }),
    ]);

    const items = [
      ...drivers.map((d) => ({
        kind: "driver" as const,
        id: d.id,
        accountId: d.user.accountId,
        name: `${d.user.firstName} ${d.user.lastName}`.trim(),
        contact: d.user.email ?? d.user.phone ?? null,
        sector: driverSector(d.serviceTier, d.vehicleType),
        tier: d.serviceTier,
        vehicleType: d.vehicleType,
        vehicleMake: d.vehicleMake,
        vehicleModel: d.vehicleModel,
        vehicleYear: d.vehicleYear,
        vehicleColor: d.vehicleColor,
        vehicleRegistration: d.vehicleRegistration,
        isVerified: d.isVerified,
        isOnline: d.isOnline,
        verificationStatus: d.verificationStatus,
        suspended: d.user.suspendedAt !== null,
        suspendedAt: d.user.suspendedAt?.toISOString() ?? null,
        suspensionReason: d.user.suspensionReason,
        createdAt: d.createdAt.toISOString(),
      })),
      ...merchants.map((m) => ({
        kind: "merchant" as const,
        id: m.id,
        accountId: m.user.accountId,
        name: m.businessName,
        contact: m.user.email ?? m.user.phone ?? null,
        sector: MERCHANT_SECTOR[m.category] ?? m.category,
        tier: m.category,
        category: m.category,
        isVerified: m.isVerified,
        verificationStatus: m.verificationStatus,
        isSponsored: m.isSponsored,
        featuredRank: m.featuredRank,
        acceptsOrders: m.acceptsOrders,
        suspended: m.user.suspendedAt !== null,
        suspendedAt: m.user.suspendedAt?.toISOString() ?? null,
        suspensionReason: m.user.suspensionReason,
        createdAt: m.createdAt.toISOString(),
      })),
      ...users.map((u) => ({
        kind: "user" as const,
        id: u.id,
        accountId: u.accountId,
        name: `${u.firstName} ${u.lastName}`.trim(),
        contact: u.email ?? u.phone ?? null,
        sector: u.roles.includes(Role.CLIENT) ? "Client" : u.roles.join(", "),
        tier: null,
        roles: u.roles,
        verificationStatus: u.verificationStatus,
        suspended: u.suspendedAt !== null,
        suspendedAt: u.suspendedAt?.toISOString() ?? null,
        suspensionReason: u.suspensionReason,
        createdAt: null,
      })),
    ].filter(
      (item) =>
        !query.sector ||
        item.sector === query.sector ||
        item.tier === query.sector ||
        ("category" in item && item.category === query.sector),
    );

    return { partners: items };
  });

  app.get("/partners/:kind/:id", async (request) => {
    requireStaff(request, READ_ROLES);
    const { kind, id } = request.params as { kind: string; id: string };
    if (kind === "driver") {
      const driver = await prisma.driverProfile.findUnique({
        where: { id },
        select: {
          id: true,
          vehicleType: true,
          serviceTier: true,
          vehicleMake: true,
          vehicleModel: true,
          vehicleYear: true,
          vehicleColor: true,
          vehicleRegistration: true,
          isVerified: true,
          isOnline: true,
          verificationStatus: true,
          verificationReason: true,
          cashDebtAmd: true,
          rating: true,
          completedTrips: true,
          dispatchBlockedUntil: true,
          createdAt: true,
          user: { select: userSelect },
          documents: {
            select: { type: true, status: true, submittedAt: true, reviewedAt: true },
            orderBy: { submittedAt: "asc" },
          },
          wallet: { select: { escrowBalanceAmd: true, cashDebtAmd: true } },
        },
      });
      if (!driver) throw new ApiError(404, "NOT_FOUND", "Driver not found.");
      return {
        kind: "driver",
        partner: {
          ...driver,
          sector: driverSector(driver.serviceTier, driver.vehicleType),
          suspended: driver.user.suspendedAt !== null,
        },
      };
    }
    if (kind === "merchant") {
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id },
        select: {
          id: true,
          businessName: true,
          category: true,
          address: true,
          latitude: true,
          longitude: true,
          isVerified: true,
          verificationStatus: true,
          verificationReason: true,
          isSponsored: true,
          featuredRank: true,
          acceptsOrders: true,
          createdAt: true,
          user: { select: userSelect },
          documents: {
            select: { type: true, status: true, submittedAt: true, reviewedAt: true },
            orderBy: { submittedAt: "asc" },
          },
          branches: {
            select: { id: true, name: true, address: true, isActive: true },
            take: 20,
          },
        },
      });
      if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
      return {
        kind: "merchant",
        partner: {
          ...merchant,
          sector: MERCHANT_SECTOR[merchant.category] ?? merchant.category,
          suspended: merchant.user.suspendedAt !== null,
        },
      };
    }
    if (kind === "user") {
      const user = await prisma.user.findUnique({
        where: { id },
        select: {
          ...userSelect,
          createdAt: true,
          driverProfile: { select: { id: true } },
          merchantProfile: { select: { id: true } },
        },
      });
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
      return { kind: "user", partner: { ...user, suspended: user.suspendedAt !== null } };
    }
    throw new ApiError(400, "INVALID_KIND", "kind must be driver, merchant, or user.");
  });

  app.patch("/partners/:kind/:id", async (request) => {
    requireStaff(request, WRITE_ROLES);
    const { kind, id } = request.params as { kind: string; id: string };
    const input = patchSchema.parse(request.body);

    if (kind === "driver") {
      const driver = await prisma.driverProfile.findUnique({
        where: { id },
        select: { id: true, userId: true },
      });
      if (!driver) throw new ApiError(404, "NOT_FOUND", "Driver not found.");
      const { serviceTier, vehicleType, vehicleMake, vehicleModel, vehicleYear, vehicleColor, vehicleRegistration } = input;
      const data: Record<string, unknown> = {};
      if (serviceTier !== undefined) data.serviceTier = serviceTier;
      if (vehicleType !== undefined) data.vehicleType = vehicleType;
      if (vehicleMake !== undefined) data.vehicleMake = vehicleMake;
      if (vehicleModel !== undefined) data.vehicleModel = vehicleModel;
      if (vehicleYear !== undefined) data.vehicleYear = vehicleYear;
      if (vehicleColor !== undefined) data.vehicleColor = vehicleColor;
      if (vehicleRegistration !== undefined) data.vehicleRegistration = vehicleRegistration;
      if (Object.keys(data).length) {
        await prisma.driverProfile.update({ where: { id: driver.id }, data });
      }
      return { updated: true };
    }

    if (kind === "merchant") {
      const merchant = await prisma.merchantProfile.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
      const { category, isSponsored, featuredRank, acceptsOrders } = input;
      const data: Record<string, unknown> = {};
      if (category !== undefined) data.category = category;
      if (isSponsored !== undefined) data.isSponsored = isSponsored;
      if (featuredRank !== undefined) data.featuredRank = featuredRank;
      if (acceptsOrders !== undefined) data.acceptsOrders = acceptsOrders;
      if (Object.keys(data).length) {
        await prisma.merchantProfile.update({ where: { id: merchant.id }, data });
      }
      return { updated: true };
    }

    throw new ApiError(400, "INVALID_KIND", "kind must be driver or merchant for edits.");
  });

  app.post("/partners/:kind/:id/freeze", async (request) => {
    requireStaff(request, WRITE_ROLES);
    const { kind, id } = request.params as { kind: string; id: string };
    const { reason } = freezeSchema.parse(request.body);
    const userId = await resolvePartnerUserId(kind, id);
    await prisma.user.update({
      where: { id: userId },
      data: { suspendedAt: new Date(), suspensionReason: reason },
    });
    await recordAdminAudit(request, {
      action: "partner.freeze",
      entityType: kind,
      entityId: id,
      metadata: { reason },
    });
    return { suspended: true };
  });

  app.post("/partners/:kind/:id/unfreeze", async (request) => {
    requireStaff(request, WRITE_ROLES);
    const { kind, id } = request.params as { kind: string; id: string };
    const userId = await resolvePartnerUserId(kind, id);
    await prisma.user.update({
      where: { id: userId },
      data: { suspendedAt: null, suspensionReason: null },
    });
    await recordAdminAudit(request, {
      action: "partner.unfreeze",
      entityType: kind,
      entityId: id,
    });
    return { suspended: false };
  });
}

async function resolvePartnerUserId(kind: string, id: string): Promise<string> {
  if (kind === "user") {
    const user = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
    return user.id;
  }
  if (kind === "driver") {
    const driver = await prisma.driverProfile.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!driver) throw new ApiError(404, "NOT_FOUND", "Driver not found.");
    return driver.userId;
  }
  if (kind === "merchant") {
    const merchant = await prisma.merchantProfile.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
    return merchant.userId;
  }
  throw new ApiError(400, "INVALID_KIND", "kind must be driver, merchant, or user.");
}

const staffCreateSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(10).max(128),
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60),
    role: z.enum(STAFF_ROLE_VALUES as unknown as [Role, ...Role[]]),
    fleetPartnerId: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

const staffPatchSchema = z
  .object({
    role: z.enum(STAFF_ROLE_VALUES as unknown as [Role, ...Role[]]).optional(),
    suspended: z.boolean().optional(),
    suspensionReason: z.string().trim().min(3).max(300).optional(),
    fleetPartnerId: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict();

export async function adminStaffRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  app.get("/staff", async (request) => {
    requireStaff(request, SUPER_ADMIN_ONLY);
    const staff = await prisma.user.findMany({
      where: { roles: { hasSome: [...STAFF_ROLE_VALUES] } },
      select: {
        id: true,
        accountId: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        roles: true,
        suspendedAt: true,
        suspensionReason: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });
    return { staff };
  });

  app.post("/staff", async (request) => {
    requireStaff(request, SUPER_ADMIN_ONLY);
    const input = staffCreateSchema.parse(request.body);
    const email = input.email.toLowerCase();
    const existing = await prisma.user.findFirst({ where: { email } });
    if (existing) {
      throw new ApiError(409, "EMAIL_TAKEN", "A user with this email already exists.");
    }
    const passwordHash = await hashSecret(input.password);
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        roles: [input.role],
        ...(input.fleetPartnerId ? { fleetPartnerId: input.fleetPartnerId } : {}),
        emailVerifiedAt: new Date(),
        accountId: `VNX-STF${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      },
      select: {
        id: true, accountId: true, firstName: true, lastName: true,
        email: true, roles: true, createdAt: true,
      },
    });
    await prisma.staffProfile.create({
      data: { userId: user.id },
    });
    await prisma.dispatchAdminAudit.create({
      data: {
        adminUserId: request.user.sub,
        action: "STAFF_PROVISIONED",
        targetType: "USER",
        targetId: user.id,
        details: { email, role: input.role, accountId: user.accountId } as Prisma.InputJsonValue,
      },
    });
    return user;
  });

  app.patch("/staff/:userId", async (request) => {
    requireStaff(request, SUPER_ADMIN_ONLY);
    const { userId } = z.object({ userId: z.string().min(1).max(128) }).strict().parse(request.params);
    const input = staffPatchSchema.parse(request.body);
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, roles: true, suspendedAt: true },
    });
    if (!target) throw new ApiError(404, "NOT_FOUND", "Staff user not found.");
    const data: Prisma.UserUpdateInput = {};
    if (input.role !== undefined) data.roles = { set: [input.role] };
    if (input.fleetPartnerId !== undefined) {
      data.fleetPartner = input.fleetPartnerId
        ? { connect: { id: input.fleetPartnerId } }
        : { disconnect: true };
    }
    if (input.suspended !== undefined) {
      data.suspendedAt = input.suspended ? new Date() : null;
      data.suspensionReason = input.suspended ? (input.suspensionReason ?? "Disabled by administrator") : null;
    }
    const updated = await prisma.user.update({ where: { id: userId }, data, select: { id: true, roles: true, suspendedAt: true } });
    // Anti-bypass: never let a staff-role holder exist without a StaffProfile,
    // otherwise suspension/allowlist/2FA enforcement can be skipped.
    if (input.role !== undefined && isStaffRole(input.role)) {
      await prisma.staffProfile.upsert({
        where: { userId },
        update: {},
        create: { userId },
      });
    }
    await prisma.dispatchAdminAudit.create({
      data: {
        adminUserId: request.user.sub,
        action: "STAFF_UPDATED",
        targetType: "USER",
        targetId: userId,
        details: { role: input.role, suspended: input.suspended } as Prisma.InputJsonValue,
      },
    });
    return updated;
  });
}
