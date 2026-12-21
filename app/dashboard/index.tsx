import {
  AppText as Text,
  DangerButton,
  Dialog,
  PrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  fetchRestaurantDashboard,
  setRestaurantAvailability,
  updateRestaurantOrder,
  controlRestaurantOrder as controlRetailOrder,
  cancelRestaurantOrder,
  fetchMerchantEditableItems,
  type MerchantEditableItem,
  editRestaurantOrder as editRetailOrder,
  type RestaurantDashboard,
  type RestaurantOrder,
} from "@/services/restaurantPortal";
import {
  getPartnerRole,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { useMerchantOrderEvents } from "@/hooks/useMerchantOrderEvents";

const RETAIL_ROLES: readonly PartnerRole[] = ["retail_shop", "grocery_store"];
const DASHBOARD_POLL_INTERVAL_MS = 10_000;
const orderFilters = [
  ["all", "All"],
  ["incoming", "New"],
  ["preparing", "Packing"],
  ["ready", "Ready for courier"],
  ["picked_up", "Completed"],
] as const;
const orderStatusLabels: Record<string, string> = {
  incoming: "New",
  preparing: "Packing",
  ready: "Ready for courier",
  picked_up: "Completed",
};
const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(amount)} ֏`;

export default function RetailPartnerDashboardRoute() {
  return (
    <PartnerAccessGate allowedRoles={RETAIL_ROLES}>
      <RetailPartnerDashboard />
    </PartnerAccessGate>
  );
}

function RetailPartnerDashboard() {
  const { tokens, styles } = useRetailDashboardTheme();
  const [role, setRole] = useState<PartnerRole | null>(null);
  const [dashboard, setDashboard] = useState<RestaurantDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [orderFilter, setOrderFilter] =
    useState<(typeof orderFilters)[number][0]>("all");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    title: string;
    description: string;
    actions?: { label: string; onPress: () => void; danger?: boolean }[];
  } | null>(null);
  const dashboardRequestInFlight = useRef(false);

  const load = useCallback(async () => {
    if (dashboardRequestInFlight.current) {
      setRefreshing(false);
      return;
    }
    dashboardRequestInFlight.current = true;
    try {
      const [nextRole, data] = await Promise.all([
        getPartnerRole(),
        fetchRestaurantDashboard(),
      ]);
      if (nextRole !== "retail_shop" && nextRole !== "grocery_store") {
        throw new Error("This dashboard is only available to shop partners.");
      }
      setRole(nextRole);
      setDashboard(data);
      setError("");
    } catch {
      setError("Could not load the shop dashboard.");
    } finally {
      dashboardRequestInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load).catch(() => undefined);
  }, [load]);

  useMerchantOrderEvents(() => {
    if (dashboardRequestInFlight.current) return;
    dashboardRequestInFlight.current = true;
    void fetchRestaurantDashboard()
      .then((data) => {
        setDashboard(data);
        setError("");
      })
      .catch(() => undefined)
      .finally(() => {
        dashboardRequestInFlight.current = false;
      });
  });

  useEffect(() => {
    if (!__DEV__) return;
    let active = true;
    const interval = setInterval(() => {
      if (dashboardRequestInFlight.current) return;
      dashboardRequestInFlight.current = true;
      void fetchRestaurantDashboard()
        .then((data) => {
          if (active) {
            setDashboard(data);
            setError("");
          }
        })
        .catch(() => {
          if (!active) return;
          setError("Could not refresh the shop dashboard.");
        })
        .finally(() => {
          dashboardRequestInFlight.current = false;
        });
    }, DASHBOARD_POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const changeAvailability = async (online: boolean) => {
    setBusy("availability");
    setError("");
    try {
      const actual = await setRestaurantAvailability(online);
      setDashboard((current) =>
        current ? { ...current, online: actual } : current,
      );
    } catch {
      setError("Could not update shop availability.");
    } finally {
      setBusy("");
    }
  };

  const updateOrder = async (
    order: RestaurantOrder,
    action: "accept" | "ready",
    prepMinutes?: number,
  ) => {
    setBusy(order.id);
    setError("");
    try {
      const updated = await updateRestaurantOrder(order.id, action, prepMinutes);
      setDashboard((current) =>
        current
          ? {
              ...current,
              orders: current.orders.map((item) =>
                item.id === updated.id ? updated : item,
              ),
            }
          : current,
      );
    } catch {
      setError("Could not update this order.");
    } finally {
      setBusy("");
    }
  };

  const controlOrder = async (
    order: RestaurantOrder,
    action: "hold" | "resume",
  ) => {
    setBusy(order.id);
    setError("");
    try {
      await controlRetailOrder(order.id, action);
      setDashboard(await fetchRestaurantDashboard());
    } catch {
      setError("Could not update this order.");
    } finally {
      setBusy("");
    }
  };

  const editOrder = async (
    order: RestaurantOrder,
    input: {
      items: { itemId: string; quantity: number }[];
      additions: { catalogItemId: string; quantity: number }[];
      notes: string;
    },
  ) => {
    setBusy(order.id);
    setError("");
    try {
      await editRetailOrder(order.id, input);
      setDashboard(await fetchRestaurantDashboard());
    } catch {
      setError("Could not edit this order.");
    } finally {
      setBusy("");
    }
  };

  const cancelOrder = (order: RestaurantOrder) => {
    setDialog({
      title: "Cancel this order?",
      description: "The customer and assigned courier will be notified. The canceled order will remain in order history.",
      actions: [
        { label: "Keep order", onPress: () => setDialog(null) },
        {
          label: "Cancel order",
          danger: true,
          onPress: () => {
            setDialog(null);
            setBusy(order.id);
            setError("");
            void cancelRestaurantOrder(order.id)
              .then(async () => {
                setExpandedOrderId(null);
                setDashboard(await fetchRestaurantDashboard());
              })
              .catch(() => setError("Could not cancel this order. Try again."))
              .finally(() => setBusy(""));
          },
        },
      ],
    });
  };

  const title =
    role === "grocery_store" ? "Supermarket operations" : "Shop operations";
  const filteredOrders = dashboard?.orders.filter(
    (order) => orderFilter === "all" || order.status === orderFilter,
  ) ?? [];

  const promptPreparationTime = (order: RestaurantOrder) => {
    setDialog({
      title: "Estimated preparation time",
      description: "Choose how long your team needs to prepare this order.",
      actions: [15, 30, 45].map((minutes) => ({
        label: `${minutes} minutes`,
        onPress: () => {
          setDialog(null);
          void updateOrder(order, "accept", minutes);
        },
      })),
    });
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title={dashboard?.restaurantName ?? title} buttonMode="none" />
      <BusinessDemoBanner />
      {loading && !dashboard ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={tokens.colors.blue} />
          <Text style={styles.muted}>Loading live shop operations…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={refreshing}
              tintColor={tokens.colors.blue}
            />
          }
        >
          {dashboard ? (
            <>
              <View style={styles.availabilityCard}>
                <View style={styles.availabilityCopy}>
                  <Text style={styles.cardTitle}>
                    {dashboard.online ? "Accepting orders" : "Orders paused"}
                  </Text>
                  <Text style={styles.muted}>
                    Toggle your shop availability for Vonix customers.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Accept shop orders"
                  disabled={busy === "availability"}
                  onValueChange={(value) => void changeAvailability(value)}
                  thumbColor={tokens.colors.onPrimary}
                  trackColor={{
                    false: tokens.colors.border,
                    true: tokens.colors.success,
                  }}
                  value={dashboard.online}
                />
              </View>

              <View style={styles.metrics}>
                <MetricCard
                  icon="wallet-outline"
                  label="Today’s sales"
                  value={formatAmd(dashboard.earningsTodayAmd)}
                />
                <MetricCard
                  icon="calendar-outline"
                  label="This week"
                  value={formatAmd(dashboard.earningsWeekAmd ?? 0)}
                />
                <MetricCard
                  icon="trophy-outline"
                  label="All time"
                  value={formatAmd(dashboard.earningsAllTimeAmd ?? 0)}
                />
                <MetricCard
                  icon="receipt-outline"
                  label="Completed orders"
                  value={String(dashboard.ordersToday)}
                />
              </View>
              <PartnerDashboardLinks role="shop" />

              <View style={styles.verificationCard}>
                <View style={styles.verificationHeading}>
                  <Text style={styles.cardTitle}>Business verification</Text>
                  <Text style={styles.verifiedLabel}>
                    {dashboard.verificationStatus.replaceAll("_", " ")}
                  </Text>
                </View>
                <View style={styles.badgeRow}>
                  <VerificationBadge
                    label="Business license"
                    status={dashboard.verificationBadges.businessLicense}
                  />
                  <VerificationBadge
                    label="Tax registration"
                    status={dashboard.verificationBadges.taxRegistration}
                  />
                  <VerificationBadge
                    label="Health permit"
                    status={dashboard.verificationBadges.healthPermit}
                  />
                  <VerificationBadge
                    label="Owner ID"
                    status={dashboard.verificationBadges.ownerId}
                  />
                </View>
              </View>

              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionTitle}>Live order queue</Text>
                  <Text style={styles.muted}>
                    {dashboard.orders.length} order
                    {dashboard.orders.length === 1 ? "" : "s"} need attention
                  </Text>
                </View>
                <Ionicons
                  name="radio-outline"
                  size={20}
                  color={tokens.colors.success}
                />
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

              {filteredOrders.length ? (
                filteredOrders.map((order) => (
                  <RetailOrderCard
                    busy={busy === order.id}
                    expanded={expandedOrderId === order.id}
                    key={order.id}
                    onCancel={() => cancelOrder(order)}
                    onControl={(action) => void controlOrder(order, action)}
                    onEdit={(input) => void editOrder(order, input)}
                    onLoadCatalog={fetchMerchantEditableItems}
                    onToggle={() => setExpandedOrderId((current) => current === order.id ? null : order.id)}
                    onAction={(action) => {
                      if (action === "accept") promptPreparationTime(order);
                      else void updateOrder(order, action);
                    }}
                    order={order}
                  />
                ))
              ) : (
                <View style={styles.emptyCard}>
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={28}
                    color={tokens.colors.success}
                  />
                  <Text style={styles.cardTitle}>
                    {dashboard.orders.length ? "No orders in this stage" : "No orders waiting"}
                  </Text>
                  <Text style={styles.muted}>
                    {dashboard.orders.length
                      ? "Choose another status to see its live orders."
                      : "New customer orders will appear here."}
                  </Text>
                </View>
              )}
            </>
          ) : null}
          {error ? (
            <View style={styles.errorCard}>
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError("");
                  setLoading(true);
                  void load();
                }}
                style={styles.retryButton}
              >
                <Text style={styles.retryLabel}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      )}
      <Dialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        description={dialog?.description}
        onClose={() => setDialog(null)}
      >
        {dialog?.actions?.map((action) =>
          action.danger ? (
            <DangerButton key={action.label} label={action.label} onPress={action.onPress} />
          ) : action.label === "Keep order" ? (
            <SecondaryButton key={action.label} label={action.label} onPress={action.onPress} />
          ) : (
            <PrimaryButton key={action.label} label={action.label} onPress={action.onPress} />
          ),
        )}
      </Dialog>
    </SafeAreaView>
  );
}

function VerificationBadge({
  label,
  status,
}: {
  label: string;
  status: RestaurantDashboard["verificationBadges"]["businessLicense"];
}) {
  const { tokens, styles } = useRetailDashboardTheme();
  const approved = status === "APPROVED";
  return (
    <View style={[styles.badge, approved && styles.badgeApproved]}>
      <Ionicons
        name={approved ? "checkmark-circle" : "time-outline"}
        size={14}
        color={approved ? tokens.colors.success : tokens.colors.muted}
      />
      <Text style={[styles.badgeText, approved && styles.badgeTextApproved]}>
        {label} · {status.replaceAll("_", " ").toLowerCase()}
      </Text>
    </View>
  );
}

function MetricCard({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  const { tokens, styles } = useRetailDashboardTheme();
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Ionicons name={icon} size={19} color={tokens.colors.blue} />
      </View>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

function RetailOrderCard({
  order,
  busy,
  expanded,
  onAction,
  onControl,
  onEdit,
  onLoadCatalog,
  onCancel,
  onToggle,
}: {
  order: RestaurantOrder;
  busy: boolean;
  expanded: boolean;
  onAction: (action: "accept" | "ready") => void;
  onControl: (action: "hold" | "resume") => void;
  onEdit: (input: {
    items: { itemId: string; quantity: number }[];
    additions: { catalogItemId: string; quantity: number }[];
    notes: string;
  }) => void;
  onLoadCatalog: () => Promise<MerchantEditableItem[]>;
  onCancel: () => void;
  onToggle: () => void;
}) {
  const { tokens, styles } = useRetailDashboardTheme();
  const [editing, setEditing] = useState(false);
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [draftNotes, setDraftNotes] = useState("");
  const [availableItems, setAvailableItems] = useState<MerchantEditableItem[]>([]);
  const [draftAdditions, setDraftAdditions] = useState<Record<string, number>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [dialogMessage, setDialogMessage] = useState("");
  const action =
    order.status === "incoming" && !order.isOnHold
      ? "accept"
      : order.status === "preparing"
        ? "ready"
        : null;
  const beginEditing = async () => {
    if (!order.lines.length) {
      setDialogMessage("This order cannot be edited because its item details are unavailable.");
      return;
    }
    setLoadingCatalog(true);
    try {
      const catalog = await onLoadCatalog();
      setAvailableItems(catalog.filter((item) =>
        item.available && !item.hasRequiredOptions,
      ));
    } catch {
      setDialogMessage("Could not load the product catalog. Try again.");
      return;
    } finally {
      setLoadingCatalog(false);
    }
    setDraftQuantities(Object.fromEntries(order.lines.map((line) => [line.id, line.quantity])));
    setDraftAdditions({});
    setDraftNotes(order.notes ?? "");
    setEditing(true);
  };
  const saveEdit = () => {
    onEdit({
      items: order.lines.map((line) => ({
        itemId: line.id,
        quantity: draftQuantities[line.id] ?? line.quantity,
      })),
      additions: Object.entries(draftAdditions).flatMap(([catalogItemId, quantity]) =>
        quantity > 0 ? [{ catalogItemId, quantity }] : [],
      ),
      notes: draftNotes,
    });
    setEditing(false);
  };
  const editedSubtotal =
    order.lines.reduce(
      (sum, line) => sum + line.unitPriceAmd * (
        draftQuantities[line.id] ?? line.quantity
      ),
      0,
    ) +
    availableItems.reduce(
      (sum, item) => sum + item.priceAmd * (draftAdditions[item.id] ?? 0),
      0,
    );
  const originalSubtotal = order.lines.reduce(
    (sum, line) => sum + line.unitPriceAmd * line.quantity,
    0,
  );
  const originalServiceFee = order.receiptLines.find((line) => line.label === "Service fee")?.amountAmd ?? 0;
  const draftServiceFee = originalSubtotal > 0
    ? Math.max(100, Math.round(editedSubtotal * originalServiceFee / originalSubtotal))
    : 0;
  const draftTotal = editedSubtotal +
    order.receiptLines
      .filter((line) => line.label !== "Items" && line.label !== "Service fee")
      .reduce((sum, line) => sum + line.amountAmd, 0) +
    draftServiceFee;
  return (
    <View style={styles.orderCard}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Order ${order.id.slice(-6)} details`}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={styles.orderHeader}
      >
        <View style={styles.orderIcon}>
          <Ionicons name="bag-handle-outline" size={18} color={tokens.colors.blue} />
        </View>
        <View style={styles.orderCopy}>
          <Text style={styles.cardTitle}>
            Order {order.id.slice(-6).toUpperCase()}
          </Text>
          <Text style={styles.muted}>
            {orderStatusLabels[order.status] ?? order.status.replaceAll("_", " ")} ·{" "}
            {new Date(order.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        </View>
        <Text style={styles.orderTotal}>{formatAmd(order.totalAmd)}</Text>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={tokens.colors.muted} />
      </TouchableOpacity>
      {order.isOnHold ? (
        <View style={styles.heldNotice}>
          <Ionicons name="pause-circle-outline" size={16} color={tokens.colors.blue} />
          <Text style={styles.heldNoticeText}>Your organization paused this order.</Text>
        </View>
      ) : null}
      {editing ? (
        <View style={styles.editOrderCard}>
          {order.lines.map((line) => {
            const quantity = draftQuantities[line.id] ?? line.quantity;
            return (
              <View key={line.id} style={styles.editItemRow}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={styles.orderItems}>{line.name}</Text>
                  <Text style={styles.muted}>{formatAmd(line.unitPriceAmd)} each</Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Remove one ${line.name}`}
                  onPress={() => setDraftQuantities((current) => ({
                    ...current,
                    [line.id]: Math.max(0, quantity - 1),
                  }))}
                  style={styles.quantityButton}
                >
                  <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={16} color={tokens.colors.blue} />
                </TouchableOpacity>
                <Text style={styles.orderItems}>{quantity}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Add one ${line.name}`}
                  disabled={quantity >= 99}
                  onPress={() => setDraftQuantities((current) => ({
                    ...current,
                    [line.id]: Math.min(99, quantity + 1),
                  }))}
                  style={styles.quantityButton}
                >
                  <Ionicons name="add" size={16} color={tokens.colors.blue} />
                </TouchableOpacity>
              </View>
            );
          })}
          <Text style={styles.cardTitle}>Add products from your catalog</Text>
          {loadingCatalog ? <ActivityIndicator color={tokens.colors.blue} /> : null}
          {availableItems
            .filter((item) => !order.lines.some((line) => line.catalogItemId === item.id))
            .map((item) => {
              const quantity = draftAdditions[item.id] ?? 0;
              return (
                <View key={item.id} style={styles.editItemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.orderItems}>{item.name}</Text>
                    <Text style={styles.muted}>{formatAmd(item.priceAmd)}</Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Remove one ${item.name}`}
                    disabled={quantity === 0}
                    onPress={() => setDraftAdditions((current) => ({
                      ...current,
                      [item.id]: Math.max(0, quantity - 1),
                    }))}
                    style={styles.quantityButton}
                  >
                    <Ionicons name="remove" size={16} color={tokens.colors.blue} />
                  </TouchableOpacity>
                  <Text style={styles.orderItems}>{quantity}</Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Add one ${item.name}`}
                    disabled={quantity >= 99}
                    onPress={() => setDraftAdditions((current) => ({
                      ...current,
                      [item.id]: Math.min(99, quantity + 1),
                    }))}
                    style={styles.quantityButton}
                  >
                    <Ionicons name="add" size={16} color={tokens.colors.blue} />
                  </TouchableOpacity>
                </View>
              );
            })}
          <TextInput
            accessibilityLabel="Order note"
            maxLength={1000}
            multiline
            onChangeText={setDraftNotes}
            placeholder="Order note"
            placeholderTextColor={tokens.colors.muted}
            style={styles.editNotesInput}
            value={draftNotes}
          />
          <View style={styles.receiptSummary}>
            <Text style={styles.receiptSummaryTitle}>Updated order summary</Text>
            <Text style={styles.receiptSummaryRow}>Items · {formatAmd(editedSubtotal)}</Text>
            <Text style={styles.receiptSummaryRow}>Service fee · {formatAmd(draftServiceFee)}</Text>
            <Text style={styles.receiptSummaryTotal}>New total · {formatAmd(draftTotal)}</Text>
            {draftTotal > order.totalAmd ? (
              <Text style={styles.refundNotice}>
                The customer must approve an increase before this edit can be saved.
              </Text>
            ) : null}
          </View>
          <View style={styles.editActions}>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setEditing(false)}
              style={styles.editCancelButton}
            >
              <Text style={styles.editCancelLabel}>Keep order</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy || draftTotal > order.totalAmd}
              onPress={saveEdit}
              style={[styles.orderAction, (busy || draftTotal > order.totalAmd) && styles.disabled]}
            >
              {busy ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Text style={styles.orderActionLabel}>Save changes</Text>}
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <Text style={styles.orderItems}>{order.itemSummary}</Text>
      )}
      {!editing && order.notes ? <Text style={styles.muted}>Order note: {order.notes}</Text> : null}
      {!editing ? (
        <View style={styles.receiptSummary}>
          <Text style={styles.receiptSummaryTitle}>Order receipt</Text>
          {order.receiptLines.map((line) => (
            <View key={line.label} style={styles.receiptRow}>
              <Text style={styles.muted}>{line.label}</Text>
              <Text style={styles.muted}>{formatAmd(line.amountAmd)}</Text>
            </View>
          ))}
          {order.pendingRefundAmd > 0 ? (
            <Text style={styles.refundNotice}>
              {formatAmd(order.pendingRefundAmd)} card refund is pending provider processing.
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.addressRow}>
        <Ionicons
          name="location-outline"
          size={16}
          color={tokens.colors.muted}
        />
        <Text numberOfLines={2} style={styles.muted}>
          {order.deliveryAddress}
        </Text>
      </View>
      {order.pickupVerificationPayload &&
      (order.status === "preparing" || order.status === "ready") ? (
        <View style={styles.pickupQrCard}>
          <Text style={styles.pickupQrTitle}>Courier pickup QR</Text>
          <Text style={styles.muted}>
            Show this order-specific code to the moped courier at handover.
          </Text>
          <QRCode value={order.pickupVerificationPayload} size={148} />
          <Text selectable style={styles.pickupQrPayload}>
            {order.pickupVerificationPayload}
          </Text>
        </View>
      ) : null}
      {expanded && order.status === "incoming" ? (
        <View style={styles.merchantOrderControls}>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onControl(order.isOnHold ? "resume" : "hold")}
            style={styles.merchantControlButton}
          >
            <Ionicons
              name={order.isOnHold ? "play-circle-outline" : "pause-circle-outline"}
              size={17}
              color={tokens.colors.blue}
            />
            <Text style={styles.merchantControlText}>{order.isOnHold ? "Resume order" : "Pause order"}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {expanded && order.canEdit && !editing ? (
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy || loadingCatalog}
          onPress={() => void beginEditing()}
          style={styles.merchantControlButton}
        >
          <Ionicons name="create-outline" size={17} color={tokens.colors.blue} />
          <Text style={styles.merchantControlText}>Edit order</Text>
        </TouchableOpacity>
      ) : null}
      {expanded && order.canCancel ? (
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={onCancel}
          style={styles.merchantCancelButton}
        >
          <Text style={styles.merchantCancelLabel}>Cancel order</Text>
        </TouchableOpacity>
      ) : null}
      {action && !editing ? (
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onAction(action)}
          style={[styles.orderAction, busy && styles.disabled]}
        >
          {busy ? (
            <ActivityIndicator color={tokens.colors.onPrimary} />
          ) : (
            <Text style={styles.orderActionLabel}>
              {action === "accept" ? "Accept order" : "Mark ready for courier"}
            </Text>
          )}
        </TouchableOpacity>
      ) : null}
      <Dialog
        visible={Boolean(dialogMessage)}
        title="Edit order"
        description={dialogMessage}
        onClose={() => setDialogMessage("")}
      >
        <PrimaryButton label="Okay" onPress={() => setDialogMessage("")} />
      </Dialog>
    </View>
  );
}

