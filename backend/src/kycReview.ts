import { Prisma } from "@prisma/client";
import type { KycReviewSource } from "@prisma/client";

type ReviewTransaction = Prisma.TransactionClient;

export async function submitKycReviewCase(
  tx: ReviewTransaction,
  input: {
    userId: string;
    source: KycReviewSource;
    applicantRole: string;
    scanSessionId?: string | null;
  },
): Promise<void> {
  const existing = await tx.kycReviewCase.findFirst({
    where: {
      userId: input.userId,
      status: { in: ["PENDING_REVIEW", "ON_HOLD"] },
    },
    orderBy: { submittedAt: "desc" },
    select: { id: true },
  });
  if (existing) {
    await tx.kycReviewCase.update({
      where: { id: existing.id },
      data: {
        source: input.source,
        applicantRole: input.applicantRole,
        scanSessionId: input.scanSessionId ?? null,
        status: "PENDING_REVIEW",
        holdChecklist: Prisma.DbNull,
        applicantMessage: null,
        rejectionReason: null,
        reviewerNote: null,
        reviewerUserId: null,
        reviewedAt: null,
        submittedAt: new Date(),
      },
    });
  } else {
    await tx.kycReviewCase.create({
      data: {
        userId: input.userId,
        source: input.source,
        applicantRole: input.applicantRole,
        scanSessionId: input.scanSessionId ?? null,
        status: "PENDING_REVIEW",
      },
    });
  }
  await tx.user.update({
    where: { id: input.userId },
    data: { kycHoldChecklist: Prisma.DbNull, kycHoldMessage: null },
  });
}
