import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScrollView, StyleSheet, View } from "react-native";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { PartnerRole } from "@/services/partnerOnboarding";

const ROLE_TITLES: Record<PartnerRole, string> = {
  ride_driver: "Driver workspace",
  cargo_driver: "Cargo workspace",
  moped_courier: "Moped courier workspace",
  restaurant: "Restaurant workspace",
  retail_shop: "Retail partner workspace",
  grocery_store: "Grocery partner workspace",
  fleet: "Fleet Owner workspace",
};

export function PartnerOfflineSandbox({
  roles,
}: {
  roles: readonly PartnerRole[];
}) {
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title="Partner dashboard" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Ionicons
            name="briefcase-outline"
            size={28}
            color={tokens.colors.textMuted}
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
                  role === "fleet"
                    ? "business-outline"
                    : role === "restaurant"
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
                color={tokens.colors.textMuted}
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

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: {
    flexGrow: 1,
    padding: tokens.spacing.screen,
    justifyContent: "center",
    gap: tokens.spacing.md,
  },
  icon: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blueTint,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    marginTop: tokens.spacing.xs,
  },
  description: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    marginBottom: tokens.spacing.xs,
  },
  roleCard: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: tokens.spacing.md,
    gap: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  roleIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  roleDetails: { flex: 1, gap: tokens.spacing.xxs },
  roleTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  roleNote: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
});
