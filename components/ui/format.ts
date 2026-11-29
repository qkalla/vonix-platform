/**
 * Consistent UI formatting helpers for AMD currency, counts, and distances.
 * Always use tabular-nums on numeric displays.
 */

export function formatCurrencyAMD(amount: number | null | undefined): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    return "0 ֏";
  }
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/gu, " ");
  return rounded < 0 ? `-${absFormatted} ֏` : `${absFormatted} ֏`;
}

export function formatCountLabel(
  count: number,
  singular: string,
  plural: string,
): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return `${safe} ${safe === 1 ? singular : plural}`;
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) {
    return "—";
  }
  const rounded = Math.max(1, Math.round(minutes));
  return `${rounded} min`;
}
