ALTER TABLE "VonixCoinEntry"
ADD COLUMN "remainingCoins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "expiresAt" TIMESTAMP(3);

UPDATE "VonixCoinEntry"
SET "expiresAt" = "createdAt" + INTERVAL '30 days'
WHERE "type" = 'EARN';

WITH earned AS (
  SELECT
    entry."id",
    entry."userId",
    entry."amount",
    entry."expiresAt",
    COALESCE(
      SUM(entry."amount") OVER (
        PARTITION BY entry."userId"
        ORDER BY entry."createdAt", entry."id"
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ),
      0
    ) AS "coinsBefore",
    SUM(entry."amount") OVER (PARTITION BY entry."userId") AS "totalEarned"
  FROM "VonixCoinEntry" AS entry
  WHERE entry."type" = 'EARN'
),
debits AS (
  SELECT
    entry."userId",
    COALESCE(-SUM(entry."amount"), 0) AS "totalDebited"
  FROM "VonixCoinEntry" AS entry
  WHERE entry."amount" < 0
  GROUP BY entry."userId"
),
remaining AS (
  SELECT
    earned."id",
    CASE
      WHEN earned."expiresAt" <= CURRENT_TIMESTAMP THEN 0
      ELSE GREATEST(
        0,
        LEAST(
          earned."amount",
          earned."totalEarned" - COALESCE(debits."totalDebited", 0) -
            earned."coinsBefore"
        )
      )
    END AS "remainingCoins"
  FROM earned
  LEFT JOIN debits ON debits."userId" = earned."userId"
)
UPDATE "VonixCoinEntry" AS entry
SET "remainingCoins" = remaining."remainingCoins"
FROM remaining
WHERE entry."id" = remaining."id";

UPDATE "VonixCoinWallet" AS wallet
SET
  "balanceCoins" = COALESCE(lots."liveBalance", 0),
  "lastActivityAt" = CURRENT_TIMESTAMP
FROM (
  SELECT
    entry."userId",
    SUM(entry."remainingCoins") AS "liveBalance"
  FROM "VonixCoinEntry" AS entry
  WHERE entry."type" = 'EARN'
  GROUP BY entry."userId"
) AS lots
WHERE wallet."userId" = lots."userId";

UPDATE "VonixCoinWallet" AS wallet
SET "balanceCoins" = 0, "lastActivityAt" = CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1
  FROM "VonixCoinEntry" AS entry
  WHERE entry."userId" = wallet."userId"
    AND entry."type" = 'EARN'
    AND entry."remainingCoins" > 0
);

CREATE INDEX "VonixCoinEntry_type_expiresAt_idx"
ON "VonixCoinEntry"("type", "expiresAt");
