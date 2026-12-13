-- Rule-based one-time promo engine + e-HDM fiscal receipt config.
--
-- Additive and idempotent: new tables/enums only, no existing columns or
-- tables are altered. Safe to re-run with `prisma migrate deploy`.

-- Promo rule discount type (extends PromoCode.discountType semantics).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PromoRuleDiscountType') THEN
    CREATE TYPE "PromoRuleDiscountType" AS ENUM (
      'PERCENTAGE',
      'FIXED_AMD',
      'PARTNER_COMMISSION_OVERRIDE'
    );
  END IF;
END$$;

-- Promo rule applicable categories.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PromoRuleCategory') THEN
    CREATE TYPE "PromoRuleCategory" AS ENUM (
      'CUSTOMER',
      'CAR_RIDE',
      'RESTAURANT',
      'MARKET',
      'SHOP',
      'MOPED',
      'CARGO',
      'MERCHANT',
      'FLEET'
    );
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS "PromoRule" (
  "id" TEXT NOT NULL,
  "promoCodeId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "discountType" "PromoRuleDiscountType" NOT NULL,
  "discountValue" INTEGER NOT NULL DEFAULT 0,
  "maxDiscountAmd" INTEGER,
  "validFrom" TIMESTAMP(3) NOT NULL,
  "validUntil" TIMESTAMP(3) NOT NULL,
  "allowedDaysOfWeek" INTEGER[] NOT NULL DEFAULT '{}',
  "allowedTimeStart" TEXT,
  "allowedTimeEnd" TEXT,
  "minOrderPriceAmd" INTEGER NOT NULL DEFAULT 0,
  "maxRedemptions" INTEGER,
  "perUserLimit" INTEGER NOT NULL DEFAULT 1,
  "newAccountsOnly" BOOLEAN NOT NULL DEFAULT false,
  "durationDays" INTEGER,
  "applicableCategories" "PromoRuleCategory"[] NOT NULL DEFAULT '{}',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PromoRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PromoRule_promoCodeId_fkey" FOREIGN KEY ("promoCodeId") REFERENCES "PromoCode"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PromoRule_promoCodeId_key" ON "PromoRule"("promoCodeId");
CREATE UNIQUE INDEX IF NOT EXISTS "PromoRule_code_key" ON "PromoRule"("code");
CREATE INDEX IF NOT EXISTS "PromoRule_isActive_validFrom_validUntil_idx"
  ON "PromoRule"("isActive", "validFrom", "validUntil");
CREATE INDEX IF NOT EXISTS "PromoRule_code_idx" ON "PromoRule"("code");

CREATE TABLE IF NOT EXISTS "EhdmConfig" (
  "id" TEXT NOT NULL DEFAULT 'global',
  "tin" TEXT,
  "crn" TEXT,
  "srcEndpoint" TEXT,
  "srcUsername" TEXT,
  "srcPassword" TEXT,
  "autoIssue" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EhdmConfig_pkey" PRIMARY KEY ("id")
);

-- OrderFiscalReceipt already exists; add optional e-HDM source/provider tracking
-- columns if they are missing (additive, nullable).
ALTER TABLE "OrderFiscalReceipt" ADD COLUMN IF NOT EXISTS "ehdmIssued" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderFiscalReceipt" ADD COLUMN IF NOT EXISTS "ehdmSource" TEXT;
ALTER TABLE "OrderFiscalReceipt" ADD COLUMN IF NOT EXISTS "ehdmReceiptNumber" TEXT;

CREATE INDEX IF NOT EXISTS "OrderFiscalReceipt_ehdmIssued_idx" ON "OrderFiscalReceipt"("ehdmIssued");
