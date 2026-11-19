UPDATE "User"
SET "id" = 'usr_' || gen_random_uuid()::text;

UPDATE "DriverProfile"
SET "id" = 'drv_' || gen_random_uuid()::text;

UPDATE "MerchantProfile"
SET "id" = 'mrt_' || gen_random_uuid()::text;

UPDATE "Order"
SET "id" = 'ord_' || gen_random_uuid()::text;

ALTER TABLE "User"
ALTER COLUMN "id" SET DEFAULT ('usr_' || gen_random_uuid()::text);
ALTER TABLE "DriverProfile"
ALTER COLUMN "id" SET DEFAULT ('drv_' || gen_random_uuid()::text);
ALTER TABLE "MerchantProfile"
ALTER COLUMN "id" SET DEFAULT ('mrt_' || gen_random_uuid()::text);
ALTER TABLE "Order"
ALTER COLUMN "id" SET DEFAULT ('ord_' || gen_random_uuid()::text);

ALTER TABLE "User"
ADD CONSTRAINT "User_id_prefixed_uuid_v4_check"
CHECK ("id" ~* '^usr_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
ALTER TABLE "DriverProfile"
ADD CONSTRAINT "DriverProfile_id_prefixed_uuid_v4_check"
CHECK ("id" ~* '^drv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
ALTER TABLE "MerchantProfile"
ADD CONSTRAINT "MerchantProfile_id_prefixed_uuid_v4_check"
CHECK ("id" ~* '^mrt_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
ALTER TABLE "Order"
ADD CONSTRAINT "Order_id_prefixed_uuid_v4_check"
CHECK ("id" ~* '^ord_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

ALTER TABLE "OrderLedgerEntry"
ADD COLUMN "accountId" TEXT;

UPDATE "OrderLedgerEntry"
SET "accountId" = CASE "party"
    WHEN 'DRIVER' THEN "driverProfileId"
    WHEN 'MERCHANT' THEN "merchantId"
    WHEN 'VONIX' THEN 'vonix_platform'
END;

ALTER TABLE "OrderLedgerEntry"
ALTER COLUMN "accountId" SET NOT NULL;

ALTER TABLE "OrderLedgerEntry"
ADD CONSTRAINT "OrderLedgerEntry_account_party_check"
CHECK (
    ("party" = 'DRIVER' AND "driverProfileId" IS NOT NULL AND "accountId" = "driverProfileId") OR
    ("party" = 'MERCHANT' AND "merchantId" IS NOT NULL AND "accountId" = "merchantId") OR
    ("party" = 'VONIX' AND "accountId" = 'vonix_platform')
);

CREATE INDEX "OrderLedgerEntry_accountId_createdAt_idx"
ON "OrderLedgerEntry"("accountId", "createdAt");
