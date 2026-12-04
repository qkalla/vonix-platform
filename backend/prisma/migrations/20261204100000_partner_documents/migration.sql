CREATE TABLE "PartnerDocument" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "r2Key" TEXT NOT NULL,
  "sha256" TEXT,
  "phash" TEXT,
  "tin" TEXT,
  "plateNumber" TEXT,
  "legalEntityType" TEXT,
  "licenseNumber" TEXT,
  "iban" TEXT,
  "idramPhone" TEXT,
  "engineDecision" TEXT,
  "receiptId" TEXT,
  "scores" JSONB,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerDocument_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PartnerDocument_userId_idx" ON "PartnerDocument"("userId");
CREATE INDEX "PartnerDocument_status_idx" ON "PartnerDocument"("status");
CREATE INDEX "PartnerDocument_sha256_idx" ON "PartnerDocument"("sha256");
