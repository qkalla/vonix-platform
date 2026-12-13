import {
  CatalogCategory,
  Prisma,
  Role,
  ServiceTier,
  VehicleType,
} from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hashSecret } from "../security.js";
import { decryptPII, encryptPII } from "../fieldCrypto.js";
import { z } from "zod";
import { prisma } from "../db.js";
import { recordAdminAudit } from "../audit.js";
import { ApiError } from "../errors.js";
import { ALL_STAFF_ROLES, assertStaffAccess, isStaffRole } from "../staffAccess.js";
import { redis } from "../redis.js";
import { encryptBankIban, normalizeAndValidateIban } from "../merchantBanking.js";
import { geocodeAddress } from "./places.js";
import { submitKycReviewCase } from "../kycReview.js";
import { deliveryZoneSchema } from "./partnerSuite.js";

/**
 * Queue a KycReviewCase for a freshly created partner so they surface in the
 * Verification Department queue immediately after OPS staff create them.
 * Runs in its own transaction and is best-effort: a KYC queueing failure must
 * never roll back a successfully created account.
 */
async function ensureKycReviewCase(
  userId: string,
  applicantRole: string,
): Promise<void> {
  try {
    await prisma.$transaction((tx) =>
      submitKycReviewCase(tx, {
        userId,
        source: "OFFICE_WALK_IN",
        applicantRole,
      }),
    );
  } catch {
    // Non-fatal: the account exists; the KYC officer can re-queue manually.
  }
}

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
  Role.KYC_ONBOARDING_OFFICER,
] as const;

const WRITE_ROLES = [
  Role.ADMIN,
  Role.SUPER_ADMIN,
  Role.OPERATIONS_AGENT,
  Role.OPERATIONS_MANAGER,
  Role.LIVE_OPS_LEAD,
  Role.SUPERVISOR,
  Role.FINANCE_OPS,
  Role.KYC_ONBOARDING_OFFICER,
] as const;

const SUPER_ADMIN_ONLY = [Role.SUPER_ADMIN] as const;

const STAFF_ROLE_VALUES: Role[] = [...ALL_STAFF_ROLES, Role.FLEET_PARTNER_ADMIN];

const STAFF_CREATE_HOURLY_LIMIT = 30;

/**
 * Department-based RBAC for staff-assisted account creation.
 * Admin/Super Admin and Operations Management can create both consumer and
 * partner accounts; User Operations / Support is consumer-only; Partner
 * Onboarding / Merchant & Fleet Ops is partner-only; every other department
 * is blocked unless an Admin granted an explicit permission.
 */
export const STAFF_DEPARTMENTS = [
  "OPERATIONS_MANAGEMENT",
  "USER_OPERATIONS",
  "PARTNER_ONBOARDING",
  "FINANCE",
  "MARKETING",
  "ANALYST",
] as const;
export type StaffDepartment = (typeof STAFF_DEPARTMENTS)[number];

export const STAFF_ACCOUNT_PERMISSIONS = ["users:create", "partners:create"] as const;

function staffCanCreateAccount(
  roles: readonly Role[],
  department: string | null,
  permissions: readonly string[],
  kind: "consumer" | "partner",
): boolean {
  if (roles.includes(Role.SUPER_ADMIN) || roles.includes(Role.ADMIN)) return true;
  const permission = kind === "consumer" ? "users:create" : "partners:create";
  if (permissions.includes(permission)) return true;
  if (department === "OPERATIONS_MANAGEMENT") return true;
  if (kind === "consumer" && department === "USER_OPERATIONS") return true;
  if (kind === "partner" && department === "PARTNER_ONBOARDING") return true;
  return false;
}

const PARTNER_ROLE_MAP = {
  ride_driver: Role.RIDE_DRIVER,
  cargo_driver: Role.CARGO_DRIVER,
  moped_courier: Role.MOPED_COURIER,
  restaurant: Role.RESTAURANT_OWNER,
  retail_shop: Role.PHARMA_BEAUTY_OWNER,
  grocery_store: Role.GROCERY_OWNER,
  pharmacy: Role.PHARMA_BEAUTY_OWNER,
  shop: Role.PHARMA_BEAUTY_OWNER,
  beauty: Role.PHARMA_BEAUTY_OWNER,
  fleet_partner: Role.FLEET_PARTNER_ADMIN,
} as const;
const MERCHANT_ROLE_CATEGORY = {
  restaurant: CatalogCategory.FOOD,
  grocery_store: CatalogCategory.GROCERY,
  pharmacy: CatalogCategory.PHARMACY,
  retail_shop: CatalogCategory.SHOP,
  shop: CatalogCategory.SHOP,
  beauty: CatalogCategory.BEAUTY,
} as const;

