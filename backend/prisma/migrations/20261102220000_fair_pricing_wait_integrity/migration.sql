CREATE TYPE "SettlementParty" AS ENUM ('DRIVER', 'MERCHANT', 'VONIX');

ALTER TABLE "DriverProfile"
ADD COLUMN "locationAccuracyM" DOUBLE PRECISION,
ADD COLUMN "locationRecordedAt" TIMESTAMP(3);

ALTER TABLE "Order"
ADD COLUMN "pickupArrivedAt" TIMESTAMP(3),
ADD COLUMN "pickupDepartedAt" TIMESTAMP(3),
ADD COLUMN "dropoffArrivedAt" TIMESTAMP(3),
ADD COLUMN "settledAt" TIMESTAMP(3),
ADD COLUMN "waitingChargeAmd" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "deliveryFeeAmd" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "serviceFeeAmd" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "pricingReceipt" JSONB;

CREATE TABLE "OrderLedgerEntry" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "party" "SettlementParty" NOT NULL,
    "driverProfileId" TEXT,
    "merchantId" TEXT,
    "grossAmd" INTEGER NOT NULL,
    "commissionAmd" INTEGER NOT NULL,
    "payoutAmd" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderLedgerEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OrderLedgerEntry_amounts_check" CHECK (
        "grossAmd" >= 0 AND
        "commissionAmd" >= 0 AND
        "payoutAmd" >= 0 AND
        "commissionAmd" + "payoutAmd" = "grossAmd"
    )
);

CREATE UNIQUE INDEX "OrderLedgerEntry_orderId_party_key"
ON "OrderLedgerEntry"("orderId", "party");
CREATE INDEX "OrderLedgerEntry_driverProfileId_createdAt_idx"
ON "OrderLedgerEntry"("driverProfileId", "createdAt");
CREATE INDEX "OrderLedgerEntry_merchantId_createdAt_idx"
ON "OrderLedgerEntry"("merchantId", "createdAt");

ALTER TABLE "OrderLedgerEntry"
ADD CONSTRAINT "OrderLedgerEntry_orderId_fkey"
FOREIGN KEY ("orderId") REFERENCES "Order"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderLedgerEntry"
ADD CONSTRAINT "OrderLedgerEntry_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderLedgerEntry"
ADD CONSTRAINT "OrderLedgerEntry_merchantId_fkey"
FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
