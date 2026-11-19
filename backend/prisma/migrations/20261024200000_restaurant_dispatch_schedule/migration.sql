ALTER TABLE "Order"
ADD COLUMN "prepMinutes" INTEGER,
ADD COLUMN "dispatchScheduledAt" TIMESTAMP(3);

CREATE INDEX "Order_status_dispatchScheduledAt_idx"
ON "Order"("status", "dispatchScheduledAt");
