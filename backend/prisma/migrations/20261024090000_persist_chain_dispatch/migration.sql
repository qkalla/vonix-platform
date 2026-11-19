ALTER TABLE "Order"
ADD COLUMN "isQueued" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "chainRoutes" JSONB;

CREATE UNIQUE INDEX "Order_driverProfileId_isQueued_true_key"
ON "Order"("driverProfileId")
WHERE "driverProfileId" IS NOT NULL
  AND "isQueued" = true
  AND "status" NOT IN ('COMPLETED', 'DELIVERED', 'CANCELLED');
