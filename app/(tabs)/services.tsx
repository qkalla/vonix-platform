import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";

export default function Services() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title="Services" />
      <View style={styles.map}>
        <MapContent />
        <View pointerEvents="none" style={styles.mapBadge}>
          <Ionicons name="navigate" size={15} color={tokens.colors.ink} />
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

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  map: { flex: 0.82, minHeight: 240 },
  mapBadge: {
    position: "absolute",
    top: tokens.spacing.md,
    left: tokens.spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  mapBadgeText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  planner: {
    flex: 1.18,
    minHeight: 350,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    overflow: "hidden",
    backgroundColor: tokens.colors.background,
  },
  heading: { paddingHorizontal: tokens.spacing.lg, paddingTop: tokens.spacing.lg, paddingBottom: tokens.spacing.xs },
  eyebrow: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
    marginTop: 3,
  },
});
