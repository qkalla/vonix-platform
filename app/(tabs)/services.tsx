import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { Pressable, ScrollView } from "react-native";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";

export default function Services() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const shortcuts = [
    { label: "Vonix Go", icon: "car-sport-outline" as const, route: "/ride-selection" },
    { label: "Moped", icon: "bicycle-outline" as const, route: "/moped" },
    { label: "Cargo", icon: "cube-outline" as const, route: "/cargo" },
    { label: "Food", icon: "restaurant-outline" as const, route: "/services/restaurants" },
  ];
  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title="Services" />
      <View style={styles.map}>
        <MapContent />
        <View pointerEvents="none" style={styles.mapBadge}>
          <Ionicons name="navigate" size={15} color={tokens.colors.blue} />
          <Text style={styles.mapBadgeText}>LIVE DISPATCH</Text>
        </View>
      </View>
      <View style={styles.planner}>
        <View style={styles.heading}>
          <Text style={styles.title}>Choose your service</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shortcuts}>
          {shortcuts.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => router.push(item.route as never)}
              style={({ pressed }) => [styles.shortcut, pressed && styles.shortcutPressed]}
            >
              <Ionicons name={item.icon} size={20} color={tokens.colors.primary} />
              <Text style={styles.shortcutLabel}>{item.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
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
  shortcuts: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: tokens.spacing.lg,
    paddingBottom: tokens.spacing.sm,
  },
  shortcut: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.primary,
    backgroundColor: tokens.colors.primarySoft,
  },
  shortcutPressed: {
    opacity: 0.75,
  },
  shortcutLabel: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  heading: { paddingHorizontal: tokens.spacing.lg, paddingTop: tokens.spacing.lg, paddingBottom: tokens.spacing.xs },
  eyebrow: {
    color: tokens.colors.blue,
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
