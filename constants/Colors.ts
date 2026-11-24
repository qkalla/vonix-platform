import { DarkPalette, LightPalette } from "@/constants/tokens";

export const Colors = {
  light: {
    text: LightPalette.text,
    background: LightPalette.background,
    surface: LightPalette.surface,
    tint: LightPalette.primary,
    accent: LightPalette.primaryLight,
    border: LightPalette.border,
    icon: LightPalette.textMuted,
    tabIconDefault: LightPalette.textMuted,
    tabIconSelected: LightPalette.primary,
  },
  dark: {
    text: DarkPalette.text,
    background: DarkPalette.background,
    surface: DarkPalette.surface,
    tint: DarkPalette.primary,
    accent: DarkPalette.primaryLight,
    border: DarkPalette.border,
    icon: DarkPalette.textMuted,
    tabIconDefault: DarkPalette.textMuted,
    tabIconSelected: DarkPalette.primary,
  },
};
