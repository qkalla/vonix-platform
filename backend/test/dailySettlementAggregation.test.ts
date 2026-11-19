import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import {
  aggregateDailySettlements,
  SETTLEMENT_TIME_ZONE,
  yerevanDateKey,
} from "../src/dailySettlementAggregation.js";

test("Yerevan business days begin at 20:00 UTC", () => {
  assert.equal(SETTLEMENT_TIME_ZONE, "Asia/Yerevan");
  assert.equal(yerevanDateKey(new Date("2026-11-02T19:59:59.999Z")), "2026-11-02");
  assert.equal(yerevanDateKey(new Date("2026-11-02T20:00:00.000Z")), "2026-11-03");
});

test("aggregation catches up closed days using every ledger entry exactly as recorded", async () => {
  const queries: Prisma.Sql[] = [];
  const commands: Prisma.Sql[] = [];
  const client = {
    $transaction: async <T>(
      callback: (transaction: {
        $queryRaw: <R>(query: Prisma.Sql) => Promise<R>;
        $executeRaw: (query: Prisma.Sql) => Promise<number>;
      }) => Promise<T>,
    ) => callback({
      $queryRaw: async <R>(query: Prisma.Sql) => {
        queries.push(query);
        return (queries.length === 1
          ? [{ locked: true }]
          : [{ firstSettlementDate: "2026-10-30" }]) as R;
      },
      $executeRaw: async (query: Prisma.Sql) => {
        commands.push(query);
        return 1;
      },
    }),
  };

  await aggregateDailySettlements(client, new Date("2026-11-02T20:00:00.000Z"));

  assert.equal(queries.length, 2);
  assert.match(queries[0]!.sql, /pg_advisory_xact_lock/);
  assert.match(queries[0]!.sql, /SELECT TRUE AS locked/);
  assert.match(queries[1]!.sql, /MIN\(/);
  assert.equal(commands.length, 2);
  assert.match(commands[0]!.sql, /DELETE FROM "DailySettlementAggregate"/);
  assert.deepEqual(commands[0]!.values, ["2026-10-30", "2026-11-03"]);

  const aggregateSql = commands[1]!.sql;
  assert.match(aggregateSql, /INSERT INTO "DailySettlementAggregate"/);
  assert.match(aggregateSql, /gen_random_uuid\(\)::text/);
  assert.match(aggregateSql, /FROM "OrderLedgerEntry"/);
  assert.match(aggregateSql, /SUM\("entry"\."grossAmd"\)/);
  assert.match(aggregateSql, /SUM\("entry"\."commissionAmd"\)/);
  assert.match(aggregateSql, /SUM\("entry"\."payoutAmd"\)/);
  assert.match(aggregateSql, /COUNT\(\*\)/);
  assert.match(aggregateSql, /AT TIME ZONE 'Asia\/Yerevan'/);
  assert.match(aggregateSql, /GROUP BY/);
  assert.doesNotMatch(aggregateSql, /entryType.*SETTLEMENT/);
  assert.deepEqual(commands[1]!.values, ["2026-10-30", "2026-11-03"]);
});

test("aggregation with no completed ledger days performs no writes", async () => {
  let executeCount = 0;
  let queryCount = 0;
  const client = {
    $transaction: async <T>(
      callback: (transaction: {
        $queryRaw: <R>(query: Prisma.Sql) => Promise<R>;
        $executeRaw: (query: Prisma.Sql) => Promise<number>;
      }) => Promise<T>,
    ) => callback({
      $queryRaw: async <R>() => {
        queryCount += 1;
        return (queryCount === 1
          ? [{ locked: true }]
          : [{ firstSettlementDate: null }]) as R;
      },
      $executeRaw: async () => {
        executeCount += 1;
        return 1;
      },
    }),
  };

  await aggregateDailySettlements(client, new Date("2026-11-02T19:00:00.000Z"));

  assert.equal(queryCount, 2);
  assert.equal(executeCount, 0);
});
