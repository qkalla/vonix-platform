import { prisma } from "./db.js";

export const PARTICLE_STYLES = [
  "snow",
  "petals",
  "sparkles",
  "confetti",
  "water",
] as const;
export type ParticleStyle = (typeof PARTICLE_STYLES)[number];

export const CELEBRATION_LOCALES = ["en", "hy", "ru", "fr"] as const;
export type CelebrationLocale = (typeof CELEBRATION_LOCALES)[number];

/** Armenia time (UTC+4) local midnight → UTC instant. */
function armeniaTime(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day) - 4 * 60 * 60 * 1000);
}

type SeedRow = {
  key: string;
  name: string;
  nameHy: string | null;
  nameRu: string | null;
  nameFr: string | null;
  greetingEn: string | null;
  greetingHy: string | null;
  greetingRu: string | null;
  greetingFr: string | null;
  startsAt: string;
  endsAt: string;
  recursAnnually: boolean;
  particleStyle: ParticleStyle;
  isActive: boolean;
  priority: number;
};

function seedRow(
  key: string,
  name: string,
  hy: string | null,
  ru: string | null,
  fr: string | null,
  sm: number, sd: number, em: number, ed: number,
  particleStyle: ParticleStyle,
  greetings: { en: string; hy: string | null; ru: string | null; fr: string | null },
  priority: number,
  yr: number,
): SeedRow {
  const start = armeniaTime(yr, sm, sd);
  // Cross-year windows (e.g. NEW_YEAR Dec 25 → Jan 7) roll the end into yr+1.
  const endYear = em < sm || (em === sm && ed < sd) ? yr + 1 : yr;
  const endExclusive = new Date(armeniaTime(endYear, em, ed).getTime() + 86_400_000);
  return {
    key: `${key}_${yr}`,
    name,
    nameHy: hy,
    nameRu: ru,
    nameFr: fr,
    greetingEn: greetings.en,
    greetingHy: greetings.hy,
    greetingRu: greetings.ru,
    greetingFr: greetings.fr,
    startsAt: start.toISOString(),
    endsAt: new Date(endExclusive.getTime() - 1).toISOString(),
    recursAnnually: true,
    particleStyle,
    isActive: true,
    priority,
  };
}

/**
 * Built-in celebration calendar (Armenia + global). `null` localized fields
 * intentionally fall back to English in the apps.
 */
export function seedCelebrationRows(now = new Date()): SeedRow[] {
  const y = now.getUTCFullYear();
  const rows: SeedRow[] = [];
  for (const yr of [y - 1, y, y + 1]) {
    rows.push(
      seedRow("NEW_YEAR", "New Year & Armenian Christmas", "Նորտարի", "Новый год и Армянское Рождество", "Nouvel An et Noël arménien",
        12, 25, 1, 7, "snow",
        { en: "Shnorhavor Amanor!", hy: "Շնորհավոր Նորտարի՜", ru: "С Новым годом!", fr: "Joyeuse Année !" }, 100, yr),
      seedRow("VALENTINES", "Valentine's Day", null, "День святого Валентина", "Saint-Valentin",
        2, 14, 2, 14, "petals",
        { en: "Happy Valentine's Day!", hy: null, ru: "С Днём святого Валентина!", fr: "Bonne Saint-Valentin !" }, 50, yr),
      seedRow("WOMENS_DAY", "International Women's Day", "Կանանց օր", "Международный женский день", "Journée internationale des femmes",
        3, 8, 3, 8, "confetti",
        { en: "Happy Women's Day!", hy: null, ru: "С Международным женским днём!", fr: "Joyeuse Journée des femmes !" }, 50, yr),
      seedRow("MOTHERHOOD_DAY", "Motherhood & Beauty Day", null, "День Матери и Красоты", "Fête des Mères et de la Beauté",
        4, 7, 4, 7, "petals",
        { en: "Happy Motherhood & Beauty Day!", hy: null, ru: "С Днём Матери и Красоты!", fr: "Bonne Fête des Mères !" }, 50, yr),
      seedRow("CHILDRENS_DAY", "Children's Day", null, "День защиты детей", "Journée des enfants",
        6, 1, 6, 1, "confetti",
        { en: "Happy Children's Day!", hy: null, ru: "С Днём защиты детей!", fr: "Journée des enfants !" }, 40, yr),
      seedRow("VARDAVAR", "Vardavar — Water Festival", "Վարդավառ", "Вардавар — праздник воды", "Vardavar — fête de l'eau",
        7, 5, 7, 5, "water",
        { en: "Happy Vardavar!", hy: "Շնորհավոր Վարդավառը", ru: "С праздником Вардавара!", fr: "Joyeux Vardavar !" }, 60, yr),
      seedRow("INDEPENDENCE_DAY", "Armenian Independence Day", null, "День независимости Армении", "Fête de l'indépendance arménienne",
        9, 21, 9, 21, "confetti",
        { en: "Happy Independence Day!", hy: null, ru: "С Днём независимости!", fr: "Fête de l'indépendance !" }, 80, yr),
      seedRow("BLACK_FRIDAY", "Black Friday", null, "Чёрная пятница", "Black Friday",
        11, 27, 11, 30, "sparkles",
        { en: "Black Friday deals are live!", hy: null, ru: "Чёрная пятница — скидки!", fr: "Black Friday : promotions !" }, 70, yr),
    );
  }
  return rows;
}

const SEED_HORIZON_MS = 400 * 24 * 60 * 60 * 1000;

/**
 * Ensures celebration rows exist and cover ~13 months ahead. Idempotent —
 * safe to call on every public config fetch.
 */
export async function ensureCelebrationSeeds(now = new Date()): Promise<void> {
  const horizon = new Date(now.getTime() + SEED_HORIZON_MS);
  const latest = await prisma.celebrationCampaign.aggregate({
    _max: { endsAt: true },
  });
  const covered = latest._max.endsAt && latest._max.endsAt >= horizon;
  if (covered) return;
  await prisma.celebrationCampaign.createMany({
    data: seedCelebrationRows(now).map((row) => ({
      ...row,
      startsAt: new Date(row.startsAt),
      endsAt: new Date(row.endsAt),
    })),
    skipDuplicates: true,
  });
}

export type ActiveCelebration = {
  key: string;
  baseKey: string;
  name: string;
  greeting: string | null;
  particleStyle: string | null;
  accentColor: string | null;
  endsAt: string;
};

/** Highest-priority currently-active celebration, localized. */
export async function resolveActiveCelebration(
  locale: CelebrationLocale,
  now = new Date(),
): Promise<ActiveCelebration | null> {
  await ensureCelebrationSeeds(now).catch(() => undefined);
  const rows = await prisma.celebrationCampaign.findMany({
    where: { isActive: true, startsAt: { lte: now }, endsAt: { gte: now } },
    orderBy: [{ priority: "desc" }, { startsAt: "desc" }],
    take: 8,
  });
  const row = rows[0];
  if (!row) return null;
  const localized = (
    en: string | null,
    hy: string | null,
    ru: string | null,
    fr: string | null,
  ): string | null => {
    const pick = locale === "hy" ? hy : locale === "ru" ? ru : locale === "fr" ? fr : en;
    return pick ?? en;
  };
  return {
    key: row.key,
    baseKey: row.key.replace(/_\d{4}$/, ""),
    name: localized(row.name, row.nameHy, row.nameRu, row.nameFr) ?? row.name,
    greeting: localized(row.greetingEn, row.greetingHy, row.greetingRu, row.greetingFr),
    particleStyle: row.particleStyle,
    accentColor: row.accentColor,
    endsAt: row.endsAt.toISOString(),
  };
}
