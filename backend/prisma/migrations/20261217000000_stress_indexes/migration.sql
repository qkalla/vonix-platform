-- Composite indexes for 100-1,000 concurrent user storefront/quote/order load.
CREATE INDEX IF NOT EXISTS "MerchantProfile_isVerified_acceptsOrders_isSponsored_featuredRank_idx"
  ON "MerchantProfile"("isVerified", "acceptsOrders", "isSponsored", "featuredRank");
CREATE INDEX IF NOT EXISTS "CatalogItem_sectionId_idx" ON "CatalogItem"("sectionId");
CREATE INDEX IF NOT EXISTS "Order_merchantId_createdAt_idx" ON "Order"("merchantId", "createdAt");
