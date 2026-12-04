ALTER TYPE "VerificationStatus" ADD VALUE 'PENDING_OFFICE_VISIT';
CREATE TABLE "DocumentForensicReport" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "sha256" TEXT,
  "phash" TEXT,
  "tin" TEXT,
  "plateNumber" TEXT,
  "flags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "riskScore" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentForensicReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DocumentForensicReport_userId_idx" ON "DocumentForensicReport"("userId");
CREATE INDEX "DocumentForensicReport_sha256_idx" ON "DocumentForensicReport"("sha256");
CREATE INDEX "DocumentForensicReport_status_idx" ON "DocumentForensicReport"("status");
CREATE TABLE "OfficeVisitBooking" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "officeId" TEXT,
  "slotStart" TIMESTAMP(3) NOT NULL,
  "slotEnd" TIMESTAMP(3) NOT NULL,
  "qrToken" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'BOOKED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfficeVisitBooking_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OfficeVisitBooking_qrToken_key" ON "OfficeVisitBooking"("qrToken");
CREATE INDEX "OfficeVisitBooking_userId_idx" ON "OfficeVisitBooking"("userId");
CREATE INDEX "OfficeVisitBooking_slotStart_idx" ON "OfficeVisitBooking"("slotStart");
