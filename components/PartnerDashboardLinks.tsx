import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Theme } from "@/constants/Theme";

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
              <Ionicons name={link.icon} size={19} color={Theme.colors.blue} />
            </View>
            <Text numberOfLines={2} style={styles.label}>
              {link.label}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={Theme.colors.muted}
            />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  headingRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  heading: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  caption: { color: Theme.colors.muted, fontSize: 11 },
  list: { gap: 9, paddingVertical: 2 },
  card: {
    width: 126,
    minHeight: 112,
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.surfaces.glassBorder,
    backgroundColor: Theme.surfaces.glass,
    ...Theme.card,
  },
  iconBox: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.soft,
  },
  label: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
});
