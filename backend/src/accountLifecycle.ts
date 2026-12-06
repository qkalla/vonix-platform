import type { FastifyRequest } from "fastify";
import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { ApiError } from "./errors.js";

const ACTIVE_ORDER_STATUSES = [
  "REQUESTED",
  "PAYMENT_FAILED_PENDING_RETRY",
  "ACCEPTED",
  "DRIVER_EN_ROUTE",
  "ARRIVED_AT_PICKUP",
  "PREPARING",
  "READY_FOR_PICKUP",
  "READY_FOR_DELIVERY",
  "PICKED_UP",
  "IN_TRANSIT",
] as const;

export type DeletionEligibility = {
  eligible: boolean;
  outstandingDebtAmd: number;
  creditLimitAmd: number;
  debtBlocked: boolean;
  pendingPayoutAmd: number;
  activeOrdersCount: number;
  activeOrderIds: string[];
  openDisputesCount: number;
  openDisputeIds: string[];
  debtStatement: { kind: string; amountAmd: number; reference: string | null; createdAt: string }[];
  blockers: string[];
};

/** Live neondb eligibility check shared by UI preview and delete endpoints. */
export async function getDeletionEligibility(
  userId: string,
): Promise<DeletionEligibility> {
  const [user, activeOrders, openTickets] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        outstandingDebtAmd: true,
        creditLimitAmd: true,
        pendingPayoutAmd: true,
        debtBlocked: true,
      },
    }),
    prisma.order.findMany({
      where: {
        OR: [{ customerId: userId }, { driver: { userId } }, { merchant: { userId } }],
        status: { in: [...ACTIVE_ORDER_STATUSES] as never },
      },
      select: { id: true },
      take: 25,
    }),
    prisma.supportTicket.findMany({
      where: {
        OR: [{ customerId: userId }],
        status: { in: ["OPEN", "IN_PROGRESS"] },
      },
      select: { id: true, referenceId: true },
      take: 25,
    }),
  ]);
  if (!user) throw new ApiError(404, "USER_NOT_FOUND", "Account not found.");
  const debtStatement = await prisma.accountLedgerEntry.findMany({
    where: { userId, amountAmd: { gt: 0 } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { kind: true, amountAmd: true, reference: true, createdAt: true },
  });
  const blockers: string[] = [];
  if (user.outstandingDebtAmd > 0) blockers.push("UNSETTLED_DEBT");
  if (activeOrders.length > 0) blockers.push("ACTIVE_OPERATIONS");
  if (openTickets.length > 0) blockers.push("OPEN_DISPUTES");
  if (user.pendingPayoutAmd > 0) blockers.push("PENDING_PAYOUT");
  return {
    eligible: blockers.length === 0,
    outstandingDebtAmd: user.outstandingDebtAmd,
    creditLimitAmd: user.creditLimitAmd,
    debtBlocked: user.debtBlocked,
    pendingPayoutAmd: user.pendingPayoutAmd,
    activeOrdersCount: activeOrders.length,
    activeOrderIds: activeOrders.map((o) => o.id),
    openDisputesCount: openTickets.length,
    openDisputeIds: openTickets.map((t) => t.referenceId ?? t.id),
    debtStatement: debtStatement.map((e) => ({
      kind: e.kind,
      amountAmd: e.amountAmd,
      reference: e.reference,
      createdAt: e.createdAt.toISOString(),
    })),
    blockers,
  };
}

/** Throws the spec-mandated 409s before any deletion mutation runs. */
export async function assertDeletionAllowed(userId: string): Promise<void> {
  const eligibility = await getDeletionEligibility(userId);
  if (eligibility.outstandingDebtAmd > 0) {
    throw new ApiError(
      409,
      "UNSETTLED_DEBT_BLOCKS_DELETION",
      `You owe ${eligibility.outstandingDebtAmd} AMD to Vonix. Settle your outstanding debt before deleting your account.`,
    );
  }
  if (eligibility.activeOrdersCount > 0 || eligibility.openDisputesCount > 0) {
    throw new ApiError(
      409,
      "ACTIVE_OPERATIONS_BLOCK_DELETION",
      "You have active orders or open support disputes. Finish them before deleting your account.",
    );
  }
  if (eligibility.pendingPayoutAmd > 0) {
    throw new ApiError(
      409,
      "PENDING_PAYOUT_BLOCKS_DELETION",
      `Vonix owes you ${eligibility.pendingPayoutAmd} AMD. Complete your payout withdrawal before deleting.`,
    );
  }
}

/**
 * Records a real debt event and updates the cached balance atomically.
 * amountAmd > 0 increases debt owed; < 0 records a credit (payment received).
 */
export async function recordAccountLedgerEntry(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    accountType?: string;
    kind: string;
    amountAmd: number;
    reference?: string | null;
    metadata?: Prisma.InputJsonValue;
    createdById?: string | null;
  },
): Promise<void> {
  await tx.accountLedgerEntry.create({
    data: {
      accountId: input.userId,
      accountType: input.accountType ?? "USER",
      userId: input.userId,
      kind: input.kind,
      amountAmd: input.amountAmd,
      reference: input.reference ?? null,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      createdById: input.createdById ?? null,
    },
  });
  const delta = input.amountAmd;
  const user = await tx.user.update({
    where: { id: input.userId },
    data: { outstandingDebtAmd: { increment: input.amountAmd } },
    select: { outstandingDebtAmd: true, creditLimitAmd: true },
  });
  // debtBlocked flips off automatically once balance returns under the limit,
  // and flips on the moment a new charge pushes the account to/over it.
  const shouldBlock = user.outstandingDebtAmd >= user.creditLimitAmd;
  await tx.user.updateMany({
    where: { id: input.userId, debtBlocked: { not: shouldBlock } },
    data: { debtBlocked: shouldBlock },
  });
}

/** 403 when the account is at/over its credit limit — used by dispatch. */
export async function assertDebtAllowsDispatch(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { outstandingDebtAmd: true, creditLimitAmd: true, debtBlocked: true },
  });
  if (!user) return;
  if (user.debtBlocked || user.outstandingDebtAmd >= user.creditLimitAmd) {
    throw new ApiError(
      403,
      "DEBT_LIMIT_EXCEEDED",
      `Service paused — pay your outstanding debt of ${user.outstandingDebtAmd} AMD to continue receiving orders.`,
    );
  }
}

/** Staff actor helpers for audit/limits. */
export async function staffIdentityForUser(userId: string) {
  const profile = await prisma.staffProfile.findUnique({
    where: { userId },
    select: { id: true, employeeCode: true, jobTitle: true, userId: true },
  });
  if (!profile) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { firstName: true, lastName: true },
  });
  return {
    id: profile.id,
    code: profile.employeeCode,
    name: user ? `${user.firstName} ${user.lastName}`.trim() : "Staff",
  };
}

export function requestStaffId(request: FastifyRequest): string | null {
  return request.user?.sub ?? null;
}
