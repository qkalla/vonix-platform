ALTER TABLE "CatalogItem"
ADD COLUMN "requiresPrescription" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "MerchantBranch" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "latitude" DECIMAL(10,7) NOT NULL,
  "longitude" DECIMAL(10,7) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantBranch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MerchantBranch_merchantId_fkey"
    FOREIGN KEY ("merchantId") REFERENCES "MerchantProfile"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "MerchantBranch_merchantId_isActive_idx"
ON "MerchantBranch"("merchantId", "isActive");

CREATE INDEX "MerchantBranch_latitude_longitude_idx"
ON "MerchantBranch"("latitude", "longitude");

ALTER TABLE "Order"
ADD COLUMN "merchantBranchId" TEXT;

ALTER TABLE "Order"
ADD CONSTRAINT "Order_merchantBranchId_fkey"
FOREIGN KEY ("merchantBranchId") REFERENCES "MerchantBranch"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Order_merchantBranchId_idx" ON "Order"("merchantBranchId");
