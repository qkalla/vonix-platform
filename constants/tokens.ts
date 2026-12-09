import { Platform, type TextStyle, type ViewStyle } from "react-native";

const BRAND_BLUE = "#0066FF";
const BRAND_BLUE_LIGHT = "#4C91FF";
const BRAND_BLUE_PRESSED = "#0052CC";
const PURE_WHITE = "#FFFFFF";
const DARK_CANVAS = "#0A0D12";
const LIGHT_INK = "#0F172A";

export const LightPalette = {
  background: "#F6F7F9",
  surface: PURE_WHITE,
  surfaceMuted: "#F6F7F9",
  white: PURE_WHITE,
  soft: "#F3F6FA",
  text: LIGHT_INK,
  textMuted: "#4E5D73",
  textSubtle: "#59687D",
  muted: "#4E5D73",
  subtle: "#59687D",
  border: "#E5E9F0",
  divider: "#E5E9F0",
  primary: BRAND_BLUE,
  primaryLight: BRAND_BLUE_LIGHT,
  primaryPressed: BRAND_BLUE_PRESSED,
  primarySoft: "#EEF3FF",
  onPrimary: PURE_WHITE,
  onPrimaryMuted: "rgba(255,255,255,0.86)",
  blue: BRAND_BLUE,
  blueLight: BRAND_BLUE_LIGHT,
  bluePressed: BRAND_BLUE_PRESSED,
  blueSoft: "#EEF3FF",
  blueTint: "#EEF3FF",
  royal: "#2563EB",
  burgundy: "#8E2638",
  mapPickup: BRAND_BLUE,
  mapDestination: "#D34252",
  success: "#15803D",
  successSoft: "#ECFDF3",
  warning: "#B45309",
  warningSoft: "#FFFBEB",
  danger: "#B91C1C",
  dangerSurface: "#C81E1E",
  dangerSoft: "#FEF2F2",
  onDanger: PURE_WHITE,
  disabled: "#E2E8F0",
  disabledText: "#64748B",
  ink: LIGHT_INK,
  scrim: "rgba(0,0,0,0.4)",
  overlay: "rgba(0,0,0,0.4)",
  shadow: "#0F172A",
  transparent: "transparent",
} as const;

export const DarkPalette = {
  background: DARK_CANVAS,
  surface: "#121722",
  surfaceMuted: "#171C27",
  white: "#121722",
  soft: "#171C27",
  text: "#F5F7FA",
  textMuted: "#A5B0C0",
  textSubtle: "#8E99AA",
  muted: "#A5B0C0",
  subtle: "#8E99AA",
  border: "#1F2633",
  divider: "#1F2633",
  primary: BRAND_BLUE,
  primaryLight: "#4C91FF",
  primaryPressed: BRAND_BLUE_PRESSED,
  primarySoft: "rgba(0,102,255,0.16)",
  onPrimary: PURE_WHITE,
  onPrimaryMuted: "rgba(255,255,255,0.86)",
  blue: BRAND_BLUE,
  royal: "#2563EB",
  blueLight: "#4C91FF",
  bluePressed: BRAND_BLUE_PRESSED,
  blueSoft: "rgba(0,102,255,0.16)",
  blueTint: "rgba(0,102,255,0.16)",
  burgundy: "#C35B6C",
  mapPickup: BRAND_BLUE,
  mapDestination: "#D34252",
  success: "#4ADE80",
  successSoft: "#132E22",
  warning: "#FBBF24",
  warningSoft: "#332612",
  danger: "#F87171",
  dangerSurface: "#DC2626",
  dangerSoft: "#361D23",
  onDanger: PURE_WHITE,
  disabled: "#2B3140",
  disabledText: "#8E99AA",
  ink: "#F5F7FA",
  scrim: "rgba(0,0,0,0.4)",
  overlay: "rgba(0,0,0,0.4)",
  shadow: "#000000",
  transparent: "transparent",
} as const;

export type ColorTokens = {
  readonly [Key in keyof typeof LightPalette]: string;
};

export const MapPalette = {
  light: {
    land: "#F7F9F6",
    road: "#FFFFFF",
    roadOutline: "#AEBAC7",
    text: "#1B2735",
    mutedText: "#516174",
    park: "#C9E6C6",
    landuse: "#E1E9DE",
    building: "#CCD7E3",
    buildingOutline: "#A7B5C4",
    water: "#9DCEE5",
    waterway: "#79B9D2",
    motorway: "#D6932F",
    primaryRoad: "#E8C278",
    secondaryRoad: "#D6DEE8",
    localRoad: "#FFFFFF",
    healthPoi: "#C9363E",
    transitPoi: "#0066FF",
    poiStroke: "#FFFFFF",
  },
  dark: {
    land: "#101914",
    road: "#26342C",
    roadOutline: "#48594D",
    text: "#E7EFEA",
    mutedText: "#B0BDB4",
    park: "#1B3927",
    landuse: "#1A271E",
    building: "#26352C",
    buildingOutline: "#3A4B40",
    water: "#153143",
    waterway: "#21485A",
    motorway: "#D5A354",
    primaryRoad: "#776548",
    secondaryRoad: "#37463C",
    localRoad: "#26342C",
    healthPoi: "#F87171",
    transitPoi: "#4C91FF",
    poiStroke: "#121820",
  },
} as const;

