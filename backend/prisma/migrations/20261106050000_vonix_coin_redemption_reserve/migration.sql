CREATE TYPE "VonixReserveEntryType" AS ENUM (
  'PLATFORM_EARNINGS',
  'COIN_REDEMPTION'
);

ALTER TABLE "Order"
ADD COLUMN "coinRedemptionAmd" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrderFinancials"
ADD COLUMN "coinRedemptionAmd" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "VonixPlatformReserve" (
  "id" TEXT NOT NULL,
  "balanceAmd" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VonixPlatformReserve_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VonixReserveEntry" (
  "id" TEXT NOT NULL,
  "reserveId" TEXT NOT NULL,
  "userId" TEXT,
  "orderId" TEXT,
  "type" "VonixReserveEntryType" NOT NULL,
  "amountAmd" INTEGER NOT NULL,
  "balanceAmd" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VonixReserveEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VonixReserveEntry_reserveId_fkey"
    FOREIGN KEY ("reserveId") REFERENCES "VonixPlatformReserve"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VonixReserveEntry_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "VonixReserveEntry_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "VonixReserveEntry_orderId_type_key"
ON "VonixReserveEntry"("orderId", "type");

CREATE INDEX "VonixReserveEntry_reserveId_createdAt_idx"
ON "VonixReserveEntry"("reserveId", "createdAt");

INSERT INTO "VonixPlatformReserve" ("id", "balanceAmd", "updatedAt")
SELECT
  'vonix',
  COALESCE(SUM("payoutAmd"), 0)::integer,
  CURRENT_TIMESTAMP
FROM "OrderLedgerEntry"
WHERE "party" = 'VONIX' AND "entryType" = 'SETTLEMENT';

INSERT INTO "VonixReserveEntry" (
  "id",
  "reserveId",
  "type",
  "amountAmd",
  "balanceAmd",
  "createdAt"
)
SELECT
  'vonix-opening-balance',
  'vonix',
  'PLATFORM_EARNINGS',
  "balanceAmd",
  "balanceAmd",
  CURRENT_TIMESTAMP
FROM "VonixPlatformReserve"
WHERE "id" = 'vonix' AND "balanceAmd" <> 0;
