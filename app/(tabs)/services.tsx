import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";

export default function Services() {
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title="Services" />
      <View style={styles.map}>
        <MapContent />
        <View pointerEvents="none" style={styles.mapBadge}>
          <Ionicons name="navigate" size={15} color={colors.blue} />
          <Text style={styles.mapBadgeText}>LIVE DISPATCH</Text>
        </View>
      </View>
      <View style={styles.planner}>
        <View style={styles.heading}>
          <Text style={styles.title}>Choose your service</Text>
        </View>
        <NavigateCard />
      </View>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  map: { flex: 0.82, minHeight: 240 },
  mapBadge: {
    position: "absolute",
    top: Theme.spacing.md,
    left: Theme.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xs,
    minHeight: Theme.touchTarget,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    ...Theme.card,
  },
  mapBadgeText: {
    color: colors.text,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  planner: {
    flex: 1.18,
    minHeight: 350,
    borderTopWidth: 1,
    borderColor: colors.border,
    borderTopLeftRadius: Theme.radii.sheet,
    borderTopRightRadius: Theme.radii.sheet,
    overflow: "hidden",
    backgroundColor: colors.background,
  },
  heading: { paddingHorizontal: Theme.spacing.lg, paddingTop: Theme.spacing.lg, paddingBottom: Theme.spacing.xs },
  eyebrow: {
    color: colors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  title: {
    color: colors.text,
    fontSize: Theme.typography.section.fontSize,
    lineHeight: Theme.typography.section.lineHeight,
    fontWeight: "700",
    marginTop: 3,
  },
});
