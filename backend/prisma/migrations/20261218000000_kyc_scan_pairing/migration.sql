ALTER TABLE "KycScanSession" ADD COLUMN "pairingCode" TEXT;
ALTER TABLE "KycScanSession" ADD COLUMN "uploadKey" TEXT;
ALTER TABLE "KycScanSession" ADD COLUMN "deviceFingerprint" TEXT;
ALTER TABLE "KycScanSession" ADD COLUMN "deviceInfo" JSONB;
ALTER TABLE "KycScanSession" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "KycScanSession" ADD COLUMN "approvedByStaffId" TEXT;
ALTER TABLE "KycScanSession" ALTER COLUMN "status" SET DEFAULT 'PENDING_APPROVAL';
