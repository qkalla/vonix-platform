CREATE TYPE "DeliveryVertical" AS ENUM (
    'RESTAURANT',
    'MARKET',
    'PHARMACY',
    'SHOP',
    'BEAUTY'
);

ALTER TABLE "MerchantProfile"
    ADD COLUMN "deliveryFeeOverrideAmd" INTEGER,
    ADD COLUMN "deliveryFreeThresholdAmd" INTEGER,
    ADD COLUMN "deliveryPromoFeeAmd" INTEGER;

ALTER TABLE "MerchantProfile"
    ADD CONSTRAINT "MerchantProfile_deliveryFeeOverrideAmd_nonnegative"
        CHECK ("deliveryFeeOverrideAmd" IS NULL OR "deliveryFeeOverrideAmd" >= 0),
    ADD CONSTRAINT "MerchantProfile_deliveryFreeThresholdAmd_nonnegative"
        CHECK ("deliveryFreeThresholdAmd" IS NULL OR "deliveryFreeThresholdAmd" >= 0),
    ADD CONSTRAINT "MerchantProfile_deliveryPromoFeeAmd_nonnegative"
        CHECK ("deliveryPromoFeeAmd" IS NULL OR "deliveryPromoFeeAmd" >= 0);

CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "polygon" JSONB NOT NULL,
    "serviceTypes" "DeliveryVertical"[] NOT NULL,
    "baseFeeAmd" INTEGER NOT NULL DEFAULT 500,
    "includedKm" DECIMAL(7,2) NOT NULL DEFAULT 2,
    "perKmAmd" INTEGER NOT NULL DEFAULT 150,
    "minOrderAmd" INTEGER NOT NULL DEFAULT 0,
    "freeDeliveryThresholdAmd" INTEGER,
    "surgeMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1,
    "maxDeliveryKm" DECIMAL(7,2) NOT NULL DEFAULT 25,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DeliveryZone_baseFeeAmd_nonnegative" CHECK ("baseFeeAmd" >= 0),
    CONSTRAINT "DeliveryZone_includedKm_nonnegative" CHECK ("includedKm" >= 0),
    CONSTRAINT "DeliveryZone_perKmAmd_nonnegative" CHECK ("perKmAmd" >= 0),
    CONSTRAINT "DeliveryZone_minOrderAmd_nonnegative" CHECK ("minOrderAmd" >= 0),
    CONSTRAINT "DeliveryZone_freeDeliveryThresholdAmd_nonnegative"
        CHECK ("freeDeliveryThresholdAmd" IS NULL OR "freeDeliveryThresholdAmd" >= 0),
    CONSTRAINT "DeliveryZone_surgeMultiplier_range"
        CHECK ("surgeMultiplier" >= 1 AND "surgeMultiplier" <= 5),
    CONSTRAINT "DeliveryZone_maxDeliveryKm_positive" CHECK ("maxDeliveryKm" > 0),
    CONSTRAINT "DeliveryZone_polygon_type"
        CHECK (jsonb_typeof("polygon") = 'object' AND "polygon"->>'type' = 'Polygon'),
    CONSTRAINT "DeliveryZone_serviceTypes_nonempty"
        CHECK (cardinality("serviceTypes") > 0)
);

CREATE INDEX "DeliveryZone_isActive_priority_updatedAt_idx"
    ON "DeliveryZone" ("isActive", "priority", "updatedAt");
CREATE INDEX "DeliveryZone_serviceTypes_idx"
    ON "DeliveryZone" USING GIN ("serviceTypes");

CREATE TABLE "DeliveryPricingRule" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "baseFeeAmd" INTEGER NOT NULL DEFAULT 500,
    "includedKm" DECIMAL(7,2) NOT NULL DEFAULT 2,
    "perKmAmd" INTEGER NOT NULL DEFAULT 150,
    "minOrderAmd" INTEGER NOT NULL DEFAULT 0,
    "freeDeliveryThresholdAmd" INTEGER,
    "surgeMultiplier" DECIMAL(5,2) NOT NULL DEFAULT 1,
    "maxDeliveryKm" DECIMAL(7,2) NOT NULL DEFAULT 25,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryPricingRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DeliveryPricingRule_id_default" CHECK ("id" = 'default'),
    CONSTRAINT "DeliveryPricingRule_baseFeeAmd_nonnegative" CHECK ("baseFeeAmd" >= 0),
    CONSTRAINT "DeliveryPricingRule_includedKm_nonnegative" CHECK ("includedKm" >= 0),
    CONSTRAINT "DeliveryPricingRule_perKmAmd_nonnegative" CHECK ("perKmAmd" >= 0),
    CONSTRAINT "DeliveryPricingRule_minOrderAmd_nonnegative" CHECK ("minOrderAmd" >= 0),
    CONSTRAINT "DeliveryPricingRule_freeDeliveryThresholdAmd_nonnegative"
        CHECK ("freeDeliveryThresholdAmd" IS NULL OR "freeDeliveryThresholdAmd" >= 0),
    CONSTRAINT "DeliveryPricingRule_surgeMultiplier_range"
        CHECK ("surgeMultiplier" >= 1 AND "surgeMultiplier" <= 5),
    CONSTRAINT "DeliveryPricingRule_maxDeliveryKm_positive" CHECK ("maxDeliveryKm" > 0)
);
