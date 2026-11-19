CREATE TYPE "DriverWalletEntryType" AS ENUM (
    'CARD_EARNINGS_ESCROW',
    'CASH_COMMISSION_DEBT',
    'CASH_DEBT_SETTLEMENT',
    'WEEKLY_PAYOUT'
);

CREATE TYPE "DriverWeeklySettlementStatus" AS ENUM (
    'AWAITING_BANK_TRANSFER',
    'PAID',
    'FAILED'
);

CREATE TYPE "OrderItemAvailability" AS ENUM ('AVAILABLE', 'OUT_OF_STOCK');

CREATE TYPE "CustomerCancellationDebtEntryType" AS ENUM ('CHARGE', 'SETTLEMENT');

ALTER TABLE "DriverProfile"
ADD COLUMN "acceptedTripDropsDay" DATE,
ADD COLUMN "acceptedTripDropsToday" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "activityScore" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN "cashDebtAmd" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "dispatchBlockedUntil" TIMESTAMP(3);

ALTER TABLE "OrderItem"
ADD COLUMN "availability" "OrderItemAvailability" NOT NULL DEFAULT 'AVAILABLE';

ALTER TABLE "User"
ADD COLUMN "cancellationDebtAmd" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "consecutiveCancellations" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DriverWallet" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "escrowBalanceAmd" INTEGER NOT NULL DEFAULT 0,
    "cashDebtAmd" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriverWallet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriverWalletEntry" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "orderId" TEXT,
    "type" "DriverWalletEntryType" NOT NULL,
    "amountAmd" INTEGER NOT NULL,
    "balanceAfterAmd" INTEGER NOT NULL,
    "externalReference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DriverWalletEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriverWeeklySettlement" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "tripCount" INTEGER NOT NULL,
    "distanceMeters" INTEGER NOT NULL,
    "cashCollectedAmd" INTEGER NOT NULL,
    "grossEarningsAmd" INTEGER NOT NULL,
    "cashDebtAmd" INTEGER NOT NULL,
    "transferAmountAmd" INTEGER NOT NULL,
    "status" "DriverWeeklySettlementStatus" NOT NULL DEFAULT 'AWAITING_BANK_TRANSFER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    CONSTRAINT "DriverWeeklySettlement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderItemRefund" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "amountAmd" INTEGER NOT NULL,
    "providerRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PROVIDER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    CONSTRAINT "OrderItemRefund_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerCancellationDebtEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderId" TEXT,
    "type" "CustomerCancellationDebtEntryType" NOT NULL,
    "amountAmd" INTEGER NOT NULL,
    "balanceAfterAmd" INTEGER NOT NULL,
    "externalReference" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerCancellationDebtEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DriverWallet_driverProfileId_key" ON "DriverWallet"("driverProfileId");
CREATE INDEX "DriverWallet_cashDebtAmd_idx" ON "DriverWallet"("cashDebtAmd");
CREATE UNIQUE INDEX "DriverWalletEntry_externalReference_key" ON "DriverWalletEntry"("externalReference");
CREATE INDEX "DriverWalletEntry_driverProfileId_createdAt_idx" ON "DriverWalletEntry"("driverProfileId", "createdAt");
CREATE UNIQUE INDEX "DriverWalletEntry_orderId_type_key" ON "DriverWalletEntry"("orderId", "type");
CREATE INDEX "DriverWeeklySettlement_periodStart_status_idx" ON "DriverWeeklySettlement"("periodStart", "status");
CREATE UNIQUE INDEX "DriverWeeklySettlement_driverProfileId_periodStart_key" ON "DriverWeeklySettlement"("driverProfileId", "periodStart");
CREATE INDEX "OrderItemRefund_status_createdAt_idx" ON "OrderItemRefund"("status", "createdAt");
CREATE UNIQUE INDEX "OrderItemRefund_orderId_orderItemId_key" ON "OrderItemRefund"("orderId", "orderItemId");
CREATE UNIQUE INDEX "CustomerCancellationDebtEntry_externalReference_key" ON "CustomerCancellationDebtEntry"("externalReference");
CREATE INDEX "CustomerCancellationDebtEntry_userId_createdAt_idx" ON "CustomerCancellationDebtEntry"("userId", "createdAt");
CREATE UNIQUE INDEX "CustomerCancellationDebtEntry_orderId_type_key" ON "CustomerCancellationDebtEntry"("orderId", "type");

ALTER TABLE "DriverWallet"
ADD CONSTRAINT "DriverWallet_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DriverWalletEntry"
ADD CONSTRAINT "DriverWalletEntry_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "DriverWalletEntry_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DriverWeeklySettlement"
ADD CONSTRAINT "DriverWeeklySettlement_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderItemRefund"
ADD CONSTRAINT "OrderItemRefund_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerCancellationDebtEntry"
ADD CONSTRAINT "CustomerCancellationDebtEntry_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "CustomerCancellationDebtEntry_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