const DRIVER_PARTNER_ROLES = new Set([
  "ride_driver",
  "cargo_driver",
  "moped_courier",
]);

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com", "tempmail.com", "temp-mail.org", "10minutemail.com",
  "10minutemail.net", "guerrillamail.com", "guerrillamail.net",
  "yopmail.com", "trashmail.com", "trashmail.net", "getnada.com",
  "maildrop.cc", "throwawaymail.com", "sharklasers.com", "guerrillamail.org",
  "dispostable.com", "fakeinbox.com", "mintemail.com", "moakt.com",
  "emailondeck.com", "tempmailo.com", "burnermail.io", "inboxbear.com",
]);

const createAccountSchema = z
  .object({
    kind: z.enum(["consumer", "partner"]),
    partnerRole: z
      .enum([
        "ride_driver",
        "cargo_driver",
        "moped_courier",
        "restaurant",
        "retail_shop",
        "grocery_store",
        "pharmacy",
        "shop",
        "beauty",
        "fleet_partner",
      ])
      .optional(),
    email: z.string().trim().email().max(160),
    phone: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/, "Phone must be in E.164 format (e.g. +37499123456).")
      .optional(),
    password: z
      .string()
      .min(12)
      .max(128)
      .regex(/[a-z]/)
      .regex(/[A-Z]/)
      .regex(/\d/),
    firstName: z.string().trim().min(2).max(60),
    lastName: z.string().trim().min(2).max(60),
    businessName: z.string().trim().min(2).max(120).optional(),
    category: z.enum(CatalogCategory).optional(),
    address: z.string().trim().min(5).max(300).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    vehicleType: z.enum(VehicleType).optional(),
    vehicleMake: z.string().trim().min(1).max(40).optional(),
    vehicleModel: z.string().trim().min(1).max(60).optional(),
    vehicleRegistration: z.string().trim().min(2).max(32).optional(),
    vehicleColor: z.string().trim().min(1).max(40).optional(),
    vehicleYear: z.number().int().min(1990).max(2100).optional(),
    taxId: z.string().trim().min(3).max(32).optional(),
    fleetCapacity: z.number().int().min(0).max(100_000).optional(),
    registrationDetails: z.object({
      licenseNumber: z.string().trim().min(2).max(80).optional(),
      licenseExpiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      businessLicenseNumber: z.string().trim().min(2).max(80).optional(),
      pharmacyLicenseNumber: z.string().trim().min(2).max(80).optional(),
      openingHours: z.string().trim().min(3).max(1000).optional(),
      cargoCapacityKg: z.number().int().min(1).max(100_000).optional(),
      cargoCapacityM3: z.number().positive().max(10_000).optional(),
      commissionPercent: z.number().min(0).max(100).optional(),
      payoutPercent: z.number().min(0).max(100).optional(),
      revenueSplitPercent: z.number().min(0).max(100).optional(),
      merchantCommissionPercent: z.number().min(0).max(100).optional(),
      bankIban: z.string().trim().min(15).max(34).optional(),
      bankName: z.string().trim().min(2).max(120).optional(),
      ownerIdNumber: z.string().trim().min(3).max(40).optional(),
      subCategory: z.string().trim().min(2).max(80).optional(),
      defaultPrepMinutes: z.number().int().min(1).max(240).optional(),
      shopActivity: z.enum([
        "Clothing & Shoes",
        "Electronics & Smartphones",
        "Flowers & Bouquets",
        "Gifts, Souvenirs & Party",
        "Home Decor & Kitchenware",
        "Kids, Toys & Baby Gear",
        "Books, Stationery & Office",
        "Sports & Fitness",
        "Auto Parts & Accessories",
        "Jewelry, Watches & Optics",
        "Pet Shop",
        "Other / Else",
      ]).optional(),
    }).strict().optional(),
    reason: z.string().trim().min(5).max(500),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.kind === "consumer") {
      if (!input.phone) {
        ctx.addIssue({
          code: "custom",
          message: "Consumer accounts require a phone number in E.164 format.",
          path: ["phone"],
        });
      }
      return;
    }
    if (!input.phone) {
      ctx.addIssue({
        code: "custom",
        message: "Partner accounts require a phone number in E.164 format.",
        path: ["phone"],
      });
    }
    if (!input.partnerRole) return;
    const details = input.registrationDetails;
    if (DRIVER_PARTNER_ROLES.has(input.partnerRole)) {
      if (!input.vehicleType || !input.vehicleMake || !input.vehicleModel ||
          !input.vehicleRegistration || !input.vehicleColor) {
        ctx.addIssue({
          code: "custom",
          message: "Driver accounts require vehicle type, make, model, color and plate details.",
          path: ["vehicleType"],
        });
      }
    } else if (input.partnerRole === "fleet_partner") {
      if (!input.businessName || !input.taxId || !input.fleetCapacity) {
        ctx.addIssue({
          code: "custom",
          message: "Fleet accounts require company name, tax ID and vehicle capacity.",
          path: ["fleetCapacity"],
        });
      }
    } else if (
      !input.businessName ||
      !input.taxId ||
      !input.address ||
      (input.partnerRole === "shop" && !details?.shopActivity)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Merchant accounts require a business name, geocoded address and tax ID; shops also require an activity.",
        path: ["registrationDetails"],
      });
    }
  });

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
    ownerName: z.string().trim().min(2).max(120).nullable().optional(),
    ownerId: z.string().trim().min(3).max(40).nullable().optional(),
    taxId: z.string().trim().min(3).max(32).nullable().optional(),
    publicLegalInfo: z.boolean().optional(),
    phone: z.string().trim().regex(/^\+[1-9]\d{7,14}$/).nullable().optional(),
    email: z.string().trim().email().max(160).nullable().optional(),
    isSponsored: z.boolean().optional(),
    featuredRank: z.number().int().min(0).max(999).nullable().optional(),
    isPinned: z.boolean().optional(),
    pinRank: z.number().int().min(0).max(999).nullable().optional(),
    pinnedUntil: z.string().datetime().nullable().optional(),
    priorityScore: z.number().int().min(0).max(999).optional(),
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
  registeredSource: true,
  createdByStaffCode: true,
  createdByStaffName: true,
  createdByStaffDepartment: true,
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
              isPinned: true,
              pinRank: true,
              pinnedUntil: true,
              priorityScore: true,
              acceptsOrders: true,
              createdAt: true,
              user: { select: userSelect },
            },
            orderBy: [
              { isPinned: "desc" },
              { pinRank: { sort: "asc", nulls: "last" } },
              { isSponsored: "desc" },
              { featuredRank: { sort: "asc", nulls: "last" } },
              { priorityScore: "desc" },
              { createdAt: "desc" },
            ],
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
        registeredSource: d.user.registeredSource,
        createdByStaffName: d.user.createdByStaffName,
        createdByStaffCode: d.user.createdByStaffCode,
        createdByStaffDepartment: d.user.createdByStaffDepartment,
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
        isPinned: m.isPinned,
        pinRank: m.pinRank,
        pinnedUntil: m.pinnedUntil?.toISOString() ?? null,
        priorityScore: m.priorityScore,
        acceptsOrders: m.acceptsOrders,
        suspended: m.user.suspendedAt !== null,
        suspendedAt: m.user.suspendedAt?.toISOString() ?? null,
        suspensionReason: m.user.suspensionReason,
        registeredSource: m.user.registeredSource,
        createdByStaffName: m.user.createdByStaffName,
        createdByStaffCode: m.user.createdByStaffCode,
        createdByStaffDepartment: m.user.createdByStaffDepartment,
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
        registeredSource: u.registeredSource,
        createdByStaffName: u.createdByStaffName,
        createdByStaffCode: u.createdByStaffCode,
        createdByStaffDepartment: u.createdByStaffDepartment,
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
      const partnerDocuments = await prisma.partnerDocument.findMany({
        where: { userId: driver.user.id },
        select: {
          id: true,
          kind: true,
          originalName: true,
          contentType: true,
          sizeBytes: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return {
        kind: "driver",
        partner: {
          ...driver,
          partnerDocuments,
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
          taxRegistrationNumber: true,
          storeSettings: true,
          isVerified: true,
          verificationStatus: true,
          verificationReason: true,
          isSponsored: true,
          featuredRank: true,
          isPinned: true,
          pinRank: true,
          pinnedUntil: true,
          priorityScore: true,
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
      const settings =
        merchant.storeSettings &&
        typeof merchant.storeSettings === "object" &&
        !Array.isArray(merchant.storeSettings)
          ? (merchant.storeSettings as Record<string, unknown>)
          : {};
      const ownerId =
        typeof settings.ownerIdNumber === "string"
          ? decryptPII(settings.ownerIdNumber)
          : null;
      const ownerName =
        typeof settings.ownerFullName === "string" && settings.ownerFullName.trim()
          ? settings.ownerFullName
          : `${merchant.user.firstName} ${merchant.user.lastName}`.trim();
      const partnerDocuments = await prisma.partnerDocument.findMany({
        where: { userId: merchant.user.id },
        select: {
          id: true,
          kind: true,
          originalName: true,
          contentType: true,
          sizeBytes: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return {
        kind: "merchant",
        partner: {
          ...merchant,
          ownerName,
          ownerId,
          taxId: decryptPII(merchant.taxRegistrationNumber),
          phone: merchant.user.phone,
          email: merchant.user.email,
          storeSettings: undefined,
          partnerDocuments,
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
          fleetPartnerId: true,
        },
      });
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
      const partnerDocuments = await prisma.partnerDocument.findMany({
        where: { userId: user.id },
        select: {
          id: true,
          kind: true,
          originalName: true,
          contentType: true,
          sizeBytes: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      });
      return {
        kind: "user",
        partner: {
          ...user,
          partnerDocuments,
          isPartner: Boolean(user.driverProfile || user.merchantProfile || user.fleetPartnerId),
          suspended: user.suspendedAt !== null,
        },
      };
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
        select: { id: true, userId: true, storeSettings: true },
      });
      if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
      const {
        category,
        ownerName,
        ownerId,
        taxId,
        phone,
        email,
        publicLegalInfo,
        isSponsored,
        featuredRank,
        isPinned,
        pinRank,
        pinnedUntil,
        priorityScore,
        acceptsOrders,
      } = input;
      const data: Prisma.MerchantProfileUpdateInput = {};
      if (category !== undefined) data.category = category;
      const settings =
        merchant.storeSettings &&
        typeof merchant.storeSettings === "object" &&
        !Array.isArray(merchant.storeSettings)
          ? { ...(merchant.storeSettings as Record<string, unknown>) }
          : {};
      let settingsChanged = false;
      if (ownerName !== undefined) {
        settings.ownerFullName = ownerName;
        settingsChanged = true;
      }
      if (publicLegalInfo !== undefined) {
        settings.publicLegalInfo = publicLegalInfo;
        settingsChanged = true;
      }
      if (ownerId !== undefined) {
        settings.ownerIdNumber = ownerId ? encryptPII(ownerId) : null;
        settingsChanged = true;
      }
      if (settingsChanged) {
        data.storeSettings = settings as Prisma.InputJsonValue;
      }
      if (taxId !== undefined) {
        data.taxRegistrationNumber = taxId ? encryptPII(taxId) : null;
      }
      if (isSponsored !== undefined) data.isSponsored = isSponsored;
      if (featuredRank !== undefined) data.featuredRank = featuredRank;
      if (isPinned !== undefined) {
        data.isPinned = isPinned;
        data.pinnedById = isPinned ? request.user.sub : null;
        data.pinnedAt = isPinned ? new Date() : null;
        if (!isPinned) {
          data.pinRank = null;
          data.pinnedUntil = null;
        }
      }
      if (pinRank !== undefined) data.pinRank = pinRank;
      if (pinnedUntil !== undefined) {
        data.pinnedUntil = pinnedUntil ? new Date(pinnedUntil) : null;
      }
      if (priorityScore !== undefined) {
        data.priorityScore = priorityScore;
        data.priorityUpdatedById = request.user.sub;
        data.priorityUpdatedAt = new Date();
      }
      if (acceptsOrders !== undefined) data.acceptsOrders = acceptsOrders;
      if (Object.keys(data).length) {
        await prisma.merchantProfile.update({ where: { id: merchant.id }, data });
      }
      if (phone !== undefined || email !== undefined) {
        await prisma.user.update({
          where: { id: merchant.userId },
          data: {
            ...(phone !== undefined ? { phone } : {}),
            ...(email !== undefined ? { email } : {}),
          },
        });
      }
      if (ownerName !== undefined || ownerId !== undefined || taxId !== undefined || phone !== undefined || email !== undefined) {
        await recordAdminAudit(request, {
          action: "merchant.legal_profile.update",
          entityType: "MerchantProfile",
          entityId: merchant.id,
          metadata: {
            changed: [
              ...(ownerName !== undefined ? ["ownerName"] : []),
              ...(ownerId !== undefined ? ["ownerId"] : []),
              ...(taxId !== undefined ? ["taxId"] : []),
              ...(phone !== undefined ? ["phone"] : []),
              ...(email !== undefined ? ["email"] : []),
              ...(publicLegalInfo !== undefined ? ["publicLegalInfo"] : []),
            ],
          },
        });
      }
      if (Object.keys(data).length) {
        if (
          isPinned !== undefined ||
          pinRank !== undefined ||
          pinnedUntil !== undefined ||
          priorityScore !== undefined
        ) {
          await recordAdminAudit(request, {
            action:
              isPinned === false
                ? "merchant.unpin"
                : isPinned === true
                  ? "merchant.pin"
                  : "merchant.pin.update",
            entityType: "MerchantProfile",
            entityId: merchant.id,
            metadata: {
              ...(isPinned !== undefined ? { isPinned } : {}),
              ...(pinRank !== undefined ? { pinRank } : {}),
              ...(pinnedUntil !== undefined ? { pinnedUntil } : {}),
              ...(priorityScore !== undefined ? { priorityScore } : {}),
            },
          });
        }
      }
      return { updated: true };
    }

    throw new ApiError(400, "INVALID_KIND", "kind must be driver or merchant for edits.");
  });

  app.get("/merchants/:id/delivery-zone", async (request) => {
    requireStaff(request, READ_ROLES);
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(request.params);
    const branchId = (request.query as { branchId?: string })?.branchId;
    const branch = await prisma.merchantBranch.findFirst({
      where: {
        merchantId: id,
        isActive: true,
        ...(branchId ? { id: branchId } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        deliveryRadiusKm: true,
        deliveryZonePolygon: true,
        deliveryFeeTiers: true,
      },
    });
    if (!branch) {
      throw new ApiError(404, "BRANCH_NOT_FOUND", "This merchant has no active branch.");
    }
    return {
      deliveryZone: {
        branchId: branch.id,
        name: branch.name,
        address: branch.address,
        center: { lat: Number(branch.latitude), lng: Number(branch.longitude) },
        deliveryRadiusKm: Number(branch.deliveryRadiusKm ?? 5),
        deliveryZonePolygon: branch.deliveryZonePolygon ?? null,
        deliveryFeeTiers: branch.deliveryFeeTiers ?? null,
      },
    };
  });

  app.put("/merchants/:id/delivery-zone", async (request) => {
    requireStaff(request, WRITE_ROLES);
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(request.params);
    const input = deliveryZoneSchema.parse(request.body);
    const branch = await prisma.merchantBranch.findFirst({
      where: {
        merchantId: id,
        isActive: true,
        ...(input.branchId ? { id: input.branchId } : {}),
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiError(404, "BRANCH_NOT_FOUND", "This merchant has no active branch.");
    }
    await prisma.merchantBranch.update({
      where: { id: branch.id },
      data: {
        deliveryRadiusKm: input.deliveryRadiusKm,
        deliveryZonePolygon: input.deliveryZonePolygon
          ? (input.deliveryZonePolygon as Prisma.InputJsonValue)
          : Prisma.DbNull,
        deliveryFeeTiers: input.deliveryFeeTiers
          ? (input.deliveryFeeTiers as Prisma.InputJsonValue)
          : Prisma.DbNull,
      },
    });
    await recordAdminAudit(request, {
      action: "merchant.delivery_zone.update",
      entityType: "MerchantBranch",
      entityId: branch.id,
      metadata: {
        deliveryRadiusKm: input.deliveryRadiusKm,
        hasPolygon: Boolean(input.deliveryZonePolygon),
        tierCount: input.deliveryFeeTiers?.length ?? 0,
      },
    });
    return { ok: true, branchId: branch.id };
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

  app.post("/partners/create-account", async (request) => {
    requireStaff(request, WRITE_ROLES);
    const input = createAccountSchema.parse(request.body);
    const email = input.email.toLowerCase();
    const emailDomain = email.split("@")[1] ?? "";
    if (DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      throw new ApiError(
        422,
        "DISPOSABLE_EMAIL",
        "Disposable or temporary email addresses cannot be used.",
      );
    }

    // Per-staff hourly creation limit — blocks bulk fake-account spam even
    // by an authorized operator.
    const staffUserId = request.user.sub;
    const rateKey = `staff:create-account:${staffUserId}`;
    const creations = await redis.incr(rateKey);
    if (creations === 1) await redis.expire(rateKey, 3600);
    if (creations > STAFF_CREATE_HOURLY_LIMIT) {
      throw new ApiError(
        429,
        "STAFF_CREATE_RATE_LIMITED",
        "Hourly account creation limit reached. Try again later.",
      );
    }

    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { email },
          ...(input.phone ? [{ phone: input.phone }] : []),
        ],
      },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(
        409,
        "ACCOUNT_EXISTS",
        "An account with this email or phone number already exists.",
      );
    }

    const staffUser = await prisma.user.findUnique({
      where: { id: staffUserId },
      select: {
        firstName: true,
        lastName: true,
        roles: true,
        staffProfile: {
          select: {
            employeeCode: true,
            department: true,
            permissions: true,
          },
        },
      },
    });
    const staffDepartment = staffUser?.staffProfile?.department ?? null;
    const staffPermissions = staffUser?.staffProfile?.permissions ?? [];
    if (
      !staffCanCreateAccount(
        staffUser?.roles ?? request.user.roles ?? [],
        staffDepartment,
        staffPermissions,
        input.kind,
      )
    ) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        input.kind === "consumer"
          ? "Your department cannot create consumer accounts."
          : "Your department cannot create partner accounts.",
      );
    }
    const provenance = {
      registeredSource: "OPS_STAFF",
      createdByStaffId: staffUserId,
      createdByStaffCode: staffUser?.staffProfile?.employeeCode ?? null,
      createdByStaffName: staffUser
        ? `${staffUser.firstName} ${staffUser.lastName}`.trim()
        : null,
      createdByStaffDepartment: staffDepartment,
    };
    const now = new Date();

    if (input.kind === "consumer") {
      const user = await prisma.user.create({
        data: {
          accountId: `VNX-OPS${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
          email,
          ...(input.phone ? { phone: input.phone } : {}),
          passwordHash: await hashSecret(input.password),
          firstName: input.firstName,
          lastName: input.lastName,
          roles: [Role.CLIENT],
          emailVerifiedAt: now,
          phoneVerifiedAt: input.phone ? now : null,
          verificationStatus: "VERIFIED",
          clientProfile: { create: {} },
          ...provenance,
        },
        select: { id: true, accountId: true, email: true, roles: true },
      });
      await recordAdminAudit(request, {
        action: "account.create_staff",
        entityType: "user",
        entityId: user.id,
        metadata: {
          kind: "consumer",
          staffDepartment,
          registeredSource: "OPS_STAFF",
          reason: input.reason,
        },
      });
      return { kind: "user", account: user };
    }

    const partnerRole = input.partnerRole;
    if (!partnerRole) {
      throw new ApiError(400, "PARTNER_ROLE_REQUIRED", "Select a partner role.");
    }
    const role = PARTNER_ROLE_MAP[partnerRole];
    const isDriver = DRIVER_PARTNER_ROLES.has(partnerRole);
    const registrationDetails = {
      ...input.registrationDetails,
      ...(input.taxId ? { taxId: input.taxId } : {}),
      ...(input.fleetCapacity !== undefined
        ? { fleetCapacity: input.fleetCapacity }
        : {}),
      // Mirror the first-class columns that KYC submit / Auto-Fill OCR / Inspect
      // read, so an OPS-created partner's encrypted details are always a complete
      // object (never missing business/address/geo fields).
      ...(input.businessName ? { businessName: input.businessName } : {}),
      ...(input.address ? { businessAddress: input.address } : {}),
      ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
      ...(input.longitude !== undefined ? { longitude: input.longitude } : {}),
      ownerName: `${input.firstName} ${input.lastName}`.trim(),
      email,
      ...(input.phone ? { phone: input.phone } : {}),
    };
    const registrationDetailsEncrypted = encryptPII(
      JSON.stringify(registrationDetails),
    );
    if (isDriver) {
      const user = await prisma.user.create({
        data: {
          accountId: `VNX-OPS${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
          email,
          ...(input.phone ? { phone: input.phone } : {}),
          passwordHash: await hashSecret(input.password),
          firstName: input.firstName,
          lastName: input.lastName,
          roles: [role],
          emailVerifiedAt: now,
          phoneVerifiedAt: input.phone ? now : null,
          verificationStatus: "UNVERIFIED",
          opsRegistrationDetailsEncrypted: registrationDetailsEncrypted,
          driverProfile: {
            create: {
              isVerified: false,
              verificationStatus: "UNVERIFIED",
              partnerAgreementAcceptedAt: now,
              partnerAgreementVersion: "OPS_STAFF",
              ...(input.vehicleType ? { vehicleType: input.vehicleType } : {}),
              ...(input.vehicleMake ? { vehicleMake: input.vehicleMake } : {}),
              ...(input.vehicleModel ? { vehicleModel: input.vehicleModel } : {}),
              ...(input.vehicleYear ? { vehicleYear: input.vehicleYear } : {}),
              ...(input.vehicleRegistration
                ? { vehicleRegistration: input.vehicleRegistration }
                : {}),
              ...(input.vehicleColor ? { vehicleColor: input.vehicleColor } : {}),
            },
          },
          ...provenance,
        },
        select: { id: true, accountId: true, email: true, roles: true },
      });
      await recordAdminAudit(request, {
        action: "account.create_staff",
        entityType: "driver",
        entityId: user.id,
        metadata: {
          kind: "partner",
          partnerRole,
          staffDepartment,
          reason: input.reason,
        },
      });
      await ensureKycReviewCase(user.id, partnerRole);
      return { kind: "driver", account: user };
    }

    // Fleet partner — org record + portal login linked via fleetPartnerId.
    if (partnerRole === "fleet_partner") {
      if (!input.businessName) {
        throw new ApiError(
          422,
          "FLEET_NAME_REQUIRED",
          "Fleet company name is required for fleet partner accounts.",
        );
      }
      const passwordHash = await hashSecret(input.password);
      const { fleet, user } = await prisma.$transaction(async (tx) => {
        const fleet = await tx.fleetPartner.create({
          data: {
            name: input.businessName!,
            contactName: `${input.firstName} ${input.lastName}`.trim(),
            phone: input.phone ?? null,
            email,
            taxRegistrationNumber: encryptPII(input.taxId!),
            verificationStatus: "UNVERIFIED",
            isVerified: false,
            isActive: false,
            ...(input.fleetCapacity !== undefined
              ? { fleetCapacity: input.fleetCapacity }
              : {}),
          },
        });
        const user = await tx.user.create({
          data: {
            accountId: `VNX-OPS${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
            email,
            ...(input.phone ? { phone: input.phone } : {}),
            passwordHash,
            firstName: input.firstName,
            lastName: input.lastName,
            roles: [role],
            emailVerifiedAt: now,
            phoneVerifiedAt: input.phone ? now : null,
            verificationStatus: "UNVERIFIED",
            opsRegistrationDetailsEncrypted: registrationDetailsEncrypted,
            fleetPartnerId: fleet.id,
            ...provenance,
          },
          select: { id: true, accountId: true, email: true, roles: true },
        });
        return { fleet, user };
      });
      await recordAdminAudit(request, {
        action: "account.create_staff",
        entityType: "fleet_partner",
        entityId: fleet.id,
        metadata: {
          kind: "partner",
          partnerRole,
          staffDepartment,
          reason: input.reason,
        },
      });
      await ensureKycReviewCase(user.id, partnerRole);
      return { kind: "fleet", account: user, fleetPartnerId: fleet.id };
    }

    // Merchant partner — requires a real business identity.
    if (
      !input.businessName ||
      !input.category ||
      !input.address ||
      (input.latitude === undefined) !== (input.longitude === undefined)
    ) {
      throw new ApiError(
        422,
        "MERCHANT_DETAILS_REQUIRED",
        "Business name, category and address are required; provide both coordinates or neither.",
      );
    }
    const coordinates =
      input.latitude !== undefined && input.longitude !== undefined
        ? { lat: input.latitude, lng: input.longitude }
        : await geocodeAddress(input.address);
    const category = MERCHANT_ROLE_CATEGORY[
      partnerRole as keyof typeof MERCHANT_ROLE_CATEGORY
    ];
    if (!category) {
      throw new ApiError(400, "INVALID_PARTNER_ROLE", "Unsupported merchant role.");
    }
    let encryptedBankIban: string | undefined;
    if (input.registrationDetails?.bankIban) {
      try {
        encryptedBankIban = encryptBankIban(
          normalizeAndValidateIban(input.registrationDetails.bankIban),
        );
      } catch (error) {
        throw new ApiError(
          422,
          "INVALID_MERCHANT_IBAN",
          error instanceof Error ? error.message : "Enter a valid IBAN.",
        );
      }
    }
    const user = await prisma.user.create({
      data: {
        accountId: `VNX-OPS${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        email,
        ...(input.phone ? { phone: input.phone } : {}),
        passwordHash: await hashSecret(input.password),
        firstName: input.firstName,
        lastName: input.lastName,
        roles: [role],
        emailVerifiedAt: now,
        phoneVerifiedAt: input.phone ? now : null,
        verificationStatus: "UNVERIFIED",
        opsRegistrationDetailsEncrypted: registrationDetailsEncrypted,
        merchantProfile: {
          create: {
            businessName: input.businessName,
            category,
            address: input.address,
            latitude: coordinates.lat,
            longitude: coordinates.lng,
            branches: {
              create: {
                name: input.businessName,
                address: input.address,
                latitude: coordinates.lat,
                longitude: coordinates.lng,
                resolvedAddress: input.address,
              },
            },
            ...(input.taxId
              ? { taxRegistrationNumber: encryptPII(input.taxId) }
              : {}),
            ...(encryptedBankIban ? { bankIban: encryptedBankIban } : {}),
            storeSettings: {
              ownerFullName: `${input.firstName} ${input.lastName}`.trim(),
              ...(input.registrationDetails?.ownerIdNumber
                ? { ownerIdNumber: encryptPII(input.registrationDetails.ownerIdNumber) }
                : {}),
              ...(input.registrationDetails?.openingHours
                ? { openingHours: input.registrationDetails.openingHours }
                : {}),
              ...(input.registrationDetails?.shopActivity
                ? { shopActivity: input.registrationDetails.shopActivity }
                : {}),
              ...(input.phone ? { storePhone: input.phone } : {}),
              businessEmail: email,
            } satisfies Prisma.InputJsonValue,
            isVerified: false,
            verificationStatus: "UNVERIFIED",
            acceptsOrders: false,
            serviceAgreementAcceptedAt: now,
            serviceAgreementVersion: "OPS_STAFF",
          },
        },
        ...provenance,
      },
      select: { id: true, accountId: true, email: true, roles: true },
    });
    const createdMerchant = await prisma.merchantProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (!createdMerchant) {
      throw new ApiError(
        500,
        "MERCHANT_PROFILE_CREATION_FAILED",
        "The merchant profile was not created.",
      );
    }
    await prisma.$executeRaw`
      UPDATE "MerchantProfile"
      SET "location" = ST_SetSRID(ST_MakePoint(${coordinates.lng}, ${coordinates.lat}), 4326)
      WHERE "id" = ${createdMerchant.id}
    `;
    await recordAdminAudit(request, {
      action: "account.create_staff",
      entityType: "merchant",
      entityId: user.id,
      metadata: {
        kind: "partner",
        partnerRole,
        category,
        staffDepartment,
        reason: input.reason,
      },
    });
    await ensureKycReviewCase(user.id, partnerRole);
    return { kind: "merchant", account: user };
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
    department: z.enum(STAFF_DEPARTMENTS).optional(),
    permissions: z.array(z.enum(STAFF_ACCOUNT_PERMISSIONS)).max(4).optional(),
    maxDailyKycApprovals: z.number().int().min(0).max(10_000).nullable().optional(),
    maxRefundOrCreditAmd: z.number().int().min(0).max(100_000_000).nullable().optional(),
    maxPromoDiscountPercent: z.number().int().min(0).max(100).nullable().optional(),
    maxHourlyAccountCreations: z.number().int().min(0).max(10_000).nullable().optional(),
  })
  .strict();

const staffPatchSchema = z
  .object({
    role: z.enum(STAFF_ROLE_VALUES as unknown as [Role, ...Role[]]).optional(),
    suspended: z.boolean().optional(),
    suspensionReason: z.string().trim().min(3).max(300).optional(),
    fleetPartnerId: z.string().trim().min(1).max(64).nullable().optional(),
    department: z.enum(STAFF_DEPARTMENTS).nullable().optional(),
    permissions: z.array(z.enum(STAFF_ACCOUNT_PERMISSIONS)).max(4).optional(),
    maxDailyKycApprovals: z.number().int().min(0).max(10_000).nullable().optional(),
    maxRefundOrCreditAmd: z.number().int().min(0).max(100_000_000).nullable().optional(),
    maxPromoDiscountPercent: z.number().int().min(0).max(100).nullable().optional(),
    maxHourlyAccountCreations: z.number().int().min(0).max(10_000).nullable().optional(),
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
        staffProfile: {
          select: {
            employeeCode: true,
            department: true,
            permissions: true,
            maxDailyKycApprovals: true,
            maxRefundOrCreditAmd: true,
            maxPromoDiscountPercent: true,
            maxHourlyAccountCreations: true,
            kycApprovalsToday: true,
          },
        },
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
      data: {
        userId: user.id,
        ...(input.department ? { department: input.department } : {}),
        ...(input.permissions ? { permissions: input.permissions } : {}),
        maxDailyKycApprovals: input.maxDailyKycApprovals ?? null,
        maxRefundOrCreditAmd: input.maxRefundOrCreditAmd ?? null,
        maxPromoDiscountPercent: input.maxPromoDiscountPercent ?? null,
        maxHourlyAccountCreations: input.maxHourlyAccountCreations ?? null,
      },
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
    const staffLimitFields = {
      ...(input.maxDailyKycApprovals !== undefined ? { maxDailyKycApprovals: input.maxDailyKycApprovals } : {}),
      ...(input.maxRefundOrCreditAmd !== undefined ? { maxRefundOrCreditAmd: input.maxRefundOrCreditAmd } : {}),
      ...(input.maxPromoDiscountPercent !== undefined ? { maxPromoDiscountPercent: input.maxPromoDiscountPercent } : {}),
      ...(input.maxHourlyAccountCreations !== undefined ? { maxHourlyAccountCreations: input.maxHourlyAccountCreations } : {}),
    };
    if (input.department !== undefined || input.permissions !== undefined || Object.keys(staffLimitFields).length > 0) {
      await prisma.staffProfile.upsert({
        where: { userId },
        update: {
          ...staffLimitFields,
          ...(input.department !== undefined
            ? { department: input.department }
            : {}),
          ...(input.permissions !== undefined
            ? { permissions: input.permissions }
            : {}),
        },
        create: {
          userId,
          ...(input.department ? { department: input.department } : {}),
          ...(input.permissions ? { permissions: input.permissions } : {}),
          ...staffLimitFields,
        },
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
