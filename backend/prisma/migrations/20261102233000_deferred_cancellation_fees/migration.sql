CREATE TYPE "OrderLedgerEntryType" AS ENUM ('SETTLEMENT', 'CANCELLATION_FEE');
CREATE TYPE "DeferredCancellationFeeStatus" AS ENUM ('PENDING', 'INCLUDED_IN_CHECKOUT');

ALTER TABLE "OrderLedgerEntry"
ADD COLUMN "entryType" "OrderLedgerEntryType" NOT NULL DEFAULT 'SETTLEMENT';

DROP INDEX "OrderLedgerEntry_orderId_party_key";
CREATE UNIQUE INDEX "OrderLedgerEntry_orderId_party_entryType_key"
ON "OrderLedgerEntry"("orderId", "party", "entryType");

ALTER TABLE "Order"
ADD COLUMN "deferredCancellationFeeAmd" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "DeferredCancellationFee" (
    "id" TEXT NOT NULL,
    "originalOrderId" TEXT NOT NULL,
    "customerAccountId" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "platformAccountId" TEXT NOT NULL DEFAULT 'vonix_platform',
    "amountAmd" INTEGER NOT NULL DEFAULT 200,
    "driverAllocationAmd" INTEGER NOT NULL DEFAULT 100,
    "platformAllocationAmd" INTEGER NOT NULL DEFAULT 100,
    "status" "DeferredCancellationFeeStatus" NOT NULL DEFAULT 'PENDING',
    "checkoutOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "includedAt" TIMESTAMP(3),

    CONSTRAINT "DeferredCancellationFee_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DeferredCancellationFee_allocation_check" CHECK (
        "amountAmd" = 200 AND
        "driverAllocationAmd" = 100 AND
        "platformAllocationAmd" = 100 AND
        "driverAllocationAmd" + "platformAllocationAmd" = "amountAmd"
    ),
    CONSTRAINT "DeferredCancellationFee_customer_account_check" CHECK (
        "customerAccountId" ~* '^usr_[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ),
    CONSTRAINT "DeferredCancellationFee_platform_account_check" CHECK (
        "platformAccountId" = 'vonix_platform'
    )
);

CREATE UNIQUE INDEX "DeferredCancellationFee_originalOrderId_key"
ON "DeferredCancellationFee"("originalOrderId");
CREATE INDEX "DeferredCancellationFee_customerAccountId_status_createdAt_idx"
ON "DeferredCancellationFee"("customerAccountId", "status", "createdAt");
CREATE INDEX "DeferredCancellationFee_checkoutOrderId_idx"
ON "DeferredCancellationFee"("checkoutOrderId");

ALTER TABLE "DeferredCancellationFee"
ADD CONSTRAINT "DeferredCancellationFee_originalOrderId_fkey"
FOREIGN KEY ("originalOrderId") REFERENCES "Order"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeferredCancellationFee"
ADD CONSTRAINT "DeferredCancellationFee_customerAccountId_fkey"
FOREIGN KEY ("customerAccountId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeferredCancellationFee"
ADD CONSTRAINT "DeferredCancellationFee_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeferredCancellationFee"
ADD CONSTRAINT "DeferredCancellationFee_checkoutOrderId_fkey"
FOREIGN KEY ("checkoutOrderId") REFERENCES "Order"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
