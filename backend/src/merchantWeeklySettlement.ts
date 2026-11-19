import { prisma } from "./db.js";

function previousYerevanWeek(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yerevan",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === type)?.value;
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  if (!date || date.includes("undefined")) {
    throw new Error("Unable to calculate the Yerevan settlement date.");
  }
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Yerevan",
    weekday: "short",
  }).format(now);
  const daysSinceMonday: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  const offset = daysSinceMonday[weekday];
  if (offset === undefined) {
    throw new Error("Unable to calculate the Yerevan settlement week.");
  }
  const thisWeekStart = new Date(`${date}T00:00:00+04:00`);
  const start = new Date(thisWeekStart.getTime() - (offset + 7) * 86_400_000);
  const end = new Date(start.getTime() + 7 * 86_400_000);
  const databaseDate = (value: Date) => {
    const localParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Yerevan",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value);
    const getPart = (type: Intl.DateTimeFormatPartTypes) =>
      localParts.find((partValue) => partValue.type === type)?.value;
    return new Date(
      `${getPart("year")}-${getPart("month")}-${getPart("day")}T00:00:00.000Z`,
    );
  };
  return {
    start,
    end,
    periodStart: databaseDate(start),
    periodEnd: databaseDate(new Date(end.getTime() - 86_400_000)),
  };
}

export async function generateMerchantWeeklySettlement(
  merchantId: string,
  now = new Date(),
) {
  const period = previousYerevanWeek(now);
  const entries = await prisma.orderLedgerEntry.findMany({
    where: {
      merchantId,
      party: "MERCHANT",
      entryType: "SETTLEMENT",
      createdAt: { gte: period.start, lt: period.end },
    },
    select: {
      grossAmd: true,
      commissionAmd: true,
      payoutAmd: true,
    },
  });
  const totals = entries.reduce(
    (result, entry) => ({
      grossSalesAmd: result.grossSalesAmd + entry.grossAmd,
      commissionAmd: result.commissionAmd + entry.commissionAmd,
      payoutAmountAmd: result.payoutAmountAmd + entry.payoutAmd,
    }),
    { grossSalesAmd: 0, commissionAmd: 0, payoutAmountAmd: 0 },
  );
  const existing = await prisma.merchantWeeklySettlement.findUnique({
    where: {
      merchantId_periodStart: {
        merchantId,
        periodStart: period.periodStart,
      },
    },
  });
  if (existing?.status === "PAID") return existing;
  return prisma.merchantWeeklySettlement.upsert({
    where: {
      merchantId_periodStart: {
        merchantId,
        periodStart: period.periodStart,
      },
    },
    create: {
      merchantId,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      orderCount: entries.length,
      ...totals,
    },
    update: {
      periodEnd: period.periodEnd,
      orderCount: entries.length,
      ...totals,
    },
  });
}

export async function generateWeeklyMerchantSettlements() {
  const merchants = await prisma.merchantProfile.findMany({
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (let index = 0; index < merchants.length; index += 20) {
    await Promise.all(
      merchants
        .slice(index, index + 20)
        .map(({ id }) => generateMerchantWeeklySettlement(id)),
    );
  }
  return merchants.length;
}
