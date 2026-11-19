CREATE TYPE "ServiceTier" AS ENUM (
  'START',
  'COMFORT',
  'BUSINESS',
  'MOPED_EXPRESS',
  'CARGO',
  'FOOD_DELIVERY',
  'GROCERY',
  'PHARMACY'
);

ALTER TABLE "DriverProfile"
ADD COLUMN "serviceTier" "ServiceTier";

UPDATE "DriverProfile"
SET "serviceTier" = 'START'
WHERE "vehicleType" = 'CAR';

UPDATE "DriverProfile"
SET "serviceTier" = 'MOPED_EXPRESS'
WHERE "vehicleType" IN ('MOPED', 'MOTORCYCLE');

UPDATE "DriverProfile"
SET "serviceTier" = 'CARGO'
WHERE "vehicleType" IN ('VAN', 'SPRINTER', 'TRUCK');

ALTER TABLE "Order"
ADD COLUMN "serviceTier" "ServiceTier";

UPDATE "Order"
SET "serviceTier" = CASE "type"
  WHEN 'RIDE' THEN 'START'::"ServiceTier"
  WHEN 'EXPRESS_MOPED' THEN 'MOPED_EXPRESS'::"ServiceTier"
  WHEN 'CARGO' THEN 'CARGO'::"ServiceTier"
  WHEN 'FOOD_DELIVERY' THEN 'FOOD_DELIVERY'::"ServiceTier"
  WHEN 'GROCERY_PICKUP' THEN 'GROCERY'::"ServiceTier"
  WHEN 'PHARMA_PRESCRIPTION' THEN 'PHARMACY'::"ServiceTier"
END;

CREATE INDEX "Order_status_type_serviceTier_createdAt_idx"
ON "Order"("status", "type", "serviceTier", "createdAt");
