ALTER TABLE "MerchantBranch" ADD COLUMN "district" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN "resolvedAddress" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN "operatingHours" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN "openStatus" TEXT NOT NULL DEFAULT 'open';
ALTER TABLE "MerchantBranch" ADD COLUMN "itemAvailability" JSONB;
