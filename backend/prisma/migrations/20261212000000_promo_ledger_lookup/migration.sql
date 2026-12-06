-- Ledger rows are append-only claims; uniqueness is enforced by counting
-- matching phone/device/user claims, not by unique indexes (a promo with
-- maxUsesPerUser > 1 must allow repeated claims by the same identity).
DROP INDEX IF EXISTS "PromoClaimLedger_promoCodeId_phoneHash_key";
DROP INDEX IF EXISTS "PromoClaimLedger_promoCodeId_deviceHash_key";
CREATE INDEX IF NOT EXISTS "PromoClaimLedger_promoCodeId_phoneHash_idx" ON "PromoClaimLedger"("promoCodeId", "phoneHash");
CREATE INDEX IF NOT EXISTS "PromoClaimLedger_promoCodeId_deviceHash_idx" ON "PromoClaimLedger"("promoCodeId", "deviceHash");
CREATE INDEX IF NOT EXISTS "PromoClaimLedger_promoCodeId_userId_idx" ON "PromoClaimLedger"("promoCodeId", "userId");