export const FontFamilies = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semibold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
} as const;

export const TypographyTokens = {
  screenTitle: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  sectionTitle: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.2,
  },
  cardTitle: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: 0,
  },
  cardTitleCompact: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0,
  },
  body: {
    fontFamily: FontFamilies.regular,
    fontWeight: "400",
    fontSize: 16,
    lineHeight: 23,
    letterSpacing: 0,
  },
  bodyCompact: {
    fontFamily: FontFamilies.regular,
    fontWeight: "400",
    fontSize: 15,
    lineHeight: 21,
    letterSpacing: 0,
  },
  label: {
    fontFamily: FontFamilies.medium,
    fontWeight: "500",
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0,
  },
  caption: {
    fontFamily: FontFamilies.regular,
    fontWeight: "400",
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  captionSmall: {
    fontFamily: FontFamilies.medium,
    fontWeight: "500",
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0,
  },
} satisfies Record<string, TextStyle>;

export const TabularTextStyle: TextStyle = {
  fontVariant: ["tabular-nums"],
};

export const SpacingTokens = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  screen: 20,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

export const RadiiTokens = {
  small: 8,
  button: 14,
  search: 14,
  input: 14,
  photo: 12,
  inner: 14,
  card: 16,
  dialog: 20,
  sheet: 20,
  pill: 9999,
} as const;

export const SizeTokens = {
  touchTarget: 44,
  smallButtonHeight: 44,
  buttonHeight: 54,
  inputHeight: 50,
  searchHeight: 52,
  listRowHeight: 56,
  bottomNavHeight: 64,
  topBarHeight: 56,
} as const;

export function createFloatingShadow(shadowColor: string): ViewStyle {
  return {
    shadowColor,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: Platform.OS === "ios" ? 0.06 : 0.04,
    shadowRadius: 12,
    elevation: 4,
  };
}

export const BrandTokens = {
  blue: BRAND_BLUE,
  blueLight: BRAND_BLUE_LIGHT,
  bluePressed: BRAND_BLUE_PRESSED,
  white: PURE_WHITE,
  ink: LIGHT_INK,
  darkCanvas: DARK_CANVAS,
} as const;

/** Tactile press animation config — shared scale + spring for every pressable
 * surface across the app (cards, buttons, chips, category tiles). */
export const PressTokens = {
  scale: 0.95,
  duration: 120,
  spring: { damping: 18, stiffness: 240, mass: 0.9 },
} as const;

/** Refined "cadre" borders — crisp, high-contrast borders that frame cards and
 * surfaces without looking like heavy boxes. Used for layered 3D-styled cards. */
export const CadreTokens = {
  width: 1,
  widthPressed: 2,
  colorLight: "rgba(0, 0, 0, 0.08)",
  colorDark: "rgba(255, 255, 255, 0.10)",
  radiusCard: RadiiTokens.card,
  radiusSheet: RadiiTokens.sheet,
  radiusPill: RadiiTokens.pill,
} as const;

/** Depth shadow factories for layered 3D-styled cards. */
export function createElevatedShadow(shadowColor: string): ViewStyle {
  return {
    shadowColor,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: Platform.OS === "ios" ? 0.14 : 0.10,
    shadowRadius: 16,
    elevation: 8,
  };
}

export function createRaisableShadow(shadowColor: string): ViewStyle {
  return {
    shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: Platform.OS === "ios" ? 0.10 : 0.08,
    shadowRadius: 10,
    elevation: 4,
  };
}

export function createOverlayShadow(shadowColor: string): ViewStyle {
  return {
    shadowColor,
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: Platform.OS === "ios" ? 0.22 : 0.18,
    shadowRadius: 28,
    elevation: 16,
  };
}

/** Specular cadre for 3D-look layered cards: a thin light rim plus a softly
 * elevated shadow that makes the card read as a physical tile. */
export function specularCadre(darkMode: boolean): ViewStyle {
  return {
    borderWidth: CadreTokens.width,
    borderColor: darkMode ? CadreTokens.colorDark : CadreTokens.colorLight,
  };
}

export type DesignTokens = {
  colors: ColorTokens;
  darkMode: boolean;
  typography: typeof TypographyTokens;
  fonts: typeof FontFamilies;
  spacing: typeof SpacingTokens;
  radii: typeof RadiiTokens;
  sizes: typeof SizeTokens;
  tabular: TextStyle;
  shadows: {
    none: ViewStyle;
    floating: ViewStyle;
  };
};

export function getTokens(darkMode: boolean): DesignTokens {
  const colors = darkMode ? DarkPalette : LightPalette;
  return {
    colors,
    darkMode,
    typography: TypographyTokens,
    fonts: FontFamilies,
    spacing: SpacingTokens,
    radii: RadiiTokens,
    sizes: SizeTokens,
    tabular: TabularTextStyle,
    shadows: {
      none: {},
      floating: createFloatingShadow(colors.shadow),
    },
  };
}
