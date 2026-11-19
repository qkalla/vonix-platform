CREATE TABLE "DailySettlementAggregate" (
    "id" TEXT NOT NULL,
    "settlementDate" DATE NOT NULL,
    "party" "SettlementParty" NOT NULL,
    "accountId" TEXT NOT NULL,
    "grossAmd" INTEGER NOT NULL,
    "commissionAmd" INTEGER NOT NULL,
    "payoutAmd" INTEGER NOT NULL,
    "entryCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailySettlementAggregate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DailySettlementAggregate_settlementDate_party_accountId_key"
ON "DailySettlementAggregate"("settlementDate", "party", "accountId");
CREATE INDEX "DailySettlementAggregate_settlementDate_idx"
ON "DailySettlementAggregate"("settlementDate");
