ALTER TYPE "VerificationStatus" ADD VALUE IF NOT EXISTS 'ON_HOLD';

CREATE TYPE "KycReviewSource" AS ENUM (
  'BUSINESS_APP',
  'VONIX_APP',
  'OFFICE_WALK_IN'
);

CREATE TYPE "KycReviewStatus" AS ENUM (
  'PENDING_REVIEW',
  'ON_HOLD',
  'APPROVED',
  'DECLINED'
);

ALTER TABLE "User"
  ADD COLUMN "kycHoldChecklist" JSONB,
  ADD COLUMN "kycHoldMessage" TEXT;

ALTER TABLE "KycScanSession"
  ADD COLUMN "applicantRole" TEXT,
  ADD COLUMN "source" "KycReviewSource" NOT NULL DEFAULT 'OFFICE_WALK_IN',
  ADD COLUMN "requiredDocuments" JSONB;

CREATE TABLE "KycReviewCase" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reviewerUserId" TEXT,
  "source" "KycReviewSource" NOT NULL,
  "status" "KycReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "applicantRole" TEXT NOT NULL,
  "scanSessionId" TEXT,
  "aiAdvisory" JSONB,
  "holdChecklist" JSONB,
  "applicantMessage" TEXT,
  "rejectionReason" TEXT,
  "reviewerNote" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),

  CONSTRAINT "KycReviewCase_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "KycReviewCase_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "KycReviewCase_reviewerUserId_fkey"
    FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "KycReviewCase_status_submittedAt_idx"
  ON "KycReviewCase"("status", "submittedAt");
CREATE INDEX "KycReviewCase_userId_submittedAt_idx"
  ON "KycReviewCase"("userId", "submittedAt");
CREATE INDEX "KycReviewCase_source_submittedAt_idx"
  ON "KycReviewCase"("source", "submittedAt");
