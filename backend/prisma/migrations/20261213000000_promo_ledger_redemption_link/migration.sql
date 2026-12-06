ALTER TABLE "PromoClaimLedger" ADD COLUMN "promoRedemptionId" TEXT;
CREATE INDEX "PromoClaimLedger_promoRedemptionId_idx" ON "PromoClaimLedger"("promoRedemptionId");
