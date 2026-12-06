import type { FastifyInstance, FastifyRequest } from "fastify";
import { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db.js";
import { ApiError } from "../errors.js";
import { assertStaffAccess } from "../staffAccess.js";
import { getDeletionEligibility } from "../accountLifecycle.js";

const FINANCE_STAFF = [
  Role.SUPER_ADMIN,
  Role.ADMIN,
  Role.FINANCE_MANAGER,
  Role.FINANCE_ACCOUNTANT,
  Role.FINANCE_OPS,
] as const;

const CREDIT_LIMIT_STAFF = [Role.SUPER_ADMIN, Role.ADMIN, Role.FINANCE_MANAGER] as const;

function requireRoles(request: FastifyRequest, roles: readonly Role[]): void {
  if (!request.user?.roles.some((role) => roles.includes(role))) {
    throw new ApiError(403, "FORBIDDEN", "This action requires a finance staff role.");
  }
}

const debtPaySchema = z
  .object({
    amountAmd: z.number().int().min(1).max(10_000_000),
    method: z.enum(["CARD", "BANK_TRANSFER", "CASH", "WALLET"]).default("CARD"),
    reference: z.string().trim().max(120).optional(),
  })
  .strict();

const settleDebtSchema = z
  .object({
    amountAmd: z.number().int().min(1).max(10_000_000),
    method: z.enum(["CARD", "BANK_TRANSFER", "CASH", "WALLET"]).default("BANK_TRANSFER"),
    receiptReference: z.string().trim().min(3).max(160),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

const creditLimitSchema = z
  .object({ creditLimitAmd: z.number().int().min(0).max(10_000_000) })
  .strict();

const accountQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(120).optional(),
    blocked: z.enum(["true", "false"]).optional(),
    pendingDeletion: z.enum(["true", "false"]).optional(),
    take: z.coerce.number().int().min(1).max(200).default(100),
    skip: z.coerce.number().int().min(0).default(0),
  })
  .strict();

/** Recompute debtBlocked after a balance change. */
async function refreshDebtBlocked(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { outstandingDebtAmd: true, creditLimitAmd: true },
  });
  if (!user) return;
  const shouldBlock = user.outstandingDebtAmd >= user.creditLimitAmd && user.outstandingDebtAmd > 0;
  await tx.user.updateMany({
    where: { id: userId, debtBlocked: { not: shouldBlock } },
    data: { debtBlocked: shouldBlock },
  });
}

export async function financeRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
  });

  app.get("/debt", async (request) => {
    const eligibility = await getDeletionEligibility(request.user.sub);
    return {
      outstandingDebtAmd: eligibility.outstandingDebtAmd,
      creditLimitAmd: eligibility.creditLimitAmd,
      debtBlocked: eligibility.debtBlocked,
      pendingPayoutAmd: eligibility.pendingPayoutAmd,
      debtStatement: eligibility.debtStatement,
    };
  });

  /** User-initiated debt settlement (card / bank transfer / in-office cash). */
  app.post("/debt/pay", async (request) => {
    const input = debtPaySchema.parse(request.body ?? {});
    const userId = request.user.sub;
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { outstandingDebtAmd: true },
      });
      if (!user) throw new ApiError(404, "USER_NOT_FOUND", "Account not found.");
      if (user.outstandingDebtAmd <= 0) {
        throw new ApiError(409, "NO_OUTSTANDING_DEBT", "There is no outstanding debt to pay.");
      }
      const applied = Math.min(input.amountAmd, user.outstandingDebtAmd);
      await tx.accountLedgerEntry.create({
        data: {
          accountId: userId,
          accountType: "USER",
          userId,
          kind: "DEBT_PAYMENT_RECEIVED",
          amountAmd: -applied,
          reference: input.reference ?? null,
          metadata: { method: input.method, selfService: true },
          createdById: userId,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { outstandingDebtAmd: { decrement: applied } },
      });
      await refreshDebtBlocked(tx, userId);
      return { appliedAmd: applied, remainingDebtAmd: user.outstandingDebtAmd - applied };
    });
    return result;
  });
}

