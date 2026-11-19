import { DynamicColorIOS, Platform } from "react-native";

const adaptiveColor = (light: string, dark: string) =>
  Platform.OS === "ios"
    ? DynamicColorIOS({ light, dark })
    : dark;

export const Theme = {
  surfaces: {
    glass: adaptiveColor("rgba(255,255,255,0.95)", "rgba(10,10,10,0.95)"),
    glassBorder: adaptiveColor("#E8E8E8", "#2A3242"),
    elevated: adaptiveColor("#FFFFFF", "#151515"),
    elevatedBorder: adaptiveColor("#E2E8F0", "#2A3242"),
  },
  search: {
    background: adaptiveColor("#F8FAFC", "#0A0A0A"),
    surface: adaptiveColor("#FFFFFF", "#151515"),
    border: adaptiveColor("#E2E8F0", "#2A3242"),
    text: adaptiveColor("#0F172A", "#FFFFFF"),
    muted: adaptiveColor("#64748B", "#A1A1AA"),
    accent: adaptiveColor("#2563EB", "#60A5FA"),
    accentSoft: adaptiveColor("#EFF6FF", "#17243A"),
    danger: adaptiveColor("#B91C1C", "#F87171"),
  },
  luxury: {
    obsidian: "#0A0A0A",
    elevated: "#151515",
    border: "#2A3242",
    metallicBorder: "#2A3242",
  },
  colors: {
    background: adaptiveColor("#F7F7F7", "#0A0A0A"),
    white: adaptiveColor("#FFFFFF", "#151515"),
    surface: adaptiveColor("#FFFFFF", "#151515"),
    text: adaptiveColor("#0F172A", "#FFFFFF"),
    muted: adaptiveColor("#64748B", "#A1A1AA"),
    subtle: adaptiveColor("#94A3B8", "#737373"),
    amber: adaptiveColor("#0066FF", "#2563EB"),
    burgundy: adaptiveColor("#8E2638", "#C35B6C"),
    amberLight: adaptiveColor("#3B82F6", "#60A5FA"),
    amberSoft: adaptiveColor("#EFF6FF", "#17243A"),
    blueSoft: adaptiveColor("#EFF6FF", "#17243A"),
    border: adaptiveColor("#E2E8F0", "#2A3242"),
    soft: adaptiveColor("#EDF2F9", "#1A1A1A"),
    blue: adaptiveColor("#2563EB", "#60A5FA"),
    mapPickup: "#2563EB",
    mapDestination: "#B42336",
    success: adaptiveColor("#15803D", "#4ADE80"),
    successSoft: adaptiveColor("#ECFDF5", "#123127"),
    danger: adaptiveColor("#B91C1C", "#F87171"),
    dangerSoft: adaptiveColor("#FEF2F2", "#3A1D23"),
  },
  typography: {
    platform: "system",
    fontFamily: Platform.select({ ios: "System", default: "sans-serif" }),
    titleWeight: "700",
    bodyWeight: "400",
  },
  radii: {
    card: 12,
    inner: 8,
    cadre: 12,
    pill: 9999,
  },
  card: {
    shadowColor: adaptiveColor("#0F172A", "#000000"),
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: Platform.OS === "ios" ? 0.14 : 0.07,
    shadowRadius: 20,
    elevation: 3,
  },
} as const;
