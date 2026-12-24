import { Platform, type TextStyle, type ViewStyle } from "react-native";

const BRAND_LOGO_BLUE = "#0066FF";
const BRAND_BLUE = "#111827";
const BRAND_BLUE_LIGHT = "#1F2937";
const BRAND_BLUE_PRESSED = "#1F2937";
const PURE_WHITE = "#FFFFFF";
const DARK_CANVAS = "#0F1012";
const LIGHT_INK = "#111827";

export const LightPalette = {
  background: PURE_WHITE,
  surface: PURE_WHITE,
  surfaceMuted: "#F3F4F6",
  white: PURE_WHITE,
  soft: "#F3F4F6",
  text: LIGHT_INK,
    textMuted: "#6B7280",
    textSubtle: "#6B7280",
    muted: "#6B7280",
    subtle: "#6B7280",
    border: "#E5E7EB",
    divider: "#E5E7EB",
  // Spec secondary fill (#F4F5F6) — search pills, input fills, light buttons, icon circles
  surfaceFill: "#F4F5F6",
  // Spec hairline divider (#E6E8EA)
  hairline: "#E6E8EA",
  // Monochrome primary ladder (Uber-grade): high-contrast solid text-colored
  // fill for primary actions with inverted background-colored label. Kept
  // alongside `primary`/`blue` for backward compatibility — semantic actions
  // (online/live/success green, destructive/error red, warning/paused amber)
  // remain restrained.
  monochrome: LIGHT_INK,
  monochromeSoft: "#F3F4F6",
  monochromePressed: "#1F2937",
  onMonochrome: PURE_WHITE,
  onMonochromeMuted: "rgba(17,24,39,0.6)",
  primary: BRAND_BLUE,
  primaryLight: BRAND_BLUE_LIGHT,
  primaryPressed: BRAND_BLUE_PRESSED,
  primarySoft: "#F4F5F6",
  onPrimary: PURE_WHITE,
  onPrimaryMuted: "rgba(255,255,255,0.86)",
  accent: "#32BB78",
  blue: BRAND_BLUE,
  blueLight: BRAND_BLUE_LIGHT,
  bluePressed: BRAND_BLUE_PRESSED,
  blueSoft: "#F4F5F6",
  blueTint: "#F0F2F5",
  royal: "#2563EB",
  burgundy: "#8E2638",
  mapPickup: "#32BB78",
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
  // Spec brand colors
  // Brand Green (#32BB78) — CTAs, active borders, active radio rings, basket pill, Vonix+ accents
  brandGreen: "#32BB78",
  brandGreenPressed: "#249B61",
  brandGreenTint: "#EAF8F0",
  // Route Polyline (#4B5EFF) — indigo-blue route path/polyline, destination ETA pin
  routeIndigo: "#4B5EFF",
  // Discount Badge (#E53935) — bold red pill w/ white text, red discounted prices
  discountRed: "#E53935",
  // Popular Badge (#FFC83D) — warm amber-yellow w/ dark #111827 text
  popularAmber: "#FFC83D",
  // Vonix+ Dark Screen Background (#0B2E22) — deep dark emerald
  vonixPlusDark: "#0B2E22",
  // Dark Tooltip / Toast Surface (#22252A) — white text
  darkTooltip: "#22252A",
} as const;

export const DarkPalette = {
  background: "#111113",
  surface: "#1C1C1E",
  surfaceMuted: "#1C1C1E",
  white: "#1C1C1E",
  soft: "#28282B",
  text: "#FFFFFF",
  textMuted: "#9CA3AF",
  textSubtle: "#9CA3AF",
  muted: "#9CA3AF",
  subtle: "#9CA3AF",
  border: "rgba(255,255,255,0.08)",
  divider: "rgba(255,255,255,0.08)",
  surfaceFill: "#28282B",
  hairline: "rgba(255,255,255,0.08)",
  monochrome: "#FFFFFF",
  monochromeSoft: "#28282B",
  monochromePressed: "#3A3A3C",
  onMonochrome: "#111113",
  onMonochromeMuted: "rgba(255,255,255,0.6)",
  primary: "#FFFFFF",
  primaryLight: "#E5E7EB",
  primaryPressed: "#E5E7EB",
  primarySoft: "#27272A",
  onPrimary: "#111827",
  onPrimaryMuted: "rgba(255,255,255,0.86)",
  accent: "#32BB78",
  blue: "#FFFFFF",
  royal: "#E5E7EB",
  blueLight: "#E5E7EB",
  bluePressed: "#E5E7EB",
  blueSoft: "#27272A",
  blueTint: "#27272A",
  burgundy: "#C35B6C",
  mapPickup: "#32BB78",
  mapDestination: "#D34252",
  success: "#4ADE80",
  successSoft: "#1C2B22",
  warning: "#FBBF24",
  warningSoft: "#332612",
  danger: "#F87171",
  dangerSurface: "#DC2626",
  dangerSoft: "#361D23",
  onDanger: PURE_WHITE,
  disabled: "#28282B",
  disabledText: "#9CA3AF",
  ink: "#FFFFFF",
  scrim: "rgba(0,0,0,0.4)",
  overlay: "rgba(0,0,0,0.4)",
  shadow: "#000000",
  transparent: "transparent",
  brandGreen: "#32BB78",
  brandGreenPressed: "#249B61",
  brandGreenTint: "#1C2B22",
  routeIndigo: "#4B5EFF",
  discountRed: "#E53935",
  popularAmber: "#FFC83D",
  vonixPlusDark: "#0B2E22",
  darkTooltip: "#22252A",
} as const;

