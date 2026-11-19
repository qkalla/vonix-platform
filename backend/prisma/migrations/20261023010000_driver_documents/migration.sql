-- CreateEnum
CREATE TYPE "DriverDocumentType" AS ENUM (
  'GOVERNMENT_ID_FRONT',
  'GOVERNMENT_ID_BACK',
  'DRIVER_LICENSE',
  'VEHICLE_REGISTRATION',
  'SELFIE'
);

-- CreateEnum
CREATE TYPE "DriverDocumentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "DriverDocument" (
    "id" TEXT NOT NULL,
    "driverProfileId" TEXT NOT NULL,
    "type" "DriverDocumentType" NOT NULL,
    "objectKey" TEXT NOT NULL,
    "biometricSessionId" TEXT,
    "status" "DriverDocumentStatus" NOT NULL DEFAULT 'PENDING',
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "DriverDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverDocument_driverProfileId_type_objectKey_key"
ON "DriverDocument"("driverProfileId", "type", "objectKey");

-- CreateIndex
CREATE INDEX "DriverDocument_driverProfileId_status_idx"
ON "DriverDocument"("driverProfileId", "status");

-- AddForeignKey
ALTER TABLE "DriverDocument"
ADD CONSTRAINT "DriverDocument_driverProfileId_fkey"
FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
