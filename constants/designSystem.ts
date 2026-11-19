/**
 * Vonix design system — OLED Obsidian edition.
 *
 * Spacing rhythm: 4px base unit (4, 8, 12, 16, 20, 24, 32).
 * Type scale: 12 caption / 14 body-sm / 16 body / 18 subheading / 24-36 headings.
 * Radii: 8-12 for cards, inputs, and primary actions; 9999 exclusively for
 * pills, toggles, and status badges.
 */

export const Spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const Radii = {
  /** Cards, sheets, inputs, primary buttons: 8-12px band. */
  card: 12,
  input: 12,
  button: 12,
  /** Small inner elements (chips, thumbnails). */
  inner: 8,
  /** Mode toggles, search pills, status badges — full pill only. */
  pill: 9999,
} as const;

export const Type = {
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "400" as const },
  bodySm: { fontSize: 14, lineHeight: 20, fontWeight: "400" as const },
  body: { fontSize: 16, lineHeight: 22, fontWeight: "400" as const },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: "500" as const },
  subheading: { fontSize: 18, lineHeight: 24, fontWeight: "500" as const },
  heading: { fontSize: 24, lineHeight: 30, fontWeight: "700" as const },
  display: { fontSize: 36, lineHeight: 42, fontWeight: "700" as const },
} as const;

/** OLED surface ladder: canvas → elevated card → highest emphasis. */
export const Surfaces = {
  canvas: "#0A0A0A",
  card: "#141414",
  elevated: "#1C1C1E",
} as const;

export const ElectricBlue = "#0066FF";
