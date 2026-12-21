import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, LayoutAnimation, RefreshControl, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { useMerchantOrderEvents } from "@/hooks/useMerchantOrderEvents";
import { OfflineNotice, ScreenState } from "@/components/ui/kit";
import {
  fetchRestaurantDashboard,
  updateMerchantStoreSettings,
  setRestaurantAvailability,
  updateRestaurantOrder,
  type RestaurantDashboard as DashboardData,
  type RestaurantOrder,
} from "@/services/restaurantPortal";
import { fetchStoreProfile } from "@/services/storeProfile";

const amd = (value: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(value)} ֏`;

function formatOrderAge(createdAt: string, now: number): string {
  const ageMinutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60_000));
  return ageMinutes === 0 ? "just now" : `${ageMinutes} min ago`;
}

const statusTitle: Record<RestaurantOrder["status"], string> = {
  incoming: "New order",
  preparing: "Preparing",
  ready: "Ready for courier",
  picked_up: "Picked up",
};
const statusFilterOrder = ["incoming", "preparing", "ready", "picked_up"] as const;
const storeStatuses = ["open", "busy", "paused", "closed"] as const;
type StoreStatus = (typeof storeStatuses)[number];

function isStoreStatus(value: unknown): value is StoreStatus {
  return value === "open" || value === "busy" || value === "paused" || value === "closed";
}

const orderFilters = [
  ["all", "All"],
  ["incoming", "New"],
  ["preparing", "Preparing"],
  ["ready", "Ready"],
  ["picked_up", "Completed"],
] as const;

export function RestaurantDashboard() {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [storeStatus, setStoreStatus] = useState<StoreStatus | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionOrder, setActionOrder] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const [prepMinutesByOrder, setPrepMinutesByOrder] = useState<Record<string, number>>({});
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
    fetchStoreProfile()
      .then((profile) => {
        if (active) {
          setStoreStatus(
            isStoreStatus(profile.storeSettings.status)
              ? profile.storeSettings.status
              : null,
          );
        }
      })
      .catch(() => {
        if (!active) return;
        console.error("Restaurant store status request failed.");
        setStoreStatus(null);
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
      setNow(Date.now());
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

  const changeStoreStatus = async (status: StoreStatus) => {
    if (statusBusy) return;
    setStatusBusy(true);
    try {
      const updated = await updateMerchantStoreSettings({ status });
      setStoreStatus(updated.status ?? status);
    } catch (cause) {
      console.error("Store status update failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update store status.");
    } finally {
      setStatusBusy(false);
    }
  };

  const updateOrder = async (
    order: RestaurantOrder,
    action: "accept" | "ready",
    prepMinutes = 15,
  ) => {
    setActionOrder(order.id);
    setError("");
    try {
      const updated = await updateRestaurantOrder(
        order.id,
        action,
        action === "accept" ? prepMinutes : undefined,
      );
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
        buttonMode="none"
      />
      <BusinessDemoBanner />
      <OfflineNotice />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 12 },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh(true)} />
        }
      >
        <ScreenState
          loading={busy}
          loadingRows={3}
          error={
            !busy && !dashboard
              ? {
                  title: "Restaurant portal unavailable",
                  description: error || "The restaurant service could not be reached.",
                  onRetry: () => refresh(),
                  retryLabel: "Retry",
                }
              : null
          }
        >
          {dashboard ? (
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
                    {dashboard.online
                      ? "New orders can reach your kitchen."
                      : "Turn on to receive new orders."}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Restaurant order availability"
                  value={dashboard.online}
                  onValueChange={(value) => void changeAvailability(value)}
                  trackColor={{ false: tokens.colors.border, true: tokens.colors.text }}
                />
              </View>
              <View style={styles.statusRow}>
                {storeStatuses.map((status) => (
                  <TouchableOpacity
                    key={status}
                    accessibilityRole="button"
                    disabled={statusBusy}
                    onPress={() => void changeStoreStatus(status)}
                    style={[
                      styles.statusChip,
                      storeStatus === status && styles.statusChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusChipText,
                        storeStatus === status && styles.statusChipTextActive,
                      ]}
                    >
                      {status === "open"
                        ? "Open"
                        : status === "busy"
                          ? "Busy"
                          : status === "paused"
                            ? "Paused"
                            : "Closed"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {storeStatus === null ? (
                <Text style={styles.body}>Current store status is unavailable.</Text>
              ) : null}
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
                  <Ionicons name="wallet-outline" size={20} color={tokens.colors.textMuted} />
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
                  <Ionicons name="refresh-outline" size={20} color={tokens.colors.textMuted} />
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
                      <Text
                        style={[
                          styles.filterLabel,
                          selected && styles.filterLabelSelected,
                        ]}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <ScreenState
                empty={
                  filteredOrders.length === 0
                    ? {
                        title: dashboard.orders.length
                          ? "No orders in this stage"
                          : "No active orders",
                        description: dashboard.orders.length
                          ? "Select another order stage to see its live queue."
                          : "New orders will appear here when your restaurant is online.",
                        icon: "receipt-outline",
                      }
                    : null
                }
              >
                {filteredOrders.map((order) => (
                  <View key={order.id} style={styles.orderCard}>
                    <View style={styles.orderHeader}>
                      <View
                        style={[
                          styles.orderStatusBadge,
                          orderStatusStyle(order.status, tokens),
                        ]}
                      >
                        <View
                          style={[
                            styles.orderStatusDot,
                            orderStatusDotStyle(order.status, tokens),
                          ]}
                        />
                        <Text
                          style={[
                            styles.orderStatusText,
                            orderStatusTextStyle(order.status, tokens),
                          ]}
                        >
                          {statusTitle[order.status]}
                        </Text>
                      </View>
                      <Text style={styles.amount}>{amd(order.totalAmd)}</Text>
                    </View>
                    <Text style={styles.orderItems}>{order.itemSummary}</Text>
                    <Text style={styles.orderAge}>
                      Placed {formatOrderAge(order.createdAt, now)}
                    </Text>
                    <Text style={styles.body}>{order.deliveryAddress}</Text>
                    {order.status === "incoming" ? (
                      <>
                        <View style={styles.prepSelector}>
                          <Text style={styles.prepLabel}>Preparation time</Text>
                          <View style={styles.prepChoices}>
                            {[10, 15, 25, 40].map((minutes) => {
                              const selected =
                                (prepMinutesByOrder[order.id] ?? 15) === minutes;
                              return (
                                <TouchableOpacity
                                  key={minutes}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected }}
                                  disabled={actionOrder === order.id}
                                  onPress={() =>
                                    setPrepMinutesByOrder((current) => ({
                                      ...current,
                                      [order.id]: minutes,
                                    }))
                                  }
                                  style={[
                                    styles.prepChoice,
                                    selected && styles.prepChoiceSelected,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.prepChoiceText,
                                      selected && styles.prepChoiceTextSelected,
                                    ]}
                                  >
                                    {minutes} min
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                        <ActionButton
                          busy={actionOrder === order.id}
                          label={`Accept · ${prepMinutesByOrder[order.id] ?? 15} min`}
                          onPress={() =>
                            void updateOrder(
                              order,
                              "accept",
                              prepMinutesByOrder[order.id] ?? 15,
                            )
                          }
                        />
                      </>
                    ) : order.status === "preparing" ? (
                      <ActionButton
                        busy={actionOrder === order.id}
                        label="Mark ready for courier"
                        onPress={() => void updateOrder(order, "ready")}
                      />
                    ) : null}
                  </View>
                ))}
              </ScreenState>
            </>
          ) : null}
        </ScreenState>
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const stages = statusFilterOrder.map((status) => ({
    status,
    label: statusTitle[status],
    count: orders.filter((order) => order.status === status).length,
  }));
  const maximum = Math.max(1, ...stages.map((stage) => stage.count));
  const colors: Record<RestaurantOrder["status"], string> = {
    incoming: tokens.colors.textMuted,
    preparing: tokens.colors.textMuted,
    ready: tokens.colors.success,
    picked_up: tokens.colors.textMuted,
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
          const textColor = orderStatusPalette(stage.status, tokens).text;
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
                  { backgroundColor: tokens.colors.surfaceMuted },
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
  tokens: DesignTokens,
) {
  const colors: Record<RestaurantOrder["status"], { background: string; text: string }> = {
    incoming: { background: tokens.colors.surfaceMuted, text: tokens.colors.textMuted },
    preparing: { background: tokens.colors.surfaceMuted, text: tokens.colors.textMuted },
    ready: { background: tokens.colors.successSoft, text: tokens.colors.success },
    picked_up: { background: tokens.colors.surfaceMuted, text: tokens.colors.muted },
  };
  return colors[status];
}

function orderStatusStyle(status: RestaurantOrder["status"], tokens: DesignTokens) {
  return { backgroundColor: orderStatusPalette(status, tokens).background };
}

function orderStatusDotStyle(status: RestaurantOrder["status"], tokens: DesignTokens) {
  return { backgroundColor: orderStatusPalette(status, tokens).text };
}

function orderStatusTextStyle(status: RestaurantOrder["status"], tokens: DesignTokens) {
  return { color: orderStatusPalette(status, tokens).text };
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      onPress={onPress}
      style={styles.action}
    >
      {busy ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Text style={styles.actionText}>{label}</Text>}
    </TouchableOpacity>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { padding: tokens.spacing.lg, gap: tokens.spacing.md, paddingBottom: 40 },
  availability: {
    minHeight: 92,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.inner,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  availabilityEyebrow: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: tokens.spacing.xxs,
  },
  statusRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  statusChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  statusChipActive: { backgroundColor: tokens.colors.text, borderColor: tokens.colors.text },
  statusChipText: { color: tokens.colors.text, fontSize: 13, fontWeight: "600" },
  statusChipTextActive: { color: tokens.colors.onPrimary },
  availabilityTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  availabilityBody: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  verificationCard: {
    gap: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  financialCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.inner,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  financialHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginBottom: tokens.spacing.xs,
  },
  financialEyebrow: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", letterSpacing: 0.8 },
  financialTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600", marginTop: 2 },
  liveBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.successSoft,
  },
  liveDot: { width: 8, height: 8, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.success },
  liveBadgeText: { color: tokens.colors.success, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  financialAmount: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    lineHeight: tokens.typography.screenTitle.lineHeight,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.5,
  },
  financialFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: tokens.spacing.sm,
    marginTop: tokens.spacing.xxs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  financialFootLabel: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "500" },
  financialFootValue: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  chartCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  chartHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartEyebrow: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, fontWeight: "700", letterSpacing: 0.6 },
  chartTitle: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, lineHeight: tokens.typography.cardTitle.lineHeight, fontWeight: "700", marginTop: 2 },
  chartTotalBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    minHeight: 52,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  chartTotalLabel: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  chartStages: { gap: tokens.spacing.sm },
  chartStage: { gap: tokens.spacing.xs },
  chartStageHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  chartStageTitleWrap: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  chartStageDot: { width: 8, height: 8, borderRadius: 4 },
  chartStageLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, fontWeight: "600" },
  chartStageCount: { fontSize: tokens.typography.caption.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  chartTrack: { height: 10, overflow: "hidden", borderRadius: 5 },
  chartBar: { height: "100%", borderRadius: 5 },
  accountingNote: {
    marginTop: -4,
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  copy: { flex: 1, gap: 5 },
  cardTitle: { color: tokens.colors.text, fontSize: 16, fontWeight: "700" },
  body: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  metrics: { flexDirection: "row", gap: 10 },
  metric: {
    flex: 1,
    gap: 8,
    padding: 15,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.surface,
  },
  eyebrow: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700", letterSpacing: 0.6 },
  metricValue: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  headingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 5 },
  heading: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  refreshButton: { width: tokens.sizes.touchTarget, height: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center" },
  filterList: { gap: 8, paddingVertical: 2 },
  filterChip: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  filterChipSelected: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  filterLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  filterLabelSelected: { color: tokens.colors.onPrimary },
  orderCard: { gap: tokens.spacing.md, padding: tokens.spacing.lg, borderRadius: tokens.radii.inner, backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border },
  orderHeader: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  orderStatusBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: tokens.radii.small },
  orderStatusDot: { width: 6, height: 6, borderRadius: 3 },
  orderStatusText: { fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, fontWeight: "700" },
  amount: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  orderItems: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, lineHeight: tokens.typography.body.lineHeight, fontWeight: "700" },
  orderAge: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontVariant: ["tabular-nums"] },
  prepSelector: { gap: tokens.spacing.xs },
  prepLabel: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  prepChoices: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
  prepChoice: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  prepChoiceSelected: { borderColor: tokens.colors.text, backgroundColor: tokens.colors.monochrome },
  prepChoiceText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  prepChoiceTextSelected: { color: tokens.colors.onMonochrome },
  chartTotal: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  action: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.monochrome,
  },
  actionText: { color: tokens.colors.onMonochrome, fontSize: 13, fontWeight: "700" },
  error: { color: tokens.colors.danger, fontSize: 12, lineHeight: 18 },
});