export type ColorTokens = {
  readonly [Key in keyof typeof LightPalette]: string;
};

export const MapPalette = {
  light: {
    land: "#F5F6F8",
    road: "#FFFFFF",
    roadOutline: "#E5E7EB",
    text: "#1B2735",
    mutedText: "#6B7280",
    park: "#E3F1E5",
    landuse: "#EEF2F6",
    building: "#E5E7EB",
    buildingOutline: "#D1D5DB",
    water: "#9DCEE5",
    waterway: "#79B9D2",
    motorway: "#D6932F",
    primaryRoad: "#E8C278",
    secondaryRoad: "#D6DEE8",
    localRoad: "#FFFFFF",
    healthPoi: "#C9363E",
    transitPoi: "#111827",
    poiStroke: "#FFFFFF",
  },
  dark: {
    land: "#18191C",
    road: "#33343A",
    roadOutline: "#44454C",
    text: "#E5E7EB",
    mutedText: "#8E929B",
    park: "#1F2421",
    landuse: "#1B1C1F",
    building: "#242528",
    buildingOutline: "#2E3035",
    water: "#20262B",
    waterway: "#262D33",
    motorway: "#8A7A5C",
    primaryRoad: "#6E6A5E",
    secondaryRoad: "#55575E",
    localRoad: "#33343A",
    healthPoi: "#C9C9CC",
    transitPoi: "#E5E7EB",
    poiStroke: "#18191C",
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
    fontFamily: FontFamilies.bold,
    fontWeight: "700",
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.4,
  },
  storeName: {
    fontFamily: FontFamilies.bold,
    fontWeight: "700",
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  sectionTitle: {
    fontFamily: FontFamilies.bold,
    fontWeight: "700",
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  cardTitle: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  cardTitleCompact: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.1,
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
  vehicleName: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0,
  },
  vehicleSubtitle: {
    fontFamily: FontFamilies.medium,
    fontWeight: "500",
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  vehiclePrice: {
    fontFamily: FontFamilies.bold,
    fontWeight: "700",
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: 0,
    fontVariant: ["tabular-nums"],
  },
  vehicleNameCompact: {
    fontFamily: FontFamilies.semibold,
    fontWeight: "600",
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
  },
  vehiclePriceCompact: {
    fontFamily: FontFamilies.bold,
    fontWeight: "700",
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: 0,
    fontVariant: ["tabular-nums"],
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
  search: 12,
  input: 12,
  photo: 12,
  inner: 12,
  card: 16,
  dialog: 16,
  sheet: 24,
  pill: 9999,
  vehicleRow: 12,
  cta: 14,
} as const;

export const SizeTokens = {
  touchTarget: 44,
  smallButtonHeight: 44,
  buttonHeight: 52,
  inputHeight: 50,
  searchHeight: 52,
  listRowHeight: 56,
  bottomNavHeight: 64,
  topBarHeight: 56,
  vehicleRowHeight: 72,
  vehicleArtWidth: 84,
  vehicleArtHeight: 52,
  ctaHeight: 50,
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
  logoBlue: BRAND_LOGO_BLUE,
  white: PURE_WHITE,
  ink: LIGHT_INK,
  darkCanvas: DARK_CANVAS,
} as const;

/** Tactile press animation config — shared scale + spring for every pressable
 * surface across the app (cards, buttons, chips, category tiles). */
export const PressTokens = {
  scale: 0.97,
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
