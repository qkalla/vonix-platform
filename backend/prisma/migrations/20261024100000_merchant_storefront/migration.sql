ALTER TABLE "MerchantProfile"
ADD COLUMN "acceptsOrders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "imageUrl" TEXT;

CREATE TYPE "StoreOrderStatus" AS ENUM (
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'READY_FOR_PICKUP'
);

ALTER TABLE "Order"
ADD COLUMN "storeStatus" "StoreOrderStatus";

UPDATE "Order"
SET "storeStatus" = CASE
  WHEN "status" = 'ACCEPTED' THEN 'ACCEPTED'::"StoreOrderStatus"
  WHEN "status" = 'PREPARING' THEN 'PREPARING'::"StoreOrderStatus"
  WHEN "status" IN ('READY_FOR_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED')
    THEN 'READY_FOR_PICKUP'::"StoreOrderStatus"
  ELSE 'PENDING'::"StoreOrderStatus"
END
WHERE "merchantId" IS NOT NULL;

CREATE INDEX "Order_status_serviceTier_storeStatus_createdAt_idx"
ON "Order"("status", "serviceTier", "storeStatus", "createdAt");

CREATE TABLE "CatalogOptionGroup" (
  "id" TEXT NOT NULL,
  "catalogItemId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "required" BOOLEAN NOT NULL DEFAULT false,
  "minSelections" INTEGER NOT NULL DEFAULT 0,
  "maxSelections" INTEGER NOT NULL DEFAULT 1,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CatalogOptionGroup_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CatalogOptionGroup_catalogItemId_fkey"
    FOREIGN KEY ("catalogItemId") REFERENCES "CatalogItem"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CatalogOptionGroup_catalogItemId_sortOrder_idx"
ON "CatalogOptionGroup"("catalogItemId", "sortOrder");

CREATE TABLE "CatalogOption" (
  "id" TEXT NOT NULL,
  "groupId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "priceDeltaAmd" INTEGER NOT NULL DEFAULT 0,
  "isAvailable" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CatalogOption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CatalogOption_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "CatalogOptionGroup"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CatalogOption_groupId_sortOrder_idx"
ON "CatalogOption"("groupId", "sortOrder");
