import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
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
  | "staff"
  | "promotions"
  | "reviews"
  | "profile"
  | "courierDispatch";

type LinkItem = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  view: PartnerDashboardView;
};

const driverLinks: readonly LinkItem[] = [
  { label: "Delivery history", icon: "time-outline", view: "history" },
  { label: "Earnings", icon: "wallet-outline", view: "earnings" },
  { label: "Payouts", icon: "card-outline", view: "payouts" },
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
  { label: "Request courier", icon: "bicycle-outline", view: "courierDispatch" },
  { label: "Analytics", icon: "stats-chart-outline", view: "analytics" },
  { label: "Catalog", icon: "albums-outline", view: "catalog" },
  { label: "Promotions", icon: "pricetag-outline", view: "promotions" },
  { label: "Reviews", icon: "star-half-outline", view: "reviews" },
  { label: "Payouts", icon: "card-outline", view: "payouts" },
  { label: "Staff", icon: "people-outline", view: "staff" },
  { label: "Store profile", icon: "storefront-outline", view: "profile" },
];

export function PartnerDashboardLinks({
  role,
}: {
  role: "driver" | "cargo" | "moped" | "shop" | "restaurant";
}) {
  const router = useRouter();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const links =
    role === "moped" || role === "cargo"
      ? courierLinks
      : role === "shop" || role === "restaurant"
        ? merchantLinks
        : driverLinks;

  const open = (view: PartnerDashboardView) => {
    if (view === "courierDispatch") {
      router.push("/courier-dispatch");
      return;
    }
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
              <Ionicons name={link.icon} size={19} color={tokens.colors.blue} />
            </View>
            <Text numberOfLines={2} style={styles.label}>
              {link.label}
            </Text>
            <Ionicons
              name="chevron-forward"
              size={15}
              color={tokens.colors.muted}
            />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  section: { gap: tokens.spacing.md },
  headingRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  heading: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, lineHeight: tokens.typography.cardTitle.lineHeight, fontWeight: "700" },
  caption: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  list: { gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xxs },
  card: {
    width: 144,
    minHeight: 120,
    justifyContent: "space-between",
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  iconBox: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.primarySoft,
  },
  label: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
});
