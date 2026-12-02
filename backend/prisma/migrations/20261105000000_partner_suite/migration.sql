-- Partner suite: payouts, merchant promotions/staff, store settings, review replies, dispatch preferences
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "dispatchPreferences" JSONB;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "storeSettings" JSONB;
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "merchantReply" TEXT;
ALTER TABLE "Review" ADD COLUMN IF NOT EXISTS "merchantRepliedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "PayoutRequest" (
  "id" TEXT NOT NULL,
  "driverProfileId" TEXT NOT NULL,
  "amountAmd" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "destination" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "idempotencyKey" TEXT,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  CONSTRAINT "PayoutRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PayoutRequest_idempotencyKey_key" ON "PayoutRequest"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PayoutRequest_driverProfileId_status_idx" ON "PayoutRequest"("driverProfileId", "status");
DO $$ BEGIN
  ALTER TABLE "PayoutRequest" ADD CONSTRAINT "PayoutRequest_driverProfileId_fkey"
    FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "MerchantPromotion" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "valuePercent" INTEGER,
  "valueAmd" INTEGER,
  "code" TEXT,
  "description" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3),
  "budgetCapAmd" INTEGER,
  "spentAmd" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantPromotion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MerchantPromotion_merchantId_isActive_idx" ON "MerchantPromotion"("merchantId", "isActive");
DO $$ BEGIN
  ALTER TABLE "MerchantPromotion" ADD CONSTRAINT "MerchantPromotion_merchantId_fkey"
    FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "MerchantStaff" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" TEXT NOT NULL,
  "pinHash" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MerchantStaff_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MerchantStaff_merchantId_isActive_idx" ON "MerchantStaff"("merchantId", "isActive");
DO $$ BEGIN
  ALTER TABLE "MerchantStaff" ADD CONSTRAINT "MerchantStaff_merchantId_fkey"
    FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
