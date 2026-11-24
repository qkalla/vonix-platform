import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, LayoutAnimation, RefreshControl, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import { useMerchantOrderEvents } from "@/hooks/useMerchantOrderEvents";
import {
  fetchRestaurantDashboard,
  setRestaurantAvailability,
  updateRestaurantOrder,
  type RestaurantDashboard as DashboardData,
  type RestaurantOrder,
} from "@/services/restaurantPortal";

const amd = (value: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(value)} ֏`;

const statusTitle: Record<RestaurantOrder["status"], string> = {
  incoming: "New order",
  preparing: "Preparing",
  ready: "Ready for courier",
  picked_up: "Picked up",
};
const statusFilterOrder = ["incoming", "preparing", "ready", "picked_up"] as const;
const orderFilters = [
  ["all", "All"],
  ["incoming", "New"],
  ["preparing", "Preparing"],
  ["ready", "Ready"],
  ["picked_up", "Completed"],
] as const;

export function RestaurantDashboard() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionOrder, setActionOrder] = useState("");
  const [error, setError] = useState("");
  const [orderFilter, setOrderFilter] =
    useState<(typeof orderFilters)[number][0]>("all");
  const filteredOrders = dashboard?.orders.filter(
    (order) => orderFilter === "all" || order.status === orderFilter,
  ) ?? [];

  const refresh = useCallback(async (pull = false) => {
    if (pull) setRefreshing(true);
    else setBusy(true);
    setError("");
    try {
      setDashboard(await fetchRestaurantDashboard());
    } catch (cause) {
      console.error("Restaurant dashboard request failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not load restaurant orders.");
    } finally {
      setBusy(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchRestaurantDashboard()
      .then((data) => {
        if (active) setDashboard(data);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        console.error("Restaurant dashboard request failed.", cause);
        setError(cause instanceof Error ? cause.message : "Could not load restaurant orders.");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const silentRefresh = useCallback(() => {
    void fetchRestaurantDashboard()
      .then(setDashboard)
      .catch((cause: unknown) => {
        console.error("Restaurant dashboard event refresh failed.", cause);
      });
  }, []);

  useMerchantOrderEvents(silentRefresh);

  useEffect(() => {
    const interval = setInterval(() => {
      void fetchRestaurantDashboard()
        .then((data) => setDashboard(data))
        .catch((cause: unknown) => {
          console.error("Restaurant dashboard refresh failed.", cause);
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not refresh restaurant orders.",
          );
        });
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  const changeAvailability = async (online: boolean) => {
    if (!dashboard) return;
    setError("");
    try {
      const actual = await setRestaurantAvailability(online);
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setDashboard((current) => current ? { ...current, online: actual } : current);
    } catch (cause) {
      console.error("Restaurant availability update failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update availability.");
    }
  };

  const updateOrder = async (order: RestaurantOrder, action: "accept" | "ready") => {
    setActionOrder(order.id);
    setError("");
    try {
      const updated = await updateRestaurantOrder(order.id, action);
      setDashboard((current) => current
        ? {
            ...current,
            orders: current.orders.map((item) => item.id === updated.id ? updated : item),
          }
        : current);
    } catch (cause) {
      console.error("Restaurant order update failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update this order.");
    } finally {
      setActionOrder("");
    }
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader
        title={dashboard?.restaurantName ?? "Restaurant portal"}
      />
      <BusinessDemoBanner />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh(true)} />
        }
      >
        {busy ? (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color={themeColors.blue} />
          </View>
        ) : dashboard ? (
          <>
            <View style={styles.availability}>
              <View style={styles.copy}>
                <Text style={styles.availabilityEyebrow}>
                  VONIX BUSINESS · LIVE OPERATIONS
                </Text>
                <Text style={styles.availabilityTitle}>
                  {dashboard.online ? "Accepting orders" : "Not accepting orders"}
                </Text>
                <Text style={styles.availabilityBody}>
                  {dashboard.online ? "New orders can reach your kitchen." : "Turn on to receive new orders."}
                </Text>
              </View>
              <Switch
                accessibilityLabel="Restaurant order availability"
                value={dashboard.online}
                onValueChange={(value) => void changeAvailability(value)}
                trackColor={{ false: themeColors.border, true: themeColors.blue }}
              />
            </View>
            <View style={styles.verificationCard}>
              <Text style={styles.cardTitle}>
                Verification · {dashboard.verificationStatus.replace(/_/g, " ")}
              </Text>
              <Text style={styles.body}>
                Business license: {dashboard.verificationBadges.businessLicense.replace(/_/g, " ")}
              </Text>
              <Text style={styles.body}>
                Health permit: {dashboard.verificationBadges.healthPermit.replace(/_/g, " ")}
              </Text>
            </View>
            <View style={styles.financialCard}>
              <View style={styles.financialHeading}>
                <View style={styles.accountingIcon}>
                  <Ionicons name="wallet-outline" size={20} color={Theme.brand.white} />
                </View>
                <View style={styles.copy}>
                  <Text style={styles.financialEyebrow}>TODAY · LIVE TOTALS</Text>
                  <Text style={styles.financialTitle}>Business overview</Text>
                </View>
                <View style={styles.liveBadge}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveBadgeText}>LIVE</Text>
                </View>
              </View>
              <Text style={styles.financialAmount}>
                {amd(dashboard.earningsTodayAmd)}
              </Text>
              <View style={styles.financialFooter}>
                <Text style={styles.financialFootLabel}>Orders today</Text>
                <Text style={styles.financialFootValue}>{dashboard.ordersToday}</Text>
              </View>
            </View>
            <OrderFlowChart
              orders={dashboard.orders}
              onSelect={(status) => setOrderFilter(status)}
              selected={orderFilter}
              darkMode={darkMode}
            />
            <PartnerDashboardLinks role="restaurant" />
            <Text style={styles.accountingNote}>
              Refunds and net payout are not exposed by the current merchant API.
            </Text>
            <View style={styles.headingRow}>
              <Text style={styles.heading}>Orders</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Refresh restaurant orders"
                onPress={() => void refresh(true)}
                style={styles.refreshButton}
              >
                <Ionicons name="refresh-outline" size={20} color={themeColors.blue} />
              </TouchableOpacity>
            </View>
            <ScrollView
              horizontal
              contentContainerStyle={styles.filterList}
              showsHorizontalScrollIndicator={false}
            >
              {orderFilters.map(([filter, label]) => {
                const selected = orderFilter === filter;
                return (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    key={filter}
                    onPress={() => setOrderFilter(filter)}
                    style={[styles.filterChip, selected && styles.filterChipSelected]}
                  >
                    <Text style={[styles.filterLabel, selected && styles.filterLabelSelected]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {filteredOrders.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={25} color={themeColors.muted} />
                <Text style={styles.emptyTitle}>
                  {dashboard.orders.length ? "No orders in this stage" : "No active orders"}
                </Text>
                <Text style={styles.body}>
                  {dashboard.orders.length
                    ? "Select another order stage to see its live queue."
                    : "New orders will appear here when your restaurant is online."}
                </Text>
              </View>
            ) : filteredOrders.map((order) => (
              <View key={order.id} style={styles.orderCard}>
                <View style={styles.orderHeader}>
                  <View style={[styles.orderStatusBadge, orderStatusStyle(order.status, darkMode)]}>
                    <View style={[styles.orderStatusDot, orderStatusDotStyle(order.status, darkMode)]} />
                    <Text style={[styles.orderStatusText, orderStatusTextStyle(order.status, darkMode)]}>
                      {statusTitle[order.status]}
                    </Text>
                  </View>
                  <Text style={styles.amount}>{amd(order.totalAmd)}</Text>
                </View>
                <Text style={styles.orderItems}>{order.itemSummary}</Text>
                <Text style={styles.body}>{order.deliveryAddress}</Text>
                {order.status === "incoming" ? (
                  <ActionButton
                    busy={actionOrder === order.id}
                    label="Accept order"
                    onPress={() => void updateOrder(order, "accept")}
                  />
                ) : order.status === "preparing" ? (
                  <ActionButton
                    busy={actionOrder === order.id}
                    label="Mark ready for courier"
                    onPress={() => void updateOrder(order, "ready")}
                  />
                ) : null}
              </View>
            ))}
          </>
        ) : (
          <View style={styles.errorPanel}>
            <Ionicons name="cloud-offline-outline" size={28} color={themeColors.danger} />
            <Text style={styles.cardTitle}>Restaurant portal unavailable</Text>
            <Text accessibilityRole="alert" style={styles.body}>
              {error || "The restaurant service could not be reached."}
            </Text>
            <ActionButton busy={false} label="Retry" onPress={() => void refresh()} />
          </View>
        )}
        {error && dashboard ? (
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderFlowChart({
  orders,
  selected,
  onSelect,
  darkMode,
}: {
  orders: RestaurantOrder[];
  selected: (typeof orderFilters)[number][0];
  onSelect: (status: (typeof orderFilters)[number][0]) => void;
  darkMode: boolean;
}) {
  const { darkMode: appDarkMode } = useAppTheme();
  const themeColors = appDarkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const stages = statusFilterOrder.map((status) => ({
    status,
    label: statusTitle[status],
    count: orders.filter((order) => order.status === status).length,
  }));
  const maximum = Math.max(1, ...stages.map((stage) => stage.count));
  const colors: Record<RestaurantOrder["status"], string> = {
    incoming: Theme.brand.blue,
    preparing: Theme.brand.blue,
    ready: Theme.brand.blue,
    picked_up: Theme.brand.blue,
  };

  return (
    <View style={styles.chartCard}>
      <View style={styles.chartHeader}>
        <View>
          <Text style={styles.chartEyebrow}>KITCHEN ACTIVITY</Text>
          <Text style={styles.chartTitle}>Live order flow</Text>
        </View>
        <View style={styles.chartTotalBadge}>
          <Text style={styles.chartTotal}>{orders.length}</Text>
          <Text style={styles.chartTotalLabel}>orders</Text>
        </View>
      </View>
      <View style={styles.chartStages}>
        {stages.map((stage) => {
          const color = colors[stage.status];
          const active = selected === stage.status;
          const textColor = orderStatusPalette(stage.status, darkMode).text;
          return (
            <TouchableOpacity
              key={stage.status}
              accessibilityRole="button"
              accessibilityLabel={`${stage.label}, ${stage.count} orders. Filter orders.`}
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(active ? "all" : stage.status)}
              style={styles.chartStage}
            >
              <View style={styles.chartStageHeader}>
                <View style={styles.chartStageTitleWrap}>
                  <View style={[styles.chartStageDot, { backgroundColor: color }]} />
                  <Text style={[styles.chartStageLabel, { color: textColor }]}>
                    {stage.label}
                  </Text>
                </View>
                <Text style={[styles.chartStageCount, { color }]}>{stage.count}</Text>
              </View>
              <View
                style={[
                  styles.chartTrack,
                  { backgroundColor: darkMode ? "#27272A" : "#F1F5F9" },
                  active && { backgroundColor: `${color}26` },
                ]}
              >
                <View
                  style={[
                    styles.chartBar,
                    { width: `${Math.max(4, (stage.count / maximum) * 100)}%`, backgroundColor: color },
                  ]}
                />
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function orderStatusPalette(
  status: RestaurantOrder["status"],
  darkMode: boolean,
) {
  const colors: Record<RestaurantOrder["status"], { background: string; text: string }> = darkMode
    ? {
        incoming: { background: "#172554", text: "#93C5FD" },
        preparing: { background: "#172554", text: "#93C5FD" },
        ready: { background: "#022C22", text: "#6EE7B7" },
        picked_up: { background: "#2E1065", text: "#C4B5FD" },
      }
    : {
        incoming: { background: "#EFF6FF", text: Theme.brand.bluePressed },
        preparing: { background: "#EFF6FF", text: Theme.brand.bluePressed },
        ready: { background: "#ECFDF5", text: "#047857" },
        picked_up: { background: "#F5F3FF", text: "#6D28D9" },
      };
  return colors[status];
}

function orderStatusStyle(status: RestaurantOrder["status"], darkMode: boolean) {
  return { backgroundColor: orderStatusPalette(status, darkMode).background };
}

function orderStatusDotStyle(status: RestaurantOrder["status"], darkMode: boolean) {
  return { backgroundColor: orderStatusPalette(status, darkMode).text };
}

function orderStatusTextStyle(status: RestaurantOrder["status"], darkMode: boolean) {
  return { color: orderStatusPalette(status, darkMode).text };
}

function ActionButton({
  busy,
  label,
  onPress,
}: {
  busy: boolean;
  label: string;
  onPress: () => void;
}) {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      style={styles.action}
    >
      {busy ? <ActivityIndicator color={Theme.brand.white} /> : <Text style={styles.actionText}>{label}</Text>}
    </TouchableOpacity>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: themeColors.background },
  content: { padding: Theme.spacing.lg, gap: Theme.spacing.md, paddingBottom: 40 },
  loading: { minHeight: 250, alignItems: "center", justifyContent: "center" },
  availability: {
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.inner,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  availabilityEyebrow: {
    color: themeColors.blue,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: Theme.spacing.xxs,
  },
  availabilityTitle: { color: themeColors.text, fontSize: Theme.typography.section.fontSize, lineHeight: Theme.typography.section.lineHeight, fontWeight: "700" },
  availabilityBody: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  verificationCard: {
    gap: Theme.spacing.xs,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  financialCard: {
    gap: Theme.spacing.sm,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.inner,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  financialHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    marginBottom: Theme.spacing.xs,
  },
  accountingIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.blue,
  },
  financialEyebrow: { color: themeColors.blue, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600", letterSpacing: 0.8 },
  financialTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600", marginTop: 2 },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.xxs,
    paddingHorizontal: Theme.spacing.sm,
    paddingVertical: Theme.spacing.xs,
    borderRadius: Theme.radii.pill,
    backgroundColor: themeColors.successSoft,
  },
  liveDot: { width: 8, height: 8, borderRadius: Theme.radii.pill, backgroundColor: themeColors.success },
  liveBadgeText: { color: themeColors.success, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  financialAmount: {
    color: themeColors.text,
    fontSize: Theme.typography.display.fontSize,
    lineHeight: Theme.typography.display.lineHeight,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.5,
  },
  financialFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: Theme.spacing.sm,
    marginTop: Theme.spacing.xxs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: themeColors.border,
  },
  financialFootLabel: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "500" },
  financialFootValue: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  chartCard: {
    gap: Theme.spacing.md,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  chartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartEyebrow: { color: themeColors.blue, fontSize: Theme.typography.metadata.fontSize, lineHeight: Theme.typography.metadata.lineHeight, fontWeight: "700", letterSpacing: 0.6 },
  chartTitle: { color: themeColors.text, fontSize: Theme.typography.title.fontSize, lineHeight: Theme.typography.title.lineHeight, fontWeight: "700", marginTop: 2 },
  chartTotalBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    minHeight: 52,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.blueSoft,
  },
  chartTotal: { color: themeColors.text, fontSize: Theme.typography.title.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  chartTotalLabel: { color: themeColors.muted, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600" },
  chartStages: { gap: Theme.spacing.sm },
  chartStage: { gap: Theme.spacing.xs },
  chartStageHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartStageTitleWrap: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.xs },
  chartStageDot: { width: 8, height: 8, borderRadius: 4 },
  chartStageLabel: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight, fontWeight: "600" },
  chartStageCount: { fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  chartTrack: { height: 10, overflow: "hidden", borderRadius: 5 },
  chartBar: { height: "100%", borderRadius: 5 },
  accountingNote: {
    marginTop: -4,
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    lineHeight: Theme.typography.metadata.lineHeight,
  },
  copy: { flex: 1, gap: 5 },
  cardTitle: { color: themeColors.text, fontSize: 16, fontWeight: "700" },
  body: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  metrics: { flexDirection: "row", gap: 10 },
  metric: {
    flex: 1,
    gap: 8,
    padding: 15,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.surface,
  },
  eyebrow: { color: themeColors.muted, fontSize: Theme.typography.metadata.fontSize, fontWeight: "700", letterSpacing: 0.6 },
  metricValue: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  headingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 5 },
  heading: { color: themeColors.text, fontSize: Theme.typography.section.fontSize, lineHeight: Theme.typography.section.lineHeight, fontWeight: "700" },
  refreshButton: { width: Theme.touchTarget, height: Theme.touchTarget, alignItems: "center", justifyContent: "center" },
  filterList: { gap: 8, paddingVertical: 2 },
  filterChip: {
    minHeight: Theme.touchTarget,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderRadius: Theme.radii.pill,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  filterChipSelected: { backgroundColor: themeColors.blue, borderColor: themeColors.blue },
  filterLabel: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  filterLabelSelected: { color: Theme.brand.white },
  empty: {
    alignItems: "center",
    gap: 9,
    padding: 24,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.surface,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  emptyTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, lineHeight: Theme.typography.body.lineHeight, fontWeight: "700" },
  orderCard: { gap: Theme.spacing.md, padding: Theme.spacing.lg, borderRadius: Theme.radii.inner, backgroundColor: themeColors.surface, borderWidth: 1, borderColor: themeColors.border },
  orderHeader: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  orderStatusBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: Theme.radii.small },
  orderStatusDot: { width: 6, height: 6, borderRadius: 3 },
  orderStatusText: { fontSize: Theme.typography.metadata.fontSize, lineHeight: Theme.typography.metadata.lineHeight, fontWeight: "700" },
  amount: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  orderItems: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, lineHeight: Theme.typography.body.lineHeight, fontWeight: "700" },
  action: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  actionText: { color: Theme.brand.white, fontSize: 13, fontWeight: "700" },
  error: { color: themeColors.danger, fontSize: 12, lineHeight: 18 },
  errorPanel: { gap: 12, padding: 18, borderRadius: Theme.radii.inner, borderWidth: 1, borderColor: themeColors.border, backgroundColor: themeColors.surface },
});
