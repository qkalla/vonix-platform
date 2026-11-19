import { redis } from "./redis.js";

type Milestone = "accepted" | "arrived" | "started" | "completed" | "cancelled";

const MILESTONES: Record<string, Milestone> = {
  ACCEPTED: "accepted",
  DRIVER_EN_ROUTE: "accepted",
  ARRIVED_AT_PICKUP: "arrived",
  READY_FOR_PICKUP: "arrived",
  IN_TRANSIT: "started",
  PICKED_UP: "started",
  COMPLETED: "completed",
  DELIVERED: "completed",
  CANCELLED: "cancelled",
};

type Vars = { vehicle: string; eta: string; fare: string };
type Localized = { title: string; body: (v: Vars) => string };

// Armenian translations reuse the app's own dictionary vocabulary
// (services/language.tsx hy section) so phrasing stays consistent.
const MESSAGES: Record<Milestone, Record<string, Localized>> = {
  accepted: {
    en: { title: "Vonix", body: (v) => `Driver is on the way · ${v.vehicle} arriving in ${v.eta} min` },
        hy: { title: "Vonix", body: (v) => `Վարորդը ճանապարհին է · {vehicle} · Կժամանի {eta}`.replace("{vehicle}", v.vehicle).replace("{eta}", v.eta) },
    ru: { title: "Vonix", body: (v) => `Водитель в пути · ${v.vehicle}, прибытие через ${v.eta} мин` },
    fr: { title: "Vonix", body: (v) => `Le chauffeur est en route · ${v.vehicle}, arrivée dans ${v.eta} min` },
  },
  arrived: {
    en: { title: "Vonix", body: () => "Your driver has arrived at the pickup point" },
        hy: { title: "Vonix", body: () => `Վարորդը ժամանել է · Կժամանի` },
    ru: { title: "Vonix", body: () => "Ваш водитель прибыл в точку подачи" },
    fr: { title: "Vonix", body: () => "Votre chauffeur est arrivé au point de prise en charge" },
  },
  started: {
    en: { title: "Vonix", body: () => "The driver has started your trip, please fasten your seatbelt" },
        hy: { title: "Vonix", body: () => `Ուղևորությունը սկսվել է · Փնտրում ենք ձեր ուղևորությունը...` },
    ru: { title: "Vonix", body: () => "Водитель начал поездку, пожалуйста, пристегните ремень безопасности" },
    fr: { title: "Vonix", body: () => "Le chauffeur a démarré votre course, veuillez attacher votre ceinture" },
  },
  completed: {
    en: { title: "Vonix", body: (v) => `Trip completed · Total: ${v.fare} AMD. Rate your driver` },
        hy: { title: "Vonix", body: (v) => `Ուղևորությունն ավարտված է · {fare} AMD · Վարկանիշ`.replace("{fare}", v.fare) },
    ru: { title: "Vonix", body: (v) => `Поездка завершена · Итого: ${v.fare} AMD. Оцените водителя` },
    fr: { title: "Vonix", body: (v) => `Course terminée · Total : ${v.fare} AMD. Notez votre chauffeur` },
  },
  cancelled: {
    en: { title: "Vonix", body: () => "Your ride has been cancelled" },
        hy: { title: "Vonix", body: () => `Հարցումը չեղարկվել է · Չեղարկել ուղևորությունը` },
    ru: { title: "Vonix", body: () => "Ваша поездка была отменена" },
    fr: { title: "Vonix", body: () => "Votre course a été annulée" },
  },
};

export async function maybeSendTripMilestonePush(input: {
  orderId: string;
  status: string;
  expoPushToken?: string | null;
  language?: string | null;
  vehicleLabel?: string | null;
  etaMinutes?: number | null;
  fareAmd?: number | null;
}): Promise<void> {
  const milestone = MILESTONES[input.status];
  if (!milestone || !input.expoPushToken) return;
  try {
    const dedupeKey = `tripPush:${input.orderId}:${milestone}`;
    const claimed = await redis.set(dedupeKey, "1", "EX", 60 * 60 * 24, "NX");
    if (!claimed) return;
    const lang = ["en", "hy", "ru", "fr"].includes(input.language ?? "")
      ? (input.language as string)
      : "en";
    const vars: Vars = {
      vehicle: input.vehicleLabel?.trim() || "Vehicle",
      eta: String(Math.max(1, input.etaMinutes ?? 5)),
      fare: input.fareAmd != null ? String(Math.round(input.fareAmd)) : "—",
    };
    const msg = (MESSAGES[milestone][lang] ?? MESSAGES[milestone].en)!;
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: input.expoPushToken,
        title: msg.title,
        body: msg.body(vars),
        sound: "default",
        priority: "high",
        interruptionLevel: "time-sensitive",
        data: { orderId: input.orderId, milestone },
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      console.warn("tripPush send failed", res.status, text.slice(0, 200));
    }
  } catch (error) {
    console.warn("tripPush error", error);
  }
}
