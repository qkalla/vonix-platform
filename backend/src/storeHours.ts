import type { Prisma } from "@prisma/client";

/**
 * Store working-hours engine (Asia/Yerevan, UTC+4).
 *
 * Hours live in `MerchantProfile.storeSettings.operatingHours` as
 * `{ "mon": { "open": "09:00", "close": "22:00" }, ... }` — written by the
 * partner dashboard via PATCH /v1/merchants/me/store. Manual overrides:
 * `storeSettings.status` ("open" | "busy" | "paused" | "closed") and
 * `storeSettings.holidayClosed`. `acceptsOrders=false` is the hard
 * offline switch and is handled by callers before this module runs.
 */

export type StoreDayKey =
  | "mon"
  | "tue"
  | "wed"
  | "thu"
  | "fri"
  | "sat"
  | "sun";

export type StoreHoursWindow = { open: string; close: string };
export type StoreHoursMap = Partial<Record<StoreDayKey, StoreHoursWindow>>;

export type StoreSettingsLike = {
  status?: unknown;
  holidayClosed?: unknown;
  operatingHours?: unknown;
} | null;

export type StoreAvailability = {
  /** Merchant is verified, acceptsOrders, not manually closed/paused, not on holiday. */
  accepting: boolean;
  /** Within weekly operating hours right now. */
  openNow: boolean;
  /** Next moment the store opens (ISO), when it is currently closed by hours. */
  opensAt: string | null;
  /** Manual status from storeSettings (open/busy/paused/closed) or null. */
  status: string | null;
  /** Why the store is unavailable, for exact client errors. */
  reason: "ONLINE" | "MANUALLY_CLOSED" | "HOLIDAY_CLOSED" | "OUTSIDE_HOURS" | "NO_HOURS";
};

const DAY_KEYS: StoreDayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const DAY_ALIASES: Record<string, StoreDayKey> = {
  mon: "mon", monday: "mon",
  tue: "tue", tues: "tue", tuesday: "tue",
  wed: "wed", wednesday: "wed",
  thu: "thu", thur: "thu", thurs: "thu", thursday: "thu",
  fri: "fri", friday: "fri",
  sat: "sat", saturday: "sat",
  sun: "sun", sunday: "sun",
};

function normalizeDayKey(raw: string): StoreDayKey | null {
  return DAY_ALIASES[raw.trim().toLowerCase()] ?? null;
}

function parseHHMM(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Parse storeSettings.operatingHours into a normalized weekly map. */
export function parseOperatingHours(raw: unknown): StoreHoursMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: StoreHoursMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const day = normalizeDayKey(key);
    if (!day || !value || typeof value !== "object") continue;
    const window = value as Record<string, unknown>;
    const open = parseHHMM(window.open);
    const close = parseHHMM(window.close);
    if (open === null || close === null || open === close) continue;
    result[day] = {
      open: `${String(Math.floor(open / 60)).padStart(2, "0")}:${String(open % 60).padStart(2, "0")}`,
      close: `${String(Math.floor(close / 60)).padStart(2, "0")}:${String(close % 60).padStart(2, "0")}`,
    };
  }
  return result;
}

