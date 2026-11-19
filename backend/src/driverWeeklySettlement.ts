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
  const currentDay = new Date(`${date}T00:00:00+04:00`);
  const thisWeekStart = new Date(currentDay.getTime() - offset * 86_400_000);
  const start = new Date(thisWeekStart.getTime() - 7 * 86_400_000);
  const end = thisWeekStart;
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

function straightLineDistanceMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
    Math.cos(radians(to.latitude)) *
    Math.sin(dLon / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export async function generateDriverWeeklySettlement(
  driverProfileId: string,
  now = new Date(),
) {
  const period = previousYerevanWeek(now);
  const entries = await prisma.orderLedgerEntry.findMany({
    where: {
      driverProfileId,
      party: "DRIVER",
      entryType: "SETTLEMENT",
      createdAt: { gte: period.start, lt: period.end },
    },
    select: {
      commissionAmd: true,
      payoutAmd: true,
      order: {
        select: {
          paymentMethod: true,
          fareAmd: true,
          pickupLatitude: true,
          pickupLongitude: true,
          dropoffLatitude: true,
          dropoffLongitude: true,
        },
      },
    },
  });
  const cashEntries = entries.filter((entry) => entry.order.paymentMethod === "CASH");
  const cardEntries = entries.filter((entry) => entry.order.paymentMethod !== "CASH");
  const distanceMeters = entries.reduce(
    (sum, entry) =>
      sum +
      straightLineDistanceMeters(
        {
          latitude: Number(entry.order.pickupLatitude),
          longitude: Number(entry.order.pickupLongitude),
        },
        {
          latitude: Number(entry.order.dropoffLatitude),
          longitude: Number(entry.order.dropoffLongitude),
        },
      ),
    0,
  );
  return prisma.driverWeeklySettlement.upsert({
    where: {
      driverProfileId_periodStart: {
        driverProfileId,
        periodStart: period.periodStart,
      },
    },
    create: {
      driverProfileId,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      tripCount: entries.length,
      distanceMeters,
      cashCollectedAmd: cashEntries.reduce(
        (sum, entry) => sum + entry.order.fareAmd,
        0,
      ),
      grossEarningsAmd: entries.reduce((sum, entry) => sum + entry.payoutAmd, 0),
      cashDebtAmd: cashEntries.reduce(
        (sum, entry) => sum + entry.commissionAmd,
        0,
      ),
      transferAmountAmd: cardEntries.reduce(
        (sum, entry) => sum + entry.payoutAmd,
        0,
      ),
    },
    update: {
      periodEnd: period.periodEnd,
      tripCount: entries.length,
      distanceMeters,
      cashCollectedAmd: cashEntries.reduce(
        (sum, entry) => sum + entry.order.fareAmd,
        0,
      ),
      grossEarningsAmd: entries.reduce((sum, entry) => sum + entry.payoutAmd, 0),
      cashDebtAmd: cashEntries.reduce(
        (sum, entry) => sum + entry.commissionAmd,
        0,
      ),
      transferAmountAmd: cardEntries.reduce(
        (sum, entry) => sum + entry.payoutAmd,
        0,
      ),
    },
  });
}

export async function generateWeeklyDriverSettlements() {
  const drivers = await prisma.driverProfile.findMany({
    select: { id: true },
    orderBy: { id: "asc" },
  });
  for (let index = 0; index < drivers.length; index += 20) {
    const batch = drivers.slice(index, index + 20);
    await Promise.all(
      batch.map(({ id }) => generateDriverWeeklySettlement(id)),
    );
  }
  return drivers.length;
}
