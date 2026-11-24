import {
  BrandTokens,
  DarkPalette,
  LightPalette,
  RadiiTokens,
  SpacingTokens,
  TypographyTokens,
} from "@/constants/tokens";

export const Spacing = SpacingTokens;

export const Radii = RadiiTokens;

export const Type = {
  caption: TypographyTokens.captionSmall,
  bodySm: TypographyTokens.bodyCompact,
  body: TypographyTokens.body,
  bodyStrong: TypographyTokens.cardTitleCompact,
  subheading: TypographyTokens.cardTitle,
  heading: TypographyTokens.sectionTitle,
  display: TypographyTokens.screenTitle,
} as const;

export const Surfaces = {
  canvas: LightPalette.background,
  card: LightPalette.surfaceMuted,
  elevated: LightPalette.surface,
  darkCanvas: DarkPalette.background,
  darkCard: DarkPalette.surface,
} as const;

export const ElectricBlue = BrandTokens.blue;
