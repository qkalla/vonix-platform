import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { useLanguage } from "@/services/language";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";

/**
 * Shown on live trackers when the driver's telemetry has gone quiet (>45s).
 * The marker keeps displaying the last known online position — the backend
 * releases and re-dispatches the order automatically after 5 minutes.
 */
export function DriverStaleBadge({ dark = false }: { dark?: boolean }) {
  const { t } = useLanguage();
  const { darkMode: appDarkMode } = useAppTheme();
  const isDark = dark || appDarkMode;
  const colors = isDark ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.badge,
        isDark && {
          backgroundColor: "rgba(10,10,10,0.72)",
          borderColor: "rgba(255,255,255,0.14)",
        },
      ]}
    >
      <Ionicons name="cloud-offline-outline" size={14} color="#F59E0B" />
      <Text style={[styles.text, isDark && { color: "#FDE68A" }]}>
        {t("tracking.driverDelayed")}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...Theme.card,
  },
  text: { color: colors.text, fontSize: 12, fontWeight: "700" },
});
