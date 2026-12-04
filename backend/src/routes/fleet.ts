import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Role } from "@prisma/client";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { requireIdempotencyKey } from "../idempotency.js";

const FLEET_OWNER_ROLES = [
  Role.FLEET_PARTNER_ADMIN,
  Role.SUPER_ADMIN,
  Role.ADMIN,
] as const;

const fleetCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    legalEntityType: z
      .enum(["LLC", "IE", "SOLE_PROPRIETOR", "OTHER"])
      .optional(),
    tin: z.string().regex(/^\d{8}$/).optional(),
    iban: z
      .string()
      .regex(/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/)
      .optional(),
    idramPhone: z.string().regex(/^\+374\d{8}$/).optional(),
  })
  .strict();

const fleetDriversSchema = z
  .object({
    driverProfileIds: z.array(z.string().trim().min(4).max(64)).max(500),
  })
  .strict();

const fleetPayoutSchema = z
  .object({
    amountAmd: z.number().int().min(500).max(50_000_000),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

function requireFleetOwner(roles: Role[]): void {
  if (!roles.some((r) => FLEET_OWNER_ROLES.includes(r as never))) {
    throw new ApiError(403, "FLEET_OWNER_REQUIRED", "Fleet owner access is required.");
  }
}

async function ownedFleet(fleetId: string, userId: string) {
  const fleet = await prisma.fleet.findUnique({
    where: { id: fleetId },
    include: { drivers: { select: { id: true, userId: true } } },
  });
  if (!fleet || fleet.ownerUserId !== userId) {
    throw new ApiError(404, "FLEET_NOT_FOUND", "Fleet not found.");
  }
  return fleet;
}

/** Single-pass wallet roll-up across every driver linked to the fleet. */
export async function fleetWalletSummary(fleetId: string) {
  const driverIds = (
    await prisma.driverProfile.findMany({
      where: { fleetId },
      select: { id: true },
    })
  ).map((d) => d.id);
  if (!driverIds.length) {
    return {
      driverCount: 0,
      availableBalanceAmd: 0,
      pendingCashCommissionAmd: 0,
      lastPayoutAt: null,
      drivers: [] as {
        driverProfileId: string;
        availableBalanceAmd: number;
        pendingCashCommissionAmd: number;
      }[],
    };
  }
  const [wallets, pendingSettlements, paidSettlements, lastPayouts, drivers] =
    await Promise.all([
      prisma.driverWallet.findMany({
        where: { driverProfileId: { in: driverIds } },
        select: { driverProfileId: true, escrowBalanceAmd: true, cashDebtAmd: true },
      }),
      prisma.driverWeeklySettlement.groupBy({
        by: ["driverProfileId"],
        where: { driverProfileId: { in: driverIds }, status: "AWAITING_BANK_TRANSFER" },
        _sum: { transferAmountAmd: true },
      }),
      prisma.driverWeeklySettlement.findFirst({
        where: { driverProfileId: { in: driverIds }, status: "PAID", paidAt: { not: null } },
        orderBy: { paidAt: "desc" },
        select: { paidAt: true },
      }),
      prisma.payoutRequest.findFirst({
        where: { driverProfileId: { in: driverIds }, status: "PAID", processedAt: { not: null } },
        orderBy: { processedAt: "desc" },
        select: { processedAt: true },
      }),
      prisma.driverProfile.findMany({
        where: { id: { in: driverIds } },
        select: {
          id: true,
          user: { select: { accountId: true, firstName: true, lastName: true } },
        },
      }),
    ]);
  const pendingByDriver = new Map(
    pendingSettlements.map((s) => [
      s.driverProfileId,
      s._sum.transferAmountAmd ?? 0,
    ]),
  );
  const walletByDriver = new Map(wallets.map((w) => [w.driverProfileId, w]));
  const perDriver = drivers.map((d) => {
    const w = walletByDriver.get(d.id);
    const escrow = w?.escrowBalanceAmd ?? 0;
    const debt = w?.cashDebtAmd ?? 0;
    return {
      driverProfileId: d.id,
      accountId: d.user.accountId,
      name: `${d.user.firstName} ${d.user.lastName}`.trim(),
      availableBalanceAmd: Math.max(0, escrow - debt),
      pendingCashCommissionAmd: pendingByDriver.get(d.id) ?? 0,
    };
  });
  const payoutTimes = [paidSettlements?.paidAt, lastPayouts?.processedAt]
    .filter((d): d is Date => d instanceof Date)
    .map((d) => d.getTime());
  return {
    driverCount: drivers.length,
    availableBalanceAmd: perDriver.reduce((a, d) => a + d.availableBalanceAmd, 0),
    pendingCashCommissionAmd: perDriver.reduce(
      (a, d) => a + d.pendingCashCommissionAmd,
      0,
    ),
    lastPayoutAt: payoutTimes.length
      ? new Date(Math.max(...payoutTimes)).toISOString()
      : null,
    drivers: perDriver,
  };
}

export async function fleetRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", app.authenticate);

  app.post("/fleets", async (request, reply) => {
    requireFleetOwner(request.user.roles);
    const input = fleetCreateSchema.parse(request.body);
    const fleet = await prisma.fleet.create({
      data: {
        name: input.name,
        ...(input.legalEntityType ? { legalEntityType: input.legalEntityType } : {}),
        ...(input.tin ? { tin: input.tin } : {}),
        ...(input.iban ? { iban: input.iban } : {}),
        ...(input.idramPhone ? { idramPhone: input.idramPhone } : {}),
        ownerUserId: request.user.sub,
      },
    });
    return reply.code(201).send({ fleet });
  });

  app.get("/fleets/mine", async (request) => {
    requireFleetOwner(request.user.roles);
    const fleets = await prisma.fleet.findMany({
      where: { ownerUserId: request.user.sub },
      include: {
        _count: { select: { drivers: true, payouts: true } },
        payouts: {
          orderBy: { createdAt: "desc" },
          take: 5,
          select: { id: true, amountAmd: true, status: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return {
      fleets: fleets.map((f) => ({
        id: f.id,
        name: f.name,
        legalEntityType: f.legalEntityType,
        tin: f.tin,
        iban: f.iban,
        idramPhone: f.idramPhone,
        driverCount: f._count.drivers,
        payoutCount: f._count.payouts,
        recentPayouts: f.payouts,
        createdAt: f.createdAt.toISOString(),
      })),
    };
  });

  app.get("/fleets/:fleetId", async (request) => {
    requireFleetOwner(request.user.roles);
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    const fleet = await ownedFleet(fleetId, request.user.sub);
    const wallet = await fleetWalletSummary(fleetId);
    return {
      fleet: {
        id: fleet.id,
        name: fleet.name,
        legalEntityType: fleet.legalEntityType,
        tin: fleet.tin,
        iban: fleet.iban,
        idramPhone: fleet.idramPhone,
        driverIds: fleet.drivers.map((d) => d.id),
      },
      wallet,
    };
  });

  app.patch("/fleets/:fleetId/drivers", async (request) => {
    requireFleetOwner(request.user.roles);
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    const input = fleetDriversSchema.parse(request.body);
    await ownedFleet(fleetId, request.user.sub);
    const result = await prisma.$transaction(async (tx) => {
      // Detach drivers currently in this fleet that are not in the new list.
      await tx.driverProfile.updateMany({
        where: { fleetId, id: { notIn: input.driverProfileIds } },
        data: { fleetId: null },
      });
      // Attach requested drivers; skip ones owned by a different fleet.
      const attachable = await tx.driverProfile.findMany({
        where: {
          id: { in: input.driverProfileIds },
          OR: [{ fleetId: null }, { fleetId }],
        },
        select: { id: true },
      });
      if (attachable.length) {
        await tx.driverProfile.updateMany({
          where: { id: { in: attachable.map((d) => d.id) } },
          data: { fleetId },
        });
      }
      return { attached: attachable.length };
    });
    return result;
  });

  app.get("/fleets/:fleetId/wallet", async (request) => {
    requireFleetOwner(request.user.roles);
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    await ownedFleet(fleetId, request.user.sub);
    return { wallet: await fleetWalletSummary(fleetId) };
  });

  app.post("/fleets/:fleetId/payouts", async (request, reply) => {
    requireFleetOwner(request.user.roles);
    await requireIdempotencyKey(request, "fleet-payout");
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    const input = fleetPayoutSchema.parse(request.body);
    const fleet = await ownedFleet(fleetId, request.user.sub);
    const wallet = await fleetWalletSummary(fleetId);
    const pendingPayouts = await prisma.fleetPayout.aggregate({
      where: { fleetId, status: "PENDING" },
      _sum: { amountAmd: true },
    });
    const withdrawable =
      wallet.availableBalanceAmd - (pendingPayouts._sum.amountAmd ?? 0);
    if (input.amountAmd > withdrawable) {
      throw new ApiError(
        409,
        "INSUFFICIENT_BALANCE",
        `Withdrawable fleet balance is ${withdrawable} ֏.`,
      );
    }
    const payout = await prisma.fleetPayout.create({
      data: {
        fleetId,
        amountAmd: input.amountAmd,
        destination: fleet.iban ?? fleet.idramPhone ?? null,
        ...(input.note ? { note: input.note } : {}),
      },
    });
    return reply.code(201).send({ payout });
  });

  app.get("/fleets/:fleetId/payouts", async (request) => {
    requireFleetOwner(request.user.roles);
    const { fleetId } = z
      .object({ fleetId: z.string().trim().min(4).max(64) })
      .parse(request.params);
    await ownedFleet(fleetId, request.user.sub);
    const payouts = await prisma.fleetPayout.findMany({
      where: { fleetId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return { payouts };
  });
}
