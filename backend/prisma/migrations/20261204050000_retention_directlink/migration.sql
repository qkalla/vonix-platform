ALTER TYPE "VonixCoinEntryType" ADD VALUE 'RETENTION_CASHBACK';
ALTER TYPE "VonixCoinEntryType" ADD VALUE 'APOLOGY_CREDIT';
ALTER TABLE "User" ADD COLUMN "zeroDeliveryFeeUntil" TIMESTAMP(3);
ALTER TABLE "MerchantProfile" ADD COLUMN "slug" TEXT;
CREATE UNIQUE INDEX "MerchantProfile_slug_key" ON "MerchantProfile"("slug");
ALTER TABLE "AppRemoteConfig" ADD COLUMN "directLinkCommissionPercent" DOUBLE PRECISION NOT NULL DEFAULT 4;
