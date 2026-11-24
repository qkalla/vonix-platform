import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";

export type PartnerDashboardView =
  | "earnings"
  | "rating"
  | "performance"
  | "documents"
  | "history"
  | "batches"
  | "equipment"
  | "analytics"
  | "catalog"
  | "payouts"
  | "staff";

type LinkItem = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  view: PartnerDashboardView;
};

const driverLinks: readonly LinkItem[] = [
  { label: "Delivery history", icon: "time-outline", view: "history" },
  { label: "Earnings", icon: "wallet-outline", view: "earnings" },
  { label: "Rating", icon: "star-outline", view: "rating" },
  { label: "Performance", icon: "speedometer-outline", view: "performance" },
  { label: "Documents", icon: "document-text-outline", view: "documents" },
];

const courierLinks: readonly LinkItem[] = [
  { label: "Delivery history", icon: "time-outline", view: "history" },
  { label: "Active batches", icon: "layers-outline", view: "batches" },
  { label: "Earnings", icon: "wallet-outline", view: "earnings" },
  { label: "Equipment", icon: "bicycle-outline", view: "equipment" },
];

const merchantLinks: readonly LinkItem[] = [
  { label: "Analytics", icon: "stats-chart-outline", view: "analytics" },
  { label: "Catalog", icon: "albums-outline", view: "catalog" },
  { label: "Payouts", icon: "card-outline", view: "payouts" },
  { label: "Staff", icon: "people-outline", view: "staff" },
];

export function PartnerDashboardLinks({
  role,
}: {
  role: "driver" | "cargo" | "moped" | "shop" | "restaurant";
}) {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const links =
    role === "moped" || role === "cargo"
      ? courierLinks
      : role === "shop" || role === "restaurant"
        ? merchantLinks
        : driverLinks;

  const open = (view: PartnerDashboardView) => {
    if (view === "catalog" && (role === "shop" || role === "restaurant")) {
      router.push("/restaurant-manager");
      return;
    }
    router.push({
      pathname: "/dashboard/[role]/[view]",
      params: { role, view },
    });
  };

  return (
    <View style={styles.section}>
      <View style={styles.headingRow}>
        <Text style={styles.heading}>Your workspace</Text>
        <Text style={styles.caption}>Profile and tools</Text>
      </View>
      <ScrollView
        horizontal
        contentContainerStyle={styles.list}
        showsHorizontalScrollIndicator={false}
      >
        {links.map((link) => (
          <TouchableOpacity
            accessibilityRole="button"
            key={link.view}
            onPress={() => open(link.view)}
            style={styles.card}
          >
            <View style={styles.iconBox}>
              <Ionicons name={link.icon} size={19} color={themeColors.blue} />
            </View>
            <Text numberOfLines={2} style={styles.label}>
              {link.label}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={themeColors.muted}
            />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  section: { gap: Theme.spacing.md },
  headingRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  heading: { color: themeColors.text, fontSize: Theme.typography.title.fontSize, lineHeight: Theme.typography.title.lineHeight, fontWeight: "700" },
  caption: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize },
  list: { gap: Theme.spacing.sm, paddingVertical: Theme.spacing.xxs },
  card: {
    width: 144,
    minHeight: 120,
    justifyContent: "space-between",
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
    ...Theme.card,
  },
  iconBox: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.soft,
  },
  label: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
});