function useRetailDashboardTheme() {
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: {
    padding: tokens.spacing.screen,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.md,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.md,
  },
  availabilityCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  availabilityCopy: { flex: 1, gap: tokens.spacing.xs },
  cardTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  muted: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  metrics: { flexDirection: "row", gap: tokens.spacing.md },
  metricCard: {
    flex: 1,
    minHeight: 120,
    justifyContent: "center",
    gap: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  metricIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  metricValue: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  verificationCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  verificationHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
  },
  verifiedLabel: {
    color: tokens.colors.success,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.background,
  },
  badgeApproved: { backgroundColor: tokens.colors.successSoft },
  badgeText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  badgeTextApproved: { color: tokens.colors.success },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
  },
  sectionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  filterList: { gap: tokens.spacing.xs, paddingVertical: tokens.spacing.xxs },
  filterChip: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  filterChipSelected: { backgroundColor: tokens.colors.blue, borderColor: tokens.colors.blue },
  filterLabel: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  filterLabelSelected: { color: tokens.colors.onPrimary },
  orderCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  orderHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  orderIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  orderCopy: { flex: 1, gap: tokens.spacing.xxs },
  orderTotal: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  orderItems: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  heldNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    padding: tokens.spacing.sm,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  heldNoticeText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  merchantOrderControls: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.xs,
  },
  merchantControlButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.blueSoft,
  },
  merchantControlText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  merchantCancelButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.dangerSoft,
  },
  merchantCancelLabel: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  editOrderCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  editItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  quantityButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  editNotesInput: {
    minHeight: 60,
    padding: tokens.spacing.sm,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.input,
    color: tokens.colors.text,
    textAlignVertical: "top",
  },
  editActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  editCancelButton: {
    minHeight: tokens.sizes.touchTarget,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.input,
  },
  editCancelLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  receiptSummary: {
    gap: tokens.spacing.xs,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blueSoft,
  },
  receiptSummaryTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  receiptSummaryRow: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  receiptSummaryTotal: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  receiptRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
  },
  refundNotice: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  pickupQrCard: {
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blueSoft,
  },
  pickupQrTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  pickupQrPayload: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    textAlign: "center",
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  orderAction: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  orderActionLabel: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.6 },
  emptyCard: {
    minHeight: 145,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.xl,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  errorCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.white,
  },
  error: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  retryButton: {
    alignSelf: "flex-start",
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blue,
  },
  retryLabel: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
});
