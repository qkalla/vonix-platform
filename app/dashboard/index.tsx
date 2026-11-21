import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { Theme } from "@/constants/Theme";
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
  ["preparing", "Preparing"],
  ["ready", "Ready"],
  ["picked_up", "Completed"],
] as const;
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
  const [role, setRole] = useState<PartnerRole | null>(null);
  const [dashboard, setDashboard] = useState<RestaurantDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [orderFilter, setOrderFilter] =
    useState<(typeof orderFilters)[number][0]>("all");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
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
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load the shop dashboard.",
      );
    } finally {
      dashboardRequestInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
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
        .catch((cause: unknown) => {
          if (!active) return;
          setError(
            cause instanceof Error
              ? cause.message
              : "Could not refresh the shop dashboard.",
          );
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
    } catch (cause) {
      console.error("Could not update shop availability.", cause);
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update shop availability.",
      );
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
    } catch (cause) {
      console.error("Could not update a shop order.", cause);
      setError(
        cause instanceof Error ? cause.message : "Could not update this order.",
      );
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
    } catch (cause) {
      console.error("Could not change the shop order hold state.", cause);
      setError(cause instanceof Error ? cause.message : "Could not update this order.");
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
    } catch (cause) {
      console.error("Could not edit the shop order.", cause);
      setError(cause instanceof Error ? cause.message : "Could not edit this order.");
    } finally {
      setBusy("");
    }
  };

  const cancelOrder = (order: RestaurantOrder) => {
    Alert.alert(
      "Cancel this order?",
      "The customer and assigned courier will be notified. The canceled order will remain in order history.",
      [
        { text: "Keep order", style: "cancel" },
        {
          text: "Cancel order",
          style: "destructive",
          onPress: () => {
            setBusy(order.id);
            setError("");
            void cancelRestaurantOrder(order.id)
              .then(async () => {
                setExpandedOrderId(null);
                setDashboard(await fetchRestaurantDashboard());
              })
              .catch((cause: unknown) => {
                console.error("Merchant could not cancel the order.", cause);
                setError(cause instanceof Error ? cause.message : "Could not cancel this order.");
              })
              .finally(() => setBusy(""));
          },
        },
      ],
    );
  };

  const title =
    role === "grocery_store" ? "Supermarket operations" : "Shop operations";
  const filteredOrders = dashboard?.orders.filter(
    (order) => orderFilter === "all" || order.status === orderFilter,
  ) ?? [];

  const promptPreparationTime = (order: RestaurantOrder) => {
    Alert.alert(
      "Estimated preparation time",
      "Choose how long your team needs to prepare this order.",
      [15, 30, 45].map((minutes) => ({
        text: `${minutes} minutes`,
        onPress: () => void updateOrder(order, "accept", minutes),
      })),
    );
  };

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader title={dashboard?.restaurantName ?? title} />
      <BusinessDemoBanner />
      {loading && !dashboard ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Theme.colors.blue} />
          <Text style={styles.muted}>Loading live shop operations…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              onRefresh={() => void refresh()}
              refreshing={refreshing}
              tintColor={Theme.colors.blue}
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
                  thumbColor="#FFFFFF"
                  trackColor={{
                    false: Theme.colors.border,
                    true: Theme.colors.success,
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
                  color={Theme.colors.success}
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
                    color={Theme.colors.success}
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
  const approved = status === "APPROVED";
  return (
    <View style={[styles.badge, approved && styles.badgeApproved]}>
      <Ionicons
        name={approved ? "checkmark-circle" : "time-outline"}
        size={14}
        color={approved ? Theme.colors.success : Theme.colors.muted}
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
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Ionicons name={icon} size={19} color={Theme.colors.blue} />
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
  const [editing, setEditing] = useState(false);
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [draftNotes, setDraftNotes] = useState("");
  const [availableItems, setAvailableItems] = useState<MerchantEditableItem[]>([]);
  const [draftAdditions, setDraftAdditions] = useState<Record<string, number>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const action =
    order.status === "incoming" && !order.isOnHold
      ? "accept"
      : order.status === "preparing"
        ? "ready"
        : null;
  const beginEditing = async () => {
    if (!order.lines.length) {
      Alert.alert("Edit order", "This order cannot be edited because its item details are unavailable.");
      return;
    }
    setLoadingCatalog(true);
    try {
      const catalog = await onLoadCatalog();
      setAvailableItems(catalog.filter((item) =>
        item.available && !item.hasRequiredOptions,
      ));
    } catch (cause) {
      console.error("Could not load catalog for shop order editing.", cause);
      Alert.alert("Edit order", cause instanceof Error ? cause.message : "Could not load the product catalog.");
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
          <Ionicons name="bag-handle-outline" size={18} color={Theme.colors.blue} />
        </View>
        <View style={styles.orderCopy}>
          <Text style={styles.cardTitle}>
            Order {order.id.slice(-6).toUpperCase()}
          </Text>
          <Text style={styles.muted}>
            {order.status.replaceAll("_", " ")} ·{" "}
            {new Date(order.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        </View>
        <Text style={styles.orderTotal}>{formatAmd(order.totalAmd)}</Text>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={Theme.colors.muted} />
      </TouchableOpacity>
      {order.isOnHold ? (
        <View style={styles.heldNotice}>
          <Ionicons name="pause-circle-outline" size={16} color={Theme.colors.blue} />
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
                  <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={16} color={Theme.colors.blue} />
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
                  <Ionicons name="add" size={16} color={Theme.colors.blue} />
                </TouchableOpacity>
              </View>
            );
          })}
          <Text style={styles.cardTitle}>Add products from your catalog</Text>
          {loadingCatalog ? <ActivityIndicator color={Theme.colors.blue} /> : null}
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
                    <Ionicons name="remove" size={16} color={Theme.colors.blue} />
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
                    <Ionicons name="add" size={16} color={Theme.colors.blue} />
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
            placeholderTextColor={Theme.colors.muted}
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
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.orderActionLabel}>Save changes</Text>}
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
          color={Theme.colors.muted}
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
              color={Theme.colors.blue}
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
          <Ionicons name="create-outline" size={17} color={Theme.colors.blue} />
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
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.orderActionLabel}>
              {action === "accept" ? "Accept order" : "Mark ready for pickup"}
            </Text>
          )}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { padding: 18, paddingBottom: 34, gap: 14 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  availabilityCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: Theme.colors.white,
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
  },
  availabilityCopy: { flex: 1, gap: 5 },
  cardTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  muted: { color: Theme.colors.muted, fontSize: 12, lineHeight: 18 },
  metrics: { flexDirection: "row", gap: 12 },
  metricCard: {
    flex: 1,
    minHeight: 125,
    justifyContent: "center",
    gap: 7,
    padding: 14,
    borderRadius: 17,
    backgroundColor: Theme.colors.white,
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
  },
  metricIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.blueSoft,
  },
  metricValue: { color: Theme.colors.text, fontSize: 19, fontWeight: "900" },
  verificationCard: {
    gap: 12,
    padding: 15,
    borderRadius: 17,
    backgroundColor: Theme.colors.white,
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
  },
  verificationHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  verifiedLabel: {
    color: Theme.colors.success,
    fontSize: 10,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 9,
    borderRadius: 11,
    backgroundColor: Theme.colors.background,
  },
  badgeApproved: { backgroundColor: Theme.colors.successSoft },
  badgeText: { color: Theme.colors.muted, fontSize: 10, fontWeight: "700" },
  badgeTextApproved: { color: Theme.colors.success },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
  },
  sectionTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "900" },
  filterList: { gap: 8, paddingVertical: 2 },
  filterChip: {
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderRadius: 18,
    backgroundColor: Theme.colors.white,
    borderWidth: 1,
    borderColor: Theme.colors.border,
  },
  filterChipSelected: { backgroundColor: Theme.colors.blue, borderColor: Theme.colors.blue },
  filterLabel: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  filterLabelSelected: { color: "#FFFFFF" },
  orderCard: {
    gap: 12,
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
    backgroundColor: Theme.colors.white,
  },
  orderHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  orderIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blueSoft,
  },
  orderCopy: { flex: 1, gap: 3 },
  orderTotal: { color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  orderItems: { color: Theme.colors.text, fontSize: 13, lineHeight: 19 },
  heldNotice: { flexDirection: "row", alignItems: "center", gap: 7, padding: 10, borderRadius: 12, backgroundColor: Theme.colors.blueSoft },
  heldNoticeText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "700" },
  merchantOrderControls: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  merchantControlButton: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.blueSoft },
  merchantControlText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "800" },
  merchantCancelButton: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: 1, borderColor: Theme.colors.danger, backgroundColor: "rgba(185,28,28,0.06)" },
  merchantCancelLabel: { color: Theme.colors.danger, fontSize: 12, fontWeight: "800" },
  editOrderCard: { gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.background },
  editItemRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  quantityButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  editNotesInput: { minHeight: 60, padding: 10, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, color: Theme.colors.text, textAlignVertical: "top" },
  editActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  editCancelButton: { minHeight: 44, flex: 1, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 13 },
  editCancelLabel: { color: Theme.colors.muted, fontSize: 12, fontWeight: "800" },
  receiptSummary: { gap: 7, padding: 12, borderRadius: 14, backgroundColor: Theme.colors.blueSoft },
  receiptSummaryTitle: { color: Theme.colors.text, fontSize: 12, fontWeight: "900" },
  receiptSummaryRow: { color: Theme.colors.muted, fontSize: 11 },
  receiptSummaryTotal: { color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  refundNotice: { color: "#2563EB", fontSize: 11, lineHeight: 16 },
  pickupQrCard: {
    alignItems: "center",
    gap: 9,
    padding: 14,
    borderRadius: 16,
    backgroundColor: Theme.colors.blueSoft,
  },
  pickupQrTitle: { color: Theme.colors.text, fontSize: 14, fontWeight: "800" },
  pickupQrPayload: { color: Theme.colors.muted, fontSize: 10, textAlign: "center" },
  addressRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  orderAction: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.blue,
  },
  orderActionLabel: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  disabled: { opacity: 0.6 },
  emptyCard: {
    minHeight: 145,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 20,
    borderRadius: 18,
    backgroundColor: Theme.colors.white,
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
  },
  errorCard: {
    gap: 12,
    padding: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.danger,
    backgroundColor: Theme.colors.white,
  },
  error: { color: Theme.colors.danger, fontSize: 12, lineHeight: 18 },
  retryButton: {
    alignSelf: "flex-start",
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 11,
    backgroundColor: Theme.colors.blue,
  },
  retryLabel: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
});
