-- Sponsored placement flag for merchant promotions
ALTER TABLE "MerchantPromotion" ADD COLUMN IF NOT EXISTS "sponsored" BOOLEAN NOT NULL DEFAULT false;
