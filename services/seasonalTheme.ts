import { API_BASE_URL } from "@/config";

/**
 * OTA seasonal theme + ambient effect. Backed by `GET /v1/app/theme`, a single
 * indexed read of the global remote-config row. Fails silently to `NONE` on any
 * error, timeout, or missing API so overlays simply never render when off.
 *
 * The server already collapses the effect to `NONE` when the theme is off
 * (DEFAULT/CLASSIC or outside its window), so changing `ambientEffect` to
 * `NONE` in VONIX OPS stops snow/petals/etc. on the next poll — no app update.
 */
export type SeasonalThemeId = "NONE" | "NEW_YEAR" | "HOLIDAY" | "SUMMER";

/** Ambient particle effect pushed OTA. `NONE` renders no overlay at all. */
export type AmbientEffect =
  | "NONE"
  | "SNOW"
  | "PETALS"
  | "CONFETTI"
  | "STARS"
  | "WATER_SPARKLE";

export type SeasonalTheme = {
  theme: SeasonalThemeId;
  startsAt: string | null;
  endsAt: string | null;
  ambientEffect: AmbientEffect;
  accentColor: string | null;
  badgeColor: string | null;
  assets: Record<string, unknown> | null;
};

const NONE: SeasonalTheme = {
  theme: "NONE",
  startsAt: null,
  endsAt: null,
  ambientEffect: "NONE",
  accentColor: null,
  badgeColor: null,
  assets: null,
};
const THEME_IDS: SeasonalThemeId[] = ["NONE", "NEW_YEAR", "HOLIDAY", "SUMMER"];
const AMBIENT_EFFECTS: AmbientEffect[] = [
  "NONE",
  "SNOW",
  "PETALS",
  "CONFETTI",
  "STARS",
  "WATER_SPARKLE",
];

let cached: SeasonalTheme | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 30 * 1000;
const FETCH_TIMEOUT_MS = 4_000;

function normalizeTheme(value: unknown): SeasonalThemeId {
  return typeof value === "string" && (THEME_IDS as string[]).includes(value)
    ? (value as SeasonalThemeId)
    : "NONE";
}

function normalizeAmbient(value: unknown): AmbientEffect {
  return typeof value === "string" && (AMBIENT_EFFECTS as string[]).includes(value)
    ? (value as AmbientEffect)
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
 * Fetch the active seasonal theme + ambient effect. Returns `NONE` (never throws)
 * so a caller can `const { ambientEffect } = await fetchSeasonalTheme()` and
 * render nothing when off. Poll on focus to apply OPS pushes live.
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
      ambientEffect: normalizeAmbient(body.ambientEffect),
      accentColor: typeof body.accentColor === "string" ? body.accentColor : null,
      badgeColor: typeof body.badgeColor === "string" ? body.badgeColor : null,
      assets:
        body.assets && typeof body.assets === "object" && !Array.isArray(body.assets)
          ? (body.assets as Record<string, unknown>)
          : null,
    };
    cached = theme;
    cachedAt = now;
    const active = isActive(theme, now);
    // When the theme window is closed the server already sends NONE, but guard
    // here too so a stale cached payload can never keep an overlay alive.
    return active ? theme : { ...theme, ambientEffect: "NONE" };
  } catch {
    return NONE;
  } finally {
    clearTimeout(timer);
  }
}

/** True when the ambient effect should draw falling particles. */
export function ambientEffectActive(effect: AmbientEffect): boolean {
  return effect !== "NONE";
}

/** True when the theme should draw falling snow (winter themes). */
export function themeShowsSnow(theme: SeasonalThemeId): boolean {
  return theme === "NEW_YEAR" || theme === "HOLIDAY";
}
