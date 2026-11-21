import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  LayoutAnimation,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { Theme } from "@/constants/Theme";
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
            <ActivityIndicator size="large" color={Theme.colors.blue} />
          </View>
        ) : dashboard ? (
          <>
            <LinearGradient
              colors={
                dashboard.online
                  ? ["#064E3B", "#052E2B"]
                  : ["#18181B", "#111113"]
              }
              style={styles.availability}
            >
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
                trackColor={{ false: "#52525B", true: "#34D399" }}
              />
            </LinearGradient>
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
            <LinearGradient
              colors={["#172554", "#0F172A", "#111827"]}
              style={styles.financialCard}
            >
              <View style={styles.financialHeading}>
                <View style={styles.accountingIcon}>
                  <LinearGradient
                    colors={["#60A5FA", "#2563EB"]}
                    style={StyleSheet.absoluteFill}
                  />
                  <Ionicons name="wallet-outline" size={20} color="#FFFFFF" />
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
                <Text style={styles.financialFootLabel}>Completed orders</Text>
                <Text style={styles.financialFootValue}>{dashboard.ordersToday}</Text>
              </View>
            </LinearGradient>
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
              <TouchableOpacity accessibilityRole="button" onPress={() => void refresh(true)}>
                <Ionicons name="refresh-outline" size={20} color={Theme.colors.blue} />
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
                <Ionicons name="receipt-outline" size={25} color={Theme.colors.muted} />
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
            <Ionicons name="cloud-offline-outline" size={28} color={Theme.colors.danger} />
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
  const stages = statusFilterOrder.map((status) => ({
    status,
    label: statusTitle[status],
    count: orders.filter((order) => order.status === status).length,
  }));
  const maximum = Math.max(1, ...stages.map((stage) => stage.count));
  const colors: Record<RestaurantOrder["status"], string> = {
    incoming: "#2563EB",
    preparing: "#3B82F6",
    ready: "#10B981",
    picked_up: "#A78BFA",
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
                <LinearGradient
                  colors={[color, `${color}B8`]}
                  style={[
                    styles.chartBar,
                    { width: `${Math.max(4, (stage.count / maximum) * 100)}%` },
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
        incoming: { background: "#EFF6FF", text: "#1D4ED8" },
        preparing: { background: "#EFF6FF", text: "#1D4ED8" },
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
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={styles.action}
    >
      {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.actionText}>{label}</Text>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { padding: 18, gap: 14, paddingBottom: 35 },
  loading: { minHeight: 250, alignItems: "center", justifyContent: "center" },
  availability: {
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    ...Theme.card,
  },
  availabilityEyebrow: {
    color: "#A7F3D0",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1,
    marginBottom: 5,
  },
  availabilityTitle: { color: "#FFFFFF", fontSize: 19, fontWeight: "900" },
  availabilityBody: { color: "#D1FAE5", fontSize: 12, lineHeight: 18 },
  verificationCard: {
    gap: 6,
    padding: 15,
    borderRadius: 24,
    backgroundColor: Theme.surfaces.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.surfaces.glassBorder,
    ...Theme.card,
  },
  financialCard: {
    overflow: "hidden",
    gap: 8,
    padding: 19,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(147,197,253,0.2)",
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 22,
    elevation: 6,
  },
  financialHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  accountingIcon: {
    overflow: "hidden",
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
  },
  financialEyebrow: { color: "#93C5FD", fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  financialTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", marginTop: 2 },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "rgba(16,185,129,0.17)",
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#34D399" },
  liveBadgeText: { color: "#6EE7B7", fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },
  financialAmount: {
    color: "#FFFFFF",
    fontSize: 32,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.5,
  },
  financialFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 10,
    marginTop: 3,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Theme.colors.border,
  },
  financialFootLabel: { color: "#CBD5E1", fontSize: 11, fontWeight: "600" },
  financialFootValue: { color: "#FFFFFF", fontSize: 16, fontWeight: "900" },
  chartCard: {
    gap: 15,
    padding: 17,
    borderRadius: 26,
    backgroundColor: Theme.surfaces.glass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.surfaces.glassBorder,
    ...Theme.card,
  },
  chartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartEyebrow: { color: Theme.colors.blue, fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  chartTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "900", marginTop: 3 },
  chartTotalBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 52,
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: Theme.colors.blueSoft,
  },
  chartTotal: { color: Theme.colors.text, fontSize: 18, fontWeight: "900" },
  chartTotalLabel: { color: Theme.colors.muted, fontSize: 8, fontWeight: "700" },
  chartStages: { gap: 11 },
  chartStage: { gap: 6 },
  chartStageHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartStageTitleWrap: { flexDirection: "row", alignItems: "center", gap: 7 },
  chartStageDot: { width: 8, height: 8, borderRadius: 4 },
  chartStageLabel: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  chartStageCount: { fontSize: 12, fontWeight: "900", fontVariant: ["tabular-nums"] },
  chartTrack: { height: 8, overflow: "hidden", borderRadius: 5 },
  chartBar: { height: "100%", borderRadius: 5 },
  accountingNote: {
    marginTop: -8,
    color: Theme.colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  copy: { flex: 1, gap: 5 },
  cardTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  body: { color: Theme.colors.muted, fontSize: 12, lineHeight: 18 },
  metrics: { flexDirection: "row", gap: 10 },
  metric: {
    flex: 1,
    gap: 8,
    padding: 15,
    borderRadius: 16,
    backgroundColor: Theme.surfaces.glass,
    ...Theme.card,
  },
  eyebrow: { color: Theme.colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.8 },
  metricValue: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
  headingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 5 },
  heading: { color: Theme.colors.text, fontSize: 21, fontWeight: "800" },
  filterList: { gap: 8, paddingVertical: 2 },
  filterChip: {
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.surfaces.glass,
  },
  filterChipSelected: { backgroundColor: Theme.colors.blue, borderColor: Theme.colors.blue },
  filterLabel: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  filterLabelSelected: { color: "#FFFFFF" },
  empty: {
    alignItems: "center",
    gap: 9,
    padding: 24,
    borderRadius: 16,
    backgroundColor: Theme.surfaces.glass,
  },
  emptyTitle: { color: Theme.colors.text, fontSize: 15, fontWeight: "800" },
  orderCard: { gap: 10, padding: 17, borderRadius: 24, backgroundColor: Theme.surfaces.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: Theme.surfaces.glassBorder, ...Theme.card },
  orderHeader: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  orderStatusBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 12 },
  orderStatusDot: { width: 6, height: 6, borderRadius: 3 },
  orderStatusText: { fontSize: 10, fontWeight: "900" },
  amount: { color: Theme.colors.text, fontSize: 16, fontWeight: "900", fontVariant: ["tabular-nums"] },
  orderItems: { color: Theme.colors.text, fontSize: 14, fontWeight: "700" },
  action: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    borderRadius: 12,
    backgroundColor: Theme.colors.blue,
  },
  actionText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  error: { color: Theme.colors.danger, fontSize: 12, lineHeight: 18 },
  errorPanel: { gap: 12, padding: 18, borderRadius: 16, backgroundColor: Theme.colors.white },
});
