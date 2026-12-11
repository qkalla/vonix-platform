-- Idempotent schema reconciliation for MerchantBranch, MerchantProfile,
-- DriverProfile and Order — production P2022 guard.
--
-- Every statement is safe to run any number of times on any Neon state:
--   * ADD COLUMN IF NOT EXISTS with nullable or defaulted values → zero data loss.
--   * Enum types are created with an exception-guarded DO block before use.
--   * "orderNumber" is handled separately because it is SERIAL + UNIQUE.
--
-- This migration supersedes 20261219120000_reconcile_missing_columns (which
-- only covered the branch delivery-zone columns) and guarantees that no
-- scalar column declared in schema.prisma is ever missing, so
-- `prisma.*.findMany()` can no longer raise P2022.

-- ---------------------------------------------------------------------------
-- 0. Ensure enum types exist (idempotent) before referencing them.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  CREATE TYPE "VerificationStatus" AS ENUM (
    'UNVERIFIED', 'PENDING_REVIEW', 'PENDING_OFFICE_VISIT',
    'ACTIVATION_IN_PROCESS', 'VERIFIED', 'ON_HOLD', 'REJECTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "VehicleType" AS ENUM (
    'CAR', 'MOTORCYCLE', 'MOPED', 'VAN', 'SPRINTER', 'TRUCK'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "ServiceTier" AS ENUM (
    'START', 'COMFORT', 'BUSINESS', 'MOPED_EXPRESS', 'CARGO',
    'FOOD_DELIVERY', 'GROCERY', 'PHARMACY'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "LivenessStatus" AS ENUM ('NOT_STARTED', 'PENDING', 'PASSED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "CatalogCategory" AS ENUM ('FOOD', 'GROCERY', 'PHARMACY', 'BEAUTY', 'SHOP');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "OrderType" AS ENUM (
    'RIDE', 'EXPRESS_MOPED', 'CARGO', 'FOOD_DELIVERY',
    'GROCERY_PICKUP', 'PHARMA_PRESCRIPTION'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "OrderStatus" AS ENUM (
    'REQUESTED', 'PAYMENT_FAILED_PENDING_RETRY', 'ACCEPTED', 'DRIVER_EN_ROUTE',
    'ARRIVED_AT_PICKUP', 'PREPARING', 'READY_FOR_PICKUP', 'READY_FOR_DELIVERY',
    'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED', 'CANCELLED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "StoreOrderStatus" AS ENUM (
    'PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD', 'WALLET');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 1. MerchantBranch — full scalar surface from schema.prisma.
-- ---------------------------------------------------------------------------
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "name" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "latitude" DECIMAL(10,7);
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "longitude" DECIMAL(10,7);
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "district" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "resolvedAddress" TEXT;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "operatingHours" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "openStatus" TEXT NOT NULL DEFAULT 'open';
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "itemAvailability" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryRadiusKm" DECIMAL(6,2) NOT NULL DEFAULT 5.0;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryZonePolygon" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "deliveryFeeTiers" JSONB;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "MerchantBranch" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------------
-- 2. MerchantProfile — full scalar surface from schema.prisma.
-- ---------------------------------------------------------------------------
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "businessName" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "slug" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "category" "CatalogCategory" NOT NULL DEFAULT 'FOOD';
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "address" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "latitude" DECIMAL(10,7);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "longitude" DECIMAL(10,7);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "verificationReason" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "ballerineWorkflowRuntimeId" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "businessLicenseUrl" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "taxRegistrationUrl" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "healthPermitUrl" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "ownerIdUrl" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "taxRegistrationNumber" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "bankIban" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "acceptsOrders" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "isSponsored" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "featuredRank" INTEGER;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "isPinned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "pinRank" INTEGER;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "pinnedUntil" TIMESTAMP(3);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "priorityScore" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "pinnedById" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "pinnedAt" TIMESTAMP(3);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "priorityUpdatedById" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "priorityUpdatedAt" TIMESTAMP(3);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "serviceAgreementAcceptedAt" TIMESTAMP(3);
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "serviceAgreementVersion" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "storeSettings" JSONB;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "deliveryFeeOverrideAmd" INTEGER;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "deliveryFreeThresholdAmd" INTEGER;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "deliveryPromoFeeAmd" INTEGER;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "MerchantProfile" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- ---------------------------------------------------------------------------
-- 3. DriverProfile — full scalar surface from schema.prisma.
-- ---------------------------------------------------------------------------
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleType" "VehicleType";
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "serviceTier" "ServiceTier";
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleMake" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleModel" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleYear" INTEGER;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleRegistration" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "vehicleColor" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED';
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "verificationReason" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "ballerineWorkflowRuntimeId" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "livenessStatus" "LivenessStatus" NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "thermalBagVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "mopedLicenseCategory" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "rating" DECIMAL(3,2) NOT NULL DEFAULT 5.0;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "completedTrips" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "isOnline" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "latitude" DECIMAL(10,7);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "longitude" DECIMAL(10,7);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "locationAccuracyM" DOUBLE PRECISION;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "locationRecordedAt" TIMESTAMP(3);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "cashDebtAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "activityScore" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "acceptedTripDropsToday" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "acceptedTripDropsDay" DATE;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "dispatchBlockedUntil" TIMESTAMP(3);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "promoCommissionFreeUntil" TIMESTAMP(3);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "dispatchPreferences" JSONB;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "partnerAgreementAcceptedAt" TIMESTAMP(3);
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "partnerAgreementVersion" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "activeFleetVehicleId" TEXT;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
-- PostGIS geometry column (only if the extension is actually installed).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    EXECUTE 'ALTER TABLE "DriverProfile" ADD COLUMN IF NOT EXISTS "location" geometry(Point,4326)';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Order — full scalar surface from schema.prisma.
-- ---------------------------------------------------------------------------
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "customerId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "driverProfileId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rejectedDriverIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "isQueued" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "chainRoutes" JSONB;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "merchantId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "merchantBranchId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "type" "OrderType" NOT NULL DEFAULT 'RIDE';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "serviceTier" "ServiceTier";
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "status" "OrderStatus" NOT NULL DEFAULT 'REQUESTED';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "isOnHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "storeStatus" "StoreOrderStatus";
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupVerificationPinHash" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupVerificationPinEncrypted" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "prepMinutes" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dispatchScheduledAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "courierDispatchCalls" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupLabel" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupLatitude" DECIMAL(10,7);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupLongitude" DECIMAL(10,7);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dropoffLabel" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dropoffLatitude" DECIMAL(10,7);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dropoffLongitude" DECIMAL(10,7);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "fareAmd" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "coinRedemptionAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "welcomeDiscountAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "promoDiscountAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "promoCodeId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deferredCancellationFeeAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'AMD';
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "routeQuoteId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "scheduledPickupAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "scheduledFor" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "acceptDeadlineAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveryDetails" JSONB;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "routeStops" JSONB;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "rideOptions" JSONB;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "driverTipAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "prescriptionObjectKey" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupArrivedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupDepartedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dropoffArrivedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "settledAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "waitingChargeAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "deliveryFeeAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "serviceFeeAmd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pricingReceipt" JSONB;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recipientUserId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recipientPhone" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recipientName" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "codAmountAmd" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "pickupProofKey" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "dropoffProofKey" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "podAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "fleetVehicleId" TEXT;

-- "orderNumber" is SERIAL + UNIQUE; ADD COLUMN IF NOT EXISTS cannot carry
-- SERIAL/PK semantics, so handle it with an explicit existence check.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Order' AND column_name = 'orderNumber'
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

-- ---------------------------------------------------------------------------
-- 5. Indexes referenced by hot storefront/driver/dispatch lookups.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "MerchantBranch_merchantId_isActive_idx"
  ON "MerchantBranch" ("merchantId", "isActive");
CREATE INDEX IF NOT EXISTS "MerchantBranch_latitude_longitude_idx"
  ON "MerchantBranch" ("latitude", "longitude");
CREATE INDEX IF NOT EXISTS "MerchantProfile_isVerified_acceptsOrders_idx"
  ON "MerchantProfile" ("isVerified", "acceptsOrders");
CREATE INDEX IF NOT EXISTS "MerchantProfile_isVerified_acceptsOrders_isSponsored_featuredRank_idx"
  ON "MerchantProfile" ("isVerified", "acceptsOrders", "isSponsored", "featuredRank");
CREATE INDEX IF NOT EXISTS "DriverProfile_isOnline_vehicleType_idx"
  ON "DriverProfile" ("isOnline", "vehicleType");
CREATE INDEX IF NOT EXISTS "Order_merchantBranchId_idx"
  ON "Order" ("merchantBranchId");
CREATE INDEX IF NOT EXISTS "Order_status_type_createdAt_idx"
  ON "Order" ("status", "type", "createdAt");
