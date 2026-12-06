-- AlterEnum
ALTER TYPE "VerificationStatus" ADD VALUE IF NOT EXISTS 'ACTIVATION_IN_PROCESS';

-- AlterTable Office
ALTER TABLE "Office" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "phone" TEXT;

-- AlterTable User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "kycDeclineReason" TEXT,
ADD COLUMN IF NOT EXISTS "kycDeclinedByStaffId" TEXT,
ADD COLUMN IF NOT EXISTS "kycDeclinedAt" TIMESTAMP(3);

-- CreateTable KycScanSession
CREATE TABLE IF NOT EXISTS "KycScanSession" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "staffUserId" TEXT NOT NULL,
    "targetUserId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "files" JSONB,
    "note" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "KycScanSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "KycScanSession_token_key" ON "KycScanSession"("token");
CREATE INDEX IF NOT EXISTS "KycScanSession_staffUserId_createdAt_idx" ON "KycScanSession"("staffUserId", "createdAt");
ALTER TABLE "KycScanSession" ADD CONSTRAINT "KycScanSession_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
