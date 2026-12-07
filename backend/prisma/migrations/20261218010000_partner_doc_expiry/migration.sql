ALTER TABLE "PartnerDocument" ADD COLUMN "expiresAt" TIMESTAMP(3);
CREATE INDEX "PartnerDocument_expiresAt_idx" ON "PartnerDocument"("expiresAt");
