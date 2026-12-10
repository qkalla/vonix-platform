import { API_BASE_URL } from "@/config";

/**
 * OTA seasonal theme. Backed by `GET /v1/app/theme`, a single indexed read of
 * the global remote-config row. Fails silently to `NONE` on any error, timeout,
 * or missing API so the home overlay simply never renders when a theme is off.
 */
export type SeasonalThemeId = "NONE" | "NEW_YEAR" | "HOLIDAY" | "SUMMER";

export type SeasonalTheme = {
  theme: SeasonalThemeId;
  startsAt: string | null;
  endsAt: string | null;
};

const NONE: SeasonalTheme = { theme: "NONE", startsAt: null, endsAt: null };
const THEME_IDS: SeasonalThemeId[] = ["NONE", "NEW_YEAR", "HOLIDAY", "SUMMER"];

let cached: SeasonalTheme | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4_000;

function normalizeTheme(value: unknown): SeasonalThemeId {
  return typeof value === "string" && (THEME_IDS as string[]).includes(value)
    ? (value as SeasonalThemeId)
    : "NONE";
}

function isActive(theme: SeasonalTheme, now = Date.now()): boolean {
  if (theme.theme === "NONE") return false;
  if (theme.startsAt) {
    const start = Date.parse(theme.startsAt);
    if (Number.isFinite(start) && start > now) return false;
  }
  if (theme.endsAt) {
    const end = Date.parse(theme.endsAt);
    if (Number.isFinite(end) && end < now) return false;
  }
  return true;
}

/**
 * Fetch the active seasonal theme. Returns `NONE` (never throws) so a caller can
 * `const { theme } = await fetchSeasonalTheme()` and render nothing when off.
 */
export async function fetchSeasonalTheme(options?: {
  force?: boolean;
}): Promise<SeasonalTheme> {
  const now = Date.now();
  if (!options?.force && cached && now - cachedAt < CACHE_TTL_MS) {
    return isActive(cached, now) ? cached : NONE;
  }
  const base = API_BASE_URL.trim().replace(/\/+$/, "");
  if (!base) return NONE;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${base}/v1/app/theme`, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    if (!response.ok) return NONE;
    const body = (await response.json()) as Record<string, unknown>;
    const theme: SeasonalTheme = {
      theme: normalizeTheme(body.theme),
      startsAt: typeof body.startsAt === "string" ? body.startsAt : null,
      endsAt: typeof body.endsAt === "string" ? body.endsAt : null,
    };
    cached = theme;
    cachedAt = now;
    return isActive(theme, now) ? theme : NONE;
  } catch {
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}

/** True when the theme should draw falling snow (winter themes). */
export function themeShowsSnow(theme: SeasonalThemeId): boolean {
  return theme === "NEW_YEAR" || theme === "HOLIDAY";
}