export async function adminFinanceRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    await app.authenticate(request);
    await assertStaffAccess(request);
  });

  /** Accounts with live debt / credit-limit / deletion status. */
  app.get("/accounts", async (request) => {
    requireRoles(request, FINANCE_STAFF);
    const query = accountQuerySchema.parse(request.query ?? {});
    const where: Prisma.UserWhereInput = {
      ...(query.q
        ? {
            OR: [
              { id: { contains: query.q, mode: "insensitive" } },
              { firstName: { contains: query.q, mode: "insensitive" } },
              { lastName: { contains: query.q, mode: "insensitive" } },
              { email: { contains: query.q, mode: "insensitive" } },
              { phone: { contains: query.q } },
            ],
          }
        : {}),
      ...(query.blocked === "true" ? { debtBlocked: true } : {}),
      ...(query.blocked === "false" ? { debtBlocked: false } : {}),
      ...(query.pendingDeletion === "true" ? { deletionStatus: "PENDING_DELETION" } : {}),
      ...(query.pendingDeletion === "false" ? { deletionStatus: { not: "PENDING_DELETION" } } : {}),
    };
    const [accounts, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { outstandingDebtAmd: "desc" },
        take: query.take,
        skip: query.skip,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          outstandingDebtAmd: true,
          creditLimitAmd: true,
          pendingPayoutAmd: true,
          debtBlocked: true,
          deletionStatus: true,
          deletionRequestedAt: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);
    return { accounts, total };
  });

  app.get("/accounts/:id/ledger", async (request) => {
    requireRoles(request, FINANCE_STAFF);
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(request.params);
    const entries = await prisma.accountLedgerEntry.findMany({
      where: { accountId: id },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        accountType: true,
        kind: true,
        amountAmd: true,
        reference: true,
        metadata: true,
        createdById: true,
        createdAt: true,
      },
    });
    return { entries };
  });

  /** Record a verified office debt settlement (cash/bank receipt). */
  app.post("/accounts/:id/settle-debt", async (request) => {
    requireRoles(request, FINANCE_STAFF);
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(request.params);
    const input = settleDebtSchema.parse(request.body ?? {});
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id },
        select: { outstandingDebtAmd: true },
      });
      if (!user) throw new ApiError(404, "USER_NOT_FOUND", "Account not found.");
      if (user.outstandingDebtAmd <= 0) {
        throw new ApiError(409, "NO_OUTSTANDING_DEBT", "This account has no outstanding debt.");
      }
      const applied = Math.min(input.amountAmd, user.outstandingDebtAmd);
      await tx.accountLedgerEntry.create({
        data: {
          accountId: id,
          accountType: "USER",
          userId: id,
          kind: "DEBT_PAYMENT_RECEIVED",
          amountAmd: -applied,
          reference: input.receiptReference,
          metadata: {
            method: input.method,
            note: input.note ?? null,
            settledByStaffId: request.user.sub,
          },
          createdById: request.user.sub,
        },
      });
      await tx.user.update({
        where: { id },
        data: { outstandingDebtAmd: { decrement: applied } },
      });
      await refreshDebtBlocked(tx, id);
      await tx.dispatchAdminAudit.create({
        data: {
          adminUserId: request.user.sub,
          action: "DEBT_SETTLED",
          targetType: "USER",
          targetId: id,
          details: {
            amountAmd: applied,
            method: input.method,
            receiptReference: input.receiptReference,
            remainingDebtAmd: user.outstandingDebtAmd - applied,
          },
        },
      });
      return { appliedAmd: applied, remainingDebtAmd: user.outstandingDebtAmd - applied };
    });
    return result;
  });

  /** Configure per-account credit limit (drives DEBT_LIMIT_EXCEEDED). */
  app.patch("/accounts/:id/credit-limit", async (request) => {
    requireRoles(request, CREDIT_LIMIT_STAFF);
    const { id } = z.object({ id: z.string().min(1).max(128) }).parse(request.params);
    const input = creditLimitSchema.parse(request.body ?? {});
    const user = await prisma.user.update({
      where: { id },
      data: { creditLimitAmd: input.creditLimitAmd },
      select: { id: true, outstandingDebtAmd: true, creditLimitAmd: true, debtBlocked: true },
    });
    await prisma.$transaction(async (tx) => {
      await refreshDebtBlocked(tx, id);
      await tx.dispatchAdminAudit.create({
        data: {
          adminUserId: request.user.sub,
          action: "CREDIT_LIMIT_UPDATED",
          targetType: "USER",
          targetId: id,
          details: { creditLimitAmd: input.creditLimitAmd },
        },
      });
    });
    const refreshed = await prisma.user.findUnique({
      where: { id },
      select: { debtBlocked: true },
    });
    return { ...user, debtBlocked: refreshed?.debtBlocked ?? user.debtBlocked };
  });
}
