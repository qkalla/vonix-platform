import type { TripHistoryItem, VonixPlace } from "@/type";
import type { RecentPlace } from "./recentPlaces";
import type { SavedPlace } from "./savedPlaces";

export type PredictiveServiceId = "ride" | "express" | "meals" | "markets" | "freight";

export type PredictivePick =
  | {
      kind: "place";
      id: string;
      title: string;
      subtitle: string;
      icon: "location" | "home" | "briefcase" | "time";
      place: VonixPlace;
    }
  | {
      kind: "service";
      id: string;
      title: string;
      subtitle: string;
      icon: "car" | "fast-food" | "basket" | "bicycle" | "cube";
      service: PredictiveServiceId;
    };

type YererevanClock = { hour: number; minute: number; weekday: number; isWeekend: boolean };

function yerevanClock(now: Date): YererevanClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || undefined,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdayMap[get("weekday")] ?? now.getDay();
  return {
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    weekday,
    isWeekend: weekday === 0 || weekday === 6,
  };
}

function isWorkLike(label: string): boolean {
  return /(work|office|job|հettle)/i.test(label);
}

function isHomeLike(label: string): boolean {
  return /(home|house| abode|տուն|դոմ)/i.test(label);
}

type DestStat = {
  key: string;
  place: VonixPlace;
  label: string;
  count: number;
  avgHour: number;
};

function destinationStats(trips: TripHistoryItem[], recents: RecentPlace[]): DestStat[] {
  const map = new Map<string, DestStat & { hourSum: number }>();
  for (const trip of trips) {
    const p = trip.destination?.location;
    if (!p || typeof p.lat !== "number" || typeof p.lng !== "number") continue;
    const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    const label = trip.destination.description.split(" · ")[0] ?? "Frequent spot";
    const existing = map.get(key);
    const hour = Number.isFinite(Date.parse(trip.completedAt))
      ? new Date(trip.completedAt).getHours()
      : 12;
    if (existing) {
      existing.count += 1;
      existing.hourSum += hour;
    } else {
      map.set(key, {
        key,
        place: trip.destination,
        label,
        count: 1,
        hourSum: hour,
        avgHour: hour,
      });
    }
  }
  for (const r of recents) {
    const p = r.place?.location;
    if (!p || typeof p.lat !== "number" || typeof p.lng !== "number") continue;
    const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
    if (!map.has(key)) {
      map.set(key, { key, place: r.place, label: r.label, count: 0, hourSum: 12 * 60, avgHour: 12 });
    }
  }
  return [...map.values()]
    .map((d) => ({ ...d, avgHour: d.count > 0 ? d.hourSum / d.count : 12 }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function placePick(stat: DestStat): PredictivePick {
  const usual =
    stat.count > 0
      ? `Frequent · usually ~${String(Math.round(stat.avgHour)).padStart(2, "0")}:00`
      : "Recent destination";
  return {
    kind: "place",
    id: stat.key,
    title: stat.label,
    subtitle: usual,
    icon: stat.count > 1 ? "time" : "location",
    place: stat.place,
  };
}

function servicePick(
  id: string,
  service: PredictiveServiceId,
  title: string,
  subtitle: string,
  icon: "car" | "fast-food" | "basket" | "bicycle" | "cube",
): PredictivePick {
  return { kind: "service", id, title, subtitle, icon, service };
}

/**
 * Time & behavior-aware predictive picks for the home screen.
 * Uses the device's local time zone plus the user's own trip/recent history.
 */
export function buildPredictivePicks(input: {
  now?: Date;
  recentPlaces: RecentPlace[];
  savedPlaces: SavedPlace[];
  tripHistory: TripHistoryItem[];
}): PredictivePick[] {
  const clock = yerevanClock(input.now ?? new Date());
  const t = clock.hour + clock.minute / 60;
  const stats = destinationStats(input.tripHistory, input.recentPlaces);
  const top = stats[0];
  const workSaved = input.savedPlaces.find((s) => isWorkLike(s.label));
  const homeSaved = input.savedPlaces.find((s) => isHomeLike(s.label));
  const homeStat =
    homeSaved ??
    stats.find((s) => /(home|տուն|դոմ)/i.test(s.label)) ??
    null;

  const picks: PredictivePick[] = [];
  const push = (p: PredictivePick | null | undefined) => {
    if (p && picks.length < 5 && !picks.some((x) => x.id === p.id)) picks.push(p);
  };

  const isMorningCommute = !clock.isWeekend && t >= 7.5 && t < 10.5;
  const isLunch = t >= 12 && t < 15;
  const isDinner = t >= 18.5 && t < 22.5;
  const isNight = t >= 22.5 || t < 7.5;

  if (isMorningCommute) {
    push(
      workSaved
        ? {
            kind: "place",
            id: `saved-${workSaved.id}`,
            title: workSaved.label,
            subtitle: "Morning commute",
            icon: "briefcase",
            place: workSaved.place,
          }
        : null,
    );
    if (top) push(placePick(top));
    push(servicePick("svc-ride-am", "ride", "Ride to work", "Live fare & ETA", "car"));
  } else if (isLunch || isDinner) {
    const meal = isLunch ? "Lunch" : "Dinner";
    push(servicePick("svc-meals", "meals", `${meal} nearby`, "Restaurants & cafes", "fast-food"));
    push(servicePick("svc-markets-l", "markets", "Markets & pharmacy", "Groceries & essentials", "basket"));
    if (top) push(placePick(top));
  } else if (isNight || clock.isWeekend) {
    if (homeStat) {
      push({
        kind: "place",
        id: `home-${"key" in homeStat ? homeStat.key : homeStat.label}`,
        title: homeSaved?.label ?? homeStat.label,
        subtitle: "Getting home",
        icon: "home",
        place: homeSaved?.place ?? homeStat.place,
      });
    }
    push(servicePick("svc-express-n", "express", "Express delivery", "Send anything, fast", "bicycle"));
    if (top && top !== homeStat) push(placePick(top));
  } else {
    // Daytime default — behavior-led mix.
    if (top) push(placePick(top));
    push(servicePick("svc-ride-d", "ride", "Ride now", "On-demand cars", "car"));
    push(servicePick("svc-meals-d", "meals", "Order food", "Hot meals delivered", "fast-food"));
    push(servicePick("svc-freight-d", "freight", "Cargo", "Move anything big", "cube"));
  }

  // Always guarantee at least one useful card for brand-new users.
  if (picks.length === 0) {
    push(servicePick("svc-ride-new", "ride", "Ride", "Book a car in seconds", "car"));
    push(servicePick("svc-meals-new", "meals", "Meals", "Food delivery", "fast-food"));
    push(servicePick("svc-markets-new", "markets", "Markets", "Groceries & essentials", "basket"));
  }
  return picks.slice(0, 5);
}
