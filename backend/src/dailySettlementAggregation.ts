import { Prisma, type PrismaClient } from "@prisma/client";

export const SETTLEMENT_TIME_ZONE = "Asia/Yerevan";

const yerevanDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SETTLEMENT_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function yerevanDateKey(date: Date): string {
  const parts = yerevanDateFormatter.formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

type SettlementAggregationClient = Pick<PrismaClient, "$transaction">;

export async function aggregateDailySettlements(
  client: SettlementAggregationClient,
  now: Date = new Date(),
): Promise<void> {
  const today = yerevanDateKey(now);

  await client.$transaction(async (transaction) => {
    await transaction.$queryRaw<{ locked: boolean }[]>(Prisma.sql`
      WITH settlement_lock AS MATERIALIZED (
        SELECT pg_advisory_xact_lock(7419202601)
      )
      SELECT TRUE AS locked
      FROM settlement_lock
    `);

    const [earliest] = await transaction.$queryRaw<
      { firstSettlementDate: string | null }[]
    >(Prisma.sql`
      SELECT MIN(("createdAt" AT TIME ZONE 'Asia/Yerevan')::date)::text
        AS "firstSettlementDate"
      FROM "OrderLedgerEntry"
    `);

    const firstSettlementDate = earliest?.firstSettlementDate;
    if (!firstSettlementDate || firstSettlementDate >= today) return;

    await transaction.$executeRaw(Prisma.sql`
      DELETE FROM "DailySettlementAggregate"
      WHERE "settlementDate" >= ${firstSettlementDate}::date
        AND "settlementDate" < ${today}::date
    `);

    await transaction.$executeRaw(Prisma.sql`
      INSERT INTO "DailySettlementAggregate" (
        "id",
        "settlementDate",
        "party",
        "accountId",
        "grossAmd",
        "commissionAmd",
        "payoutAmd",
        "entryCount",
        "createdAt",
        "updatedAt"
      )
      SELECT
        gen_random_uuid()::text,
        ("entry"."createdAt" AT TIME ZONE 'Asia/Yerevan')::date,
        "entry"."party",
        "entry"."accountId",
        SUM("entry"."grossAmd")::integer,
        SUM("entry"."commissionAmd")::integer,
        SUM("entry"."payoutAmd")::integer,
        COUNT(*)::integer,
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      FROM "OrderLedgerEntry" AS "entry"
      WHERE "entry"."createdAt" >= (
          ${firstSettlementDate}::date::timestamp AT TIME ZONE 'Asia/Yerevan'
        )
        AND "entry"."createdAt" < (
          ${today}::date::timestamp AT TIME ZONE 'Asia/Yerevan'
        )
      GROUP BY
        ("entry"."createdAt" AT TIME ZONE 'Asia/Yerevan')::date,
        "entry"."party",
        "entry"."accountId"
    `);
  });
}
