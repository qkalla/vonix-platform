CREATE TYPE "MerchantWeeklySettlementStatus" AS ENUM (
  'AWAITING_BANK_TRANSFER',
  'PAID',
  'FAILED'
);

CREATE TABLE "MerchantWeeklySettlement" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "periodStart" DATE NOT NULL,
  "periodEnd" DATE NOT NULL,
  "orderCount" INTEGER NOT NULL,
  "grossSalesAmd" INTEGER NOT NULL,
  "commissionAmd" INTEGER NOT NULL,
  "payoutAmountAmd" INTEGER NOT NULL,
  "status" "MerchantWeeklySettlementStatus" NOT NULL DEFAULT 'AWAITING_BANK_TRANSFER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paidAt" TIMESTAMP(3),
  CONSTRAINT "MerchantWeeklySettlement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MerchantWeeklySettlement_merchantId_fkey"
    FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MerchantWeeklySettlement_merchantId_periodStart_key"
ON "MerchantWeeklySettlement"("merchantId", "periodStart");

CREATE INDEX "MerchantWeeklySettlement_periodStart_status_idx"
ON "MerchantWeeklySettlement"("periodStart", "status");
