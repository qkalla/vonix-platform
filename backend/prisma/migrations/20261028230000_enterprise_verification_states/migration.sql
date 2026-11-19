CREATE TYPE "VerificationStatus" AS ENUM (
  'UNVERIFIED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED'
);

CREATE TYPE "LivenessStatus" AS ENUM (
  'NOT_STARTED',
  'PENDING',
  'PASSED',
  'FAILED'
);

CREATE TYPE "MerchantDocumentType" AS ENUM (
  'BUSINESS_LICENSE',
  'HEALTH_PERMIT'
);

CREATE TYPE "MerchantDocumentStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REJECTED'
);

ALTER TABLE "User"
ADD COLUMN "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';

ALTER TABLE "DriverProfile"
ADD COLUMN "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
ADD COLUMN "livenessStatus" "LivenessStatus" NOT NULL DEFAULT 'NOT_STARTED';

ALTER TABLE "MerchantProfile"
ADD COLUMN "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';

UPDATE "DriverProfile" AS driver
SET "verificationStatus" = CASE
  WHEN driver."isVerified" THEN 'VERIFIED'::"VerificationStatus"
  WHEN EXISTS (
    SELECT 1 FROM "DriverDocument" document
    WHERE document."driverProfileId" = driver."id"
      AND document."status" = 'REJECTED'
  ) THEN 'REJECTED'::"VerificationStatus"
  WHEN EXISTS (
    SELECT 1 FROM "DriverDocument" document
    WHERE document."driverProfileId" = driver."id"
  ) THEN 'PENDING_REVIEW'::"VerificationStatus"
  ELSE 'UNVERIFIED'::"VerificationStatus"
END,
"livenessStatus" = CASE
  WHEN driver."isVerified" THEN 'PASSED'::"LivenessStatus"
  WHEN EXISTS (
    SELECT 1 FROM "DriverDocument" document
    WHERE document."driverProfileId" = driver."id"
      AND document."type" = 'SELFIE'
  ) THEN 'PENDING'::"LivenessStatus"
  ELSE 'NOT_STARTED'::"LivenessStatus"
END;

UPDATE "MerchantProfile"
SET "verificationStatus" = CASE
  WHEN "isVerified" THEN 'VERIFIED'::"VerificationStatus"
  ELSE 'UNVERIFIED'::"VerificationStatus"
END;

UPDATE "User" AS u
SET "verificationStatus" = CASE
  WHEN EXISTS (
    SELECT 1 FROM "DriverProfile" driver
    WHERE driver."userId" = u."id"
      AND driver."verificationStatus" = 'VERIFIED'
  ) OR EXISTS (
    SELECT 1 FROM "MerchantProfile" merchant
    WHERE merchant."userId" = u."id"
      AND merchant."verificationStatus" = 'VERIFIED'
  ) THEN 'VERIFIED'::"VerificationStatus"
  WHEN EXISTS (
    SELECT 1 FROM "DriverProfile" driver
    WHERE driver."userId" = u."id"
      AND driver."verificationStatus" = 'REJECTED'
  ) OR EXISTS (
    SELECT 1 FROM "MerchantProfile" merchant
    WHERE merchant."userId" = u."id"
      AND merchant."verificationStatus" = 'REJECTED'
  ) THEN 'REJECTED'::"VerificationStatus"
  WHEN EXISTS (
    SELECT 1 FROM "DriverProfile" driver
    WHERE driver."userId" = u."id"
      AND driver."verificationStatus" = 'PENDING_REVIEW'
  ) OR EXISTS (
    SELECT 1 FROM "MerchantProfile" merchant
    WHERE merchant."userId" = u."id"
      AND merchant."verificationStatus" = 'PENDING_REVIEW'
  ) THEN 'PENDING_REVIEW'::"VerificationStatus"
  ELSE 'UNVERIFIED'::"VerificationStatus"
END;

CREATE TABLE "MerchantDocument" (
  "id" TEXT NOT NULL,
  "merchantProfileId" TEXT NOT NULL,
  "type" "MerchantDocumentType" NOT NULL,
  "objectKey" TEXT NOT NULL,
  "status" "MerchantDocumentStatus" NOT NULL DEFAULT 'PENDING',
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  CONSTRAINT "MerchantDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MerchantDocument_merchantProfileId_fkey"
    FOREIGN KEY ("merchantProfileId") REFERENCES "MerchantProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MerchantDocument_merchantProfileId_type_objectKey_key"
ON "MerchantDocument"("merchantProfileId", "type", "objectKey");

CREATE INDEX "MerchantDocument_merchantProfileId_status_idx"
ON "MerchantDocument"("merchantProfileId", "status");
