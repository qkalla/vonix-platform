ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "scheduledFor" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "acceptDeadlineAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Order_acceptDeadlineAt_idx" ON "Order"("acceptDeadlineAt");
