ALTER TABLE "OrderLedgerEntry"
DROP CONSTRAINT "OrderLedgerEntry_account_party_check";

ALTER TABLE "OrderLedgerEntry"
ADD CONSTRAINT "OrderLedgerEntry_account_party_check"
CHECK (
    (
        "party" = 'DRIVER' AND
        "accountId" ~* '^drv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' AND
        ("driverProfileId" IS NULL OR "accountId" = "driverProfileId")
    ) OR
    (
        "party" = 'MERCHANT' AND
        "accountId" ~* '^mrt_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' AND
        ("merchantId" IS NULL OR "accountId" = "merchantId")
    ) OR
    ("party" = 'VONIX' AND "accountId" = 'vonix_platform')
);
