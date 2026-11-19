ALTER TYPE "MerchantDocumentType" ADD VALUE IF NOT EXISTS 'TAX_REGISTRATION';
ALTER TYPE "MerchantDocumentType" ADD VALUE IF NOT EXISTS 'OWNER_ID';

ALTER TABLE "User"
  ADD COLUMN "verificationReason" TEXT;

ALTER TABLE "DriverProfile"
  ADD COLUMN "verificationReason" TEXT,
  ADD COLUMN "ballerineWorkflowRuntimeId" TEXT;

ALTER TABLE "MerchantProfile"
  ADD COLUMN "verificationReason" TEXT,
  ADD COLUMN "ballerineWorkflowRuntimeId" TEXT,
  ADD COLUMN "businessLicenseUrl" TEXT,
  ADD COLUMN "taxRegistrationUrl" TEXT,
  ADD COLUMN "healthPermitUrl" TEXT,
  ADD COLUMN "ownerIdUrl" TEXT,
  ADD COLUMN "taxRegistrationNumber" TEXT,
  ADD COLUMN "bankIban" TEXT;

CREATE TABLE "BallerineWebhookEvent" (
  "id" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BallerineWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BallerineWebhookEvent_accountId_receivedAt_idx"
  ON "BallerineWebhookEvent"("accountId", "receivedAt");
