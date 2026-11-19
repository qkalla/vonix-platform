ALTER TABLE "Order"
ADD COLUMN "routeQuoteId" TEXT,
ADD COLUMN "scheduledPickupAt" TIMESTAMP(3),
ADD COLUMN "deliveryDetails" JSONB;

CREATE UNIQUE INDEX "Order_routeQuoteId_key" ON "Order"("routeQuoteId");
