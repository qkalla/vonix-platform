import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme } from "@/constants/Theme";
import type { PartnerRole } from "@/services/partnerOnboarding";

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
  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title="Partner dashboard" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Ionicons
            name="briefcase-outline"
            size={28}
            color={Theme.colors.blue}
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
                color={Theme.colors.blue}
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

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: {
    flexGrow: 1,
    padding: 22,
    justifyContent: "center",
    gap: 12,
  },
  icon: {
    width: 58,
    height: 58,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: Theme.colors.amberSoft,
  },
  title: { color: Theme.colors.text, fontSize: 25, fontWeight: "800" },
  sectionTitle: {
    color: Theme.colors.text,
    fontSize: 13,
    fontWeight: "800",
    marginTop: 4,
  },
  description: {
    color: Theme.colors.muted,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 4,
  },
  roleCard: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  roleIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blueSoft,
  },
  roleDetails: { flex: 1, gap: 4 },
  roleTitle: { color: Theme.colors.text, fontSize: 15, fontWeight: "700" },
  roleNote: { color: Theme.colors.muted, fontSize: 12 },
});
