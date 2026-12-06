-- Staff quantitative RBAC limits
ALTER TABLE "StaffProfile"
  ADD COLUMN "maxDailyKycApprovals" INTEGER,
  ADD COLUMN "maxRefundOrCreditAmd" INTEGER,
  ADD COLUMN "maxPromoDiscountPercent" INTEGER,
  ADD COLUMN "maxHourlyAccountCreations" INTEGER,
  ADD COLUMN "kycApprovalsToday" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "kycApprovalsDay" DATE;

-- KYC document validity/provenance
ALTER TABLE "MerchantDocument"
  ADD COLUMN "documentNumber" TEXT,
  ADD COLUMN "issuedAt" TIMESTAMP(3),
  ADD COLUMN "validUntil" TIMESTAMP(3),
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "reviewedByStaffId" TEXT;

-- Account-level debt / payout / lifecycle
ALTER TABLE "User"
  ADD COLUMN "outstandingDebtAmd" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "creditLimitAmd" INTEGER NOT NULL DEFAULT 15000,
  ADD COLUMN "pendingPayoutAmd" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "debtBlocked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deletionStatus" TEXT,
  ADD COLUMN "deletionRequestedAt" TIMESTAMP(3);

CREATE TABLE "AccountLedgerEntry" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "accountType" TEXT NOT NULL,
  "userId" TEXT,
  "kind" TEXT NOT NULL,
  "amountAmd" INTEGER NOT NULL,
  "reference" TEXT,
  "metadata" JSONB,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountLedgerEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccountLedgerEntry_accountId_createdAt_idx" ON "AccountLedgerEntry"("accountId", "createdAt");
CREATE INDEX "AccountLedgerEntry_userId_createdAt_idx" ON "AccountLedgerEntry"("userId", "createdAt");
CREATE INDEX "AccountLedgerEntry_kind_createdAt_idx" ON "AccountLedgerEntry"("kind", "createdAt");
ALTER TABLE "AccountLedgerEntry" ADD CONSTRAINT "AccountLedgerEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
