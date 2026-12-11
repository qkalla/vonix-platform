-- Idempotent schema reconciliation — production P2022 hotfix.
--
-- `MerchantBranch.deliveryRadiusKm / deliveryZonePolygon / deliveryFeeTiers`
-- were added to schema.prisma without a migration file, so
-- `prisma.merchantProfile.findMany()` (which joins active branches) threw
-- P2022 ("column does not exist") and the storefront returned 503.
--
-- Every statement uses ADD COLUMN IF NOT EXISTS with nullable or defaulted
-- scalar values, so `prisma migrate deploy` is safe to run repeatedly on any
-- Neon database state with zero data loss. Enum-typed columns are intentionally
-- omitted here: their tables were created with those columns in the original
-- CREATE TABLE migration, so only the brand-new branch columns need repair.

-- ---- MerchantBranch: delivery zone editor columns (root cause of P2022) ----
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryRadiusKm" DECIMAL(6,2) NOT NULL DEFAULT 5.0;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryZonePolygon" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryFeeTiers" JSONB;

-- ---- MerchantProfile: sponsor/priority columns used by the storefront ----
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "featuredRank" INTEGER;

-- ---- User: push token + locale (scalar) ----
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "preferredLanguage" TEXT;

-- ---- DriverProfile: vehicle detail columns (scalar) ----
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleMake" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleModel" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleYear" INTEGER;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleColor" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "mopedLicenseCategory" TEXT;

-- ---- Order: human-readable order number (add + unique when absent) ----
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'Order' AND column_name = 'orderNumber'
  ) THEN
    ALTER TABLE "Order" ADD COLUMN "orderNumber" SERIAL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Order_orderNumber_key'
  ) THEN
    BEGIN
      ALTER TABLE "Order" ADD CONSTRAINT "Order_orderNumber_key" UNIQUE ("orderNumber");
    EXCEPTION WHEN others THEN
      -- A unique index may already exist under a different name; ignore.
      NULL;
    END;
  END IF;
END $$;

-- ---- SupportTicket: agent assignment + resolution (scalar) ----
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "referenceId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "assignedAgentId" TEXT;
ALTER TABLE "SupportTicket" ADD COLUMN IF NOT EXISTS "resolvedAt" TIMESTAMP(3);

-- ---- MenuSection / CatalogItem: localization JSON (scalar) ----
ALTER TABLE "MenuSection" ADD COLUMN IF NOT EXISTS "iconUrl" TEXT;
ALTER TABLE "MenuSection" ADD COLUMN IF NOT EXISTS "i18n" JSONB;
ALTER TABLE "CatalogItem" ADD COLUMN IF NOT EXISTS "i18n" JSONB;

-- ---- Backing indexes for hot storefront/driver lookups ----
CREATE INDEX IF NOT EXISTS "MerchantBranch_merchantId_isActive_idx"
  ON "MerchantBranch" ("merchantId", "isActive");
CREATE INDEX IF NOT EXISTS "MerchantProfile_isVerified_acceptsOrders_idx"
  ON "MerchantProfile" ("isVerified", "acceptsOrders");
