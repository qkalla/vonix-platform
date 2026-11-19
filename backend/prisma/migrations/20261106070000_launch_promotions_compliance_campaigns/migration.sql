CREATE TYPE "PartnerAgreementType" AS ENUM (
  'INDEPENDENT_PARTNER',
  'MERCHANT_SERVICE'
);

CREATE TYPE "CampaignEventPreset" AS ENUM (
  'CUSTOM',
  'ARMENIA_INDEPENDENCE_DAY',
  'YEREVAN_CITY_DAY',
  'NEW_YEAR'
);

CREATE TYPE "FiscalReceiptKind" AS ENUM (
  'CASH_SUMMARY',
  'ELECTRONIC_RECEIPT'
);

ALTER TYPE "VonixCoinEntryType" ADD VALUE 'SIGNUP_REWARD';

ALTER TABLE "DriverProfile"
ADD COLUMN "promoCommissionFreeUntil" TIMESTAMP(3),
ADD COLUMN "partnerAgreementAcceptedAt" TIMESTAMP(3),
ADD COLUMN "partnerAgreementVersion" TEXT;

ALTER TABLE "MerchantProfile"
ADD COLUMN "serviceAgreementAcceptedAt" TIMESTAMP(3),
ADD COLUMN "serviceAgreementVersion" TEXT;

ALTER TABLE "Order"
ADD COLUMN "welcomeDiscountAmd" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrderFinancials"
ADD COLUMN "welcomeDiscountAmd" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "OrderFiscalReceipt" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "kind" "FiscalReceiptKind" NOT NULL,
  "taxTransactionId" TEXT NOT NULL,
  "receiptReference" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'AMD',
  "payload" JSONB NOT NULL,
  "qrData" TEXT NOT NULL,
  "stateDutyBaseAmd" INTEGER NOT NULL,
  "stateDutyFeeAmd" INTEGER NOT NULL,
  "platformCommissionAmd" INTEGER NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "externalProvider" TEXT NOT NULL DEFAULT 'INTERNAL_SUMMARY',
  "externalReceiptId" TEXT,
  CONSTRAINT "OrderFiscalReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrderFiscalReceipt_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderFiscalReceipt_orderId_key"
ON "OrderFiscalReceipt"("orderId");
CREATE UNIQUE INDEX "OrderFiscalReceipt_taxTransactionId_key"
ON "OrderFiscalReceipt"("taxTransactionId");
CREATE UNIQUE INDEX "OrderFiscalReceipt_receiptReference_key"
ON "OrderFiscalReceipt"("receiptReference");
CREATE INDEX "OrderFiscalReceipt_issuedAt_idx"
ON "OrderFiscalReceipt"("issuedAt");
CREATE INDEX "OrderFiscalReceipt_kind_issuedAt_idx"
ON "OrderFiscalReceipt"("kind", "issuedAt");

CREATE TABLE "PartnerAgreementAcceptance" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "PartnerAgreementType" NOT NULL,
  "version" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" TEXT NOT NULL DEFAULT 'MOBILE_APP',
  "ipAddress" TEXT,
  "userAgent" TEXT,
  CONSTRAINT "PartnerAgreementAcceptance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerAgreementAcceptance_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PartnerAgreementAcceptance_userId_type_version_key"
ON "PartnerAgreementAcceptance"("userId", "type", "version");
CREATE INDEX "PartnerAgreementAcceptance_userId_type_acceptedAt_idx"
ON "PartnerAgreementAcceptance"("userId", "type", "acceptedAt");

CREATE TABLE "CampaignBanner" (
  "id" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "eventPreset" "CampaignEventPreset" NOT NULL DEFAULT 'CUSTOM',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "audience" TEXT[] NOT NULL DEFAULT ARRAY['CLIENT', 'BUSINESS']::TEXT[],
  "localizedCopy" JSONB NOT NULL,
  "theme" JSONB NOT NULL,
  "promoCode" TEXT,
  "confetti" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CampaignBanner_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CampaignBanner_slug_key" ON "CampaignBanner"("slug");
CREATE INDEX "CampaignBanner_isActive_startsAt_endsAt_idx"
ON "CampaignBanner"("isActive", "startsAt", "endsAt");

CREATE TABLE "DriverLaunchPromo" (
  "id" TEXT NOT NULL,
  "driverProfileId" TEXT NOT NULL,
  "slot" INTEGER NOT NULL,
  "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "commissionFreeUntil" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DriverLaunchPromo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DriverLaunchPromo_driverProfileId_fkey"
    FOREIGN KEY ("driverProfileId") REFERENCES "DriverProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DriverLaunchPromo_driverProfileId_key"
ON "DriverLaunchPromo"("driverProfileId");
CREATE UNIQUE INDEX "DriverLaunchPromo_slot_key"
ON "DriverLaunchPromo"("slot");
CREATE INDEX "DriverLaunchPromo_slot_idx" ON "DriverLaunchPromo"("slot");