/** Current wall-clock parts in Asia/Yereven (UTC+4, no DST). */
export function yerevanParts(now: Date): {
  dayIndex: number; // 0 = Sunday
  dayKey: StoreDayKey;
  minutes: number;
  dateKey: string; // YYYY-MM-DD in Yerevan
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Yerevan",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, StoreDayKey> = {
    Sun: "sun", Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat",
  };
  const dayKey = weekdayMap[get("weekday")] ?? "mon";
  const dayIndex = DAY_KEYS.indexOf(dayKey) + 1; // mon=1..sun=0 handled below
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return {
    dayIndex: dayKey === "sun" ? 0 : DAY_KEYS.indexOf(dayKey) + 1,
    dayKey,
    minutes: hour * 60 + minute,
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

function windowMinutes(window: StoreHoursWindow): { open: number; close: number } | null {
  const open = parseHHMM(window.open);
  const close = parseHHMM(window.close);
  if (open === null || close === null || open === close) return null;
  // Overnight windows (close <= open) run past midnight.
  return { open, close: close <= open ? close + 24 * 60 : close };
}

function isWithinWindow(minutes: number, win: { open: number; close: number }): boolean {
  return minutes >= win.open && minutes < win.close;
}

/**
 * Compute real-time availability for a merchant.
 * `accepting` covers hard gates (acceptsOrders, manual status, holiday);
 * `openNow` additionally requires the current time to be inside weekly hours
 * when hours are configured. Stores with no configured hours are treated as
 * open whenever they are accepting (legacy merchants).
 */
export function storeAvailability(
  merchant: {
    acceptsOrders: boolean;
    storeSettings?: Prisma.JsonValue | StoreSettingsLike;
  },
  now: Date = new Date(),
): StoreAvailability {
  const settings =
    merchant.storeSettings && typeof merchant.storeSettings === "object"
      ? (merchant.storeSettings as StoreSettingsLike)
      : null;
  const status =
    typeof settings?.status === "string" && settings.status.trim()
      ? settings.status.trim().toLowerCase()
      : null;
  const base = {
    accepting: merchant.acceptsOrders,
    status,
    openNow: false,
    opensAt: null as string | null,
  };
  if (!merchant.acceptsOrders) {
    return { ...base, reason: "MANUALLY_CLOSED" };
  }
  if (status === "closed" || status === "paused") {
    return { ...base, accepting: false, reason: "MANUALLY_CLOSED" };
  }
  if (settings?.holidayClosed === true) {
    return { ...base, accepting: false, reason: "HOLIDAY_CLOSED" };
  }

  const hours = parseOperatingHours(settings?.operatingHours);
  const hasAnyHours = Object.keys(hours).length > 0;
  if (!hasAnyHours) {
    // No schedule configured — available whenever accepting.
    return { ...base, openNow: true, reason: "ONLINE" };
  }

  const parts = yerevanParts(now);
  const todayWindow = hours[parts.dayKey];
  const today = todayWindow ? windowMinutes(todayWindow) : null;
  // Overnight spillover: yesterday's window may still be open after midnight.
  const yesterdayKey = DAY_KEYS[(DAY_KEYS.indexOf(parts.dayKey) + 6) % 7] ?? "sun";
  const yesterdayWindow = hours[yesterdayKey];
  const yesterday = yesterdayWindow ? windowMinutes(yesterdayWindow) : null;

  if (today && isWithinWindow(parts.minutes, today)) {
    return { ...base, openNow: true, reason: "ONLINE" };
  }
  // Yesterday's overnight window (close past midnight) may still be running.
  if (yesterday && yesterday.close > 24 * 60 && parts.minutes < yesterday.close - 24 * 60) {
    return { ...base, openNow: true, reason: "ONLINE" };
  }

  // Find the next opening within the next 8 days.
  for (let offset = 0; offset < 8; offset += 1) {
    const dayKey = DAY_KEYS[(DAY_KEYS.indexOf(parts.dayKey) + offset) % 7] ?? "mon";
    const window = hours[dayKey];
    if (!window) continue;
    const win = windowMinutes(window);
    if (!win) continue;
    if (offset === 0) {
      if (parts.minutes < win.open) {
        return {
          ...base,
          opensAt: yerevanToUtcIso(parts.dateKey, win.open),
          reason: "OUTSIDE_HOURS",
        };
      }
      continue; // today's window already passed
    }
    return {
      ...base,
      opensAt: addDaysYerevan(parts.dateKey, offset, win.open),
      reason: "OUTSIDE_HOURS",
    };
  }
  return { ...base, reason: "NO_HOURS" };
}

/** Build a UTC ISO instant for a Yerevan wall-clock day+minute (UTC+4). */
function yerevanToUtcIso(dateKey: string, minutes: number): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const utcMinutes = minutes - 4 * 60; // Yerevan = UTC+4
  const dayOffset = Math.floor(utcMinutes / (24 * 60));
  const minuteOfDay = ((utcMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  return new Date(Date.UTC(y, m - 1, d + dayOffset, 0, minuteOfDay, 0, 0)).toISOString();
}

function addDaysYerevan(dateKey: string, days: number, minutes: number): string {
  const [y = 1970, m = 1, d = 1] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  return yerevanToUtcIso(key, minutes);
}

/** "HH:MM" label for a Yerevan opensAt ISO instant. */
export function formatYerevanTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Yerevan",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Validate a requested scheduled-for instant against the store's upcoming
 * opening hours. Returns the resolved slot or throws a structured error.
 */
export function resolveScheduledSlot(
  scheduledForIso: string,
  hours: StoreHoursMap,
  now: Date = new Date(),
): { ok: true; scheduledFor: Date } | { ok: false; reason: string } {
  const scheduled = new Date(scheduledForIso);
  if (Number.isNaN(scheduled.getTime())) return { ok: false, reason: "INVALID_SCHEDULE" };
  const leadMs = scheduled.getTime() - now.getTime();
  if (leadMs < 15 * 60 * 1000) return { ok: false, reason: "SCHEDULE_TOO_SOON" };
  if (leadMs > 7 * 24 * 60 * 60 * 1000) return { ok: false, reason: "SCHEDULE_TOO_FAR" };

  const parts = yerevanParts(scheduled);
  const window = hours[parts.dayKey];
  const win = window ? windowMinutes(window) : null;
  if (!win || !isWithinWindow(parts.minutes, win)) {
    return { ok: false, reason: "OUTSIDE_OPENING_HOURS" };
  }
  return { ok: true, scheduledFor: scheduled };
}
