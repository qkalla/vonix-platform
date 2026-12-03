ALTER TABLE "PromoRedemption" ADD COLUMN "deviceFingerprint" TEXT;
ALTER TABLE "PromoRedemption" ADD COLUMN "cardHash" TEXT;
CREATE INDEX "PromoRedemption_deviceFingerprint_idx" ON "PromoRedemption"("deviceFingerprint");
CREATE INDEX "PromoRedemption_cardHash_idx" ON "PromoRedemption"("cardHash");

CREATE TABLE "AntiFraudFlag" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "userId" TEXT,
  "ip" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AntiFraudFlag_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AntiFraudFlag_kind_createdAt_idx" ON "AntiFraudFlag"("kind", "createdAt");
CREATE INDEX "AntiFraudFlag_userId_idx" ON "AntiFraudFlag"("userId");

ALTER TABLE "AppRemoteConfig" ADD COLUMN "surgeMinMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0;
ALTER TABLE "AppRemoteConfig" ADD COLUMN "surgeMaxMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 2.5;
