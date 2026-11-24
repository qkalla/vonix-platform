import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScrollView, StyleSheet, View } from "react-native";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme, type ThemePalette } from "@/constants/Theme";
import type { PartnerRole } from "@/services/partnerOnboarding";
import { useAppTheme } from "@/services/theme";

const ROLE_TITLES: Record<PartnerRole, string> = {
  ride_driver: "Driver workspace",
  cargo_driver: "Cargo workspace",
  moped_courier: "Moped courier workspace",
  restaurant: "Restaurant workspace",
  retail_shop: "Retail partner workspace",
  grocery_store: "Grocery partner workspace",
};

export function PartnerOfflineSandbox({
  roles,
}: {
  roles: readonly PartnerRole[];
}) {
  const { darkMode } = useAppTheme();
  const colors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(colors);
  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title="Partner dashboard" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Ionicons
            name="briefcase-outline"
            size={28}
            color={colors.blue}
          />
        </View>
        <Text style={styles.title}>Partner menu</Text>
        <Text style={styles.description}>
          Your local partner workspace remains available to review. Live
          dispatch, orders, earnings, payments, and profile changes return when
          the Vonix service reconnects.
        </Text>
        <Text style={styles.sectionTitle}>Partner workspaces</Text>
        {roles.map((role) => (
          <View key={role} style={styles.roleCard}>
            <View style={styles.roleIcon}>
              <Ionicons
                name={
                  role === "restaurant"
                    ? "restaurant-outline"
                    : role === "retail_shop" || role === "grocery_store"
                      ? "storefront-outline"
                      : role === "moped_courier"
                        ? "bicycle-outline"
                        : role === "cargo_driver"
                          ? "cube-outline"
                          : "car-outline"
                }
                size={20}
                color={colors.blue}
              />
            </View>
            <View style={styles.roleDetails}>
              <Text style={styles.roleTitle}>{ROLE_TITLES[role]}</Text>
              <Text style={styles.roleNote}>Read-only · no live data loaded</Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    flexGrow: 1,
    padding: Theme.spacing.screen,
    justifyContent: "center",
    gap: Theme.spacing.md,
  },
  icon: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.card,
    backgroundColor: colors.blueTint,
  },
  title: {
    color: colors.text,
    fontSize: Theme.typography.heading.fontSize,
    fontWeight: "700",
  },
  sectionTitle: {
    color: colors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
    marginTop: Theme.spacing.xs,
  },
  description: {
    color: colors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    lineHeight: Theme.typography.bodySmall.lineHeight,
    marginBottom: Theme.spacing.xs,
  },
  roleCard: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Theme.spacing.md,
    gap: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  roleIcon: {
    width: Theme.touchTarget,
    height: Theme.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.input,
    backgroundColor: colors.blueSoft,
  },
  roleDetails: { flex: 1, gap: Theme.spacing.xxs },
  roleTitle: {
    color: colors.text,
    fontSize: Theme.typography.body.fontSize,
    fontWeight: "600",
  },
  roleNote: {
    color: colors.muted,
    fontSize: Theme.typography.metadata.fontSize,
  },
});
