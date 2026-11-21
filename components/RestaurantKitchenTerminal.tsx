import { Ionicons } from "@expo/vector-icons";
import { setAudioModeAsync } from "expo-audio";
import { useRouter } from "expo-router";
import QRCode from "react-native-qrcode-svg";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { Marker } from "@maplibre/maplibre-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { ScreenHeader } from "@/components/ScreenHeader";
import { VonixMap } from "@/components/map/VonixMap";
import { Theme } from "@/constants/Theme";
import {
  fetchKitchenDashboard,
  cancelRestaurantOrder,
  controlRestaurantOrder,
  RestaurantServiceError,
  editRestaurantOrder,
  markRestaurantItemOutOfStock,
  fetchRestaurantMenu,
  setRestaurantOnline,
  updateRestaurantOrder,
  verifyCourierHandover,
  type KitchenDashboard,
  type KitchenOrder,
  type MenuItem,
} from "@/services/restaurant";
import { clearPartnerSession } from "@/services/partnerOnboarding";
import { subscribeToOrderStatus } from "@/services/trackingSocket";
import { useMerchantOrderEvents } from "@/hooks/useMerchantOrderEvents";
import { useAppTheme } from "@/services/theme";
import { playVonixOrderChime } from "@/services/orderChime";

const RESTAURANT_ROLES = ["restaurant"] as const;
const amd = (value: number) => `${new Intl.NumberFormat("hy-AM").format(value)} ֏`;

export function RestaurantKitchenTerminal() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const [dashboard, setDashboard] = useState<KitchenDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState("");
  const pollInProgress = useRef(false);
  const [error, setError] = useState("");
  const [prepMinutes, setPrepMinutes] = useState<Record<string, number>>({});
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [handoverOrder, setHandoverOrder] = useState<string | null>(null);
  const [handoverCode, setHandoverCode] = useState("");
  const previousIncomingIds = useRef<Set<string> | null>(null);

  const playOrderChime = useCallback(() => {
    playVonixOrderChime();
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await fetchKitchenDashboard();
      const incomingIds = new Set(
        data.orders.filter((order) => order.status === "incoming").map((order) => order.id),
      );
      const previous = previousIncomingIds.current;
      if (previous && [...incomingIds].some((id) => !previous.has(id))) {
        void playOrderChime();
      }
      previousIncomingIds.current = incomingIds;
      setDashboard(data);
      setError("");
    } catch (cause) {
      console.error("Could not load restaurant kitchen orders.", cause);
      setError(cause instanceof Error ? cause.message : "Could not load the kitchen terminal.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [playOrderChime]);

  useEffect(() => {
    let active = true;
    void setAudioModeAsync({ playsInSilentMode: true }).catch((cause: unknown) => {
      console.error("Could not configure restaurant order audio.", cause);
    });
    const poll = async () => {
      if (pollInProgress.current) return;
      pollInProgress.current = true;
      try {
        const data = await fetchKitchenDashboard();
        if (!active) return;
        const incomingIds = new Set(
          data.orders.filter((order) => order.status === "incoming").map((order) => order.id),
        );
        const previous = previousIncomingIds.current;
        if (previous && [...incomingIds].some((id) => !previous.has(id))) {
          void playOrderChime();
        }
        previousIncomingIds.current = incomingIds;
        setDashboard(data);
        setError("");
      } catch (cause) {
        if (!active) return;
        console.error("Restaurant kitchen polling failed.", cause);
        setError(cause instanceof Error ? cause.message : "Could not refresh kitchen orders.");
      } finally {
        pollInProgress.current = false;
        if (active) setLoading(false);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [playOrderChime]);

  useMerchantOrderEvents(() => {
    void load(true);
  });

  useEffect(() => {
    if (!dashboard?.orders.length) return;
    const unsubscribe = dashboard.orders.map((order) =>
      subscribeToOrderStatus(order.id, (event) => {
        if (event.isOnHold || event.status === "CANCELLED") {
          void playOrderChime();
        }
        void load(true);
      }),
    );
    return () => unsubscribe.forEach((stop) => stop());
  }, [dashboard?.orders, load, playOrderChime]);

  const changeAvailability = async (online: boolean) => {
    try {
      const actual = await setRestaurantOnline(online);
      setDashboard((current) => current ? { ...current, online: actual } : current);
      setError("");
    } catch (cause) {
      console.error("Restaurant availability update failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not change order availability.");
    }
  };

  const advanceOrder = async (
    order: KitchenOrder,
    action: "accept" | "preparing" | "ready" | "dispatch",
  ) => {
    setBusyOrderId(order.id);
    setError("");
    try {
      const updated = await updateRestaurantOrder(
        order.id,
        action,
        action === "accept" ? prepMinutes[order.id] ?? 15 : undefined,
      );
      setDashboard((current) => current
        ? { ...current, orders: current.orders.map((item) => item.id === updated.id ? updated : item) }
        : current);
    } catch (cause) {
      if (cause instanceof RestaurantServiceError && cause.statusCode === 409) {
        await load(true);
      } else {
        console.error("Could not update restaurant order status.", cause);
        setError(cause instanceof Error ? cause.message : "Could not update this order.");
      }
    } finally {
      setBusyOrderId("");
    }
  };

  const controlOrder = async (order: KitchenOrder, action: "hold" | "resume") => {
    setBusyOrderId(order.id);
    setError("");
    try {
      const updated = await controlRestaurantOrder(order.id, action);
      setDashboard((current) => current
        ? { ...current, orders: current.orders.map((item) => item.id === updated.id ? updated : item) }
        : current);
    } catch (cause) {
      if (cause instanceof RestaurantServiceError && cause.statusCode === 409) {
        await load(true);
      } else {
        console.error("Could not change the merchant order hold state.", cause);
        setError(cause instanceof Error ? cause.message : "Could not update this order.");
      }
    } finally {
      setBusyOrderId("");
    }
  };

  const editOrder = async (
    order: KitchenOrder,
    input: {
      items: { itemId: string; quantity: number }[];
      additions: { catalogItemId: string; quantity: number }[];
      notes: string;
    },
  ) => {
    setBusyOrderId(order.id);
    setError("");
    try {
      const updated = await editRestaurantOrder(order.id, input);
      setDashboard((current) => current
        ? { ...current, orders: current.orders.map((item) => item.id === updated.id ? updated : item) }
        : current);
    } catch (cause) {
      if (cause instanceof RestaurantServiceError && cause.statusCode === 409) {
        await load(true);
      } else {
        console.error("Could not edit the merchant order.", cause);
        setError(cause instanceof Error ? cause.message : "Could not edit this order.");
      }
    } finally {
      setBusyOrderId("");
    }
  };

  const markItemOutOfStock = async (order: KitchenOrder, itemId: string) => {
    setBusyOrderId(order.id);
    setError("");
    try {
      const adjustment = await markRestaurantItemOutOfStock(order.id, itemId);
      await load(true);
      if (adjustment.refundStatus === "PENDING_PROVIDER") {
        Alert.alert(
          "Partial refund queued",
          `${amd(adjustment.refundAmd)} requires the configured payment provider to process the refund.`,
        );
      }
    } catch (cause) {
      if (cause instanceof RestaurantServiceError && cause.statusCode === 409) {
        await load(true);
      } else {
        console.error("Could not mark the restaurant item out of stock.", cause);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not update this order item.",
        );
      }
    } finally {
      setBusyOrderId("");
    }
  };

  const cancelOrder = (order: KitchenOrder) => {
    Alert.alert(
      "Cancel this order?",
      "The customer and assigned courier will be notified. This cannot be undone.",
      [
        { text: "Keep order", style: "cancel" },
        {
          text: "Cancel order",
          style: "destructive",
          onPress: () => {
            setBusyOrderId(order.id);
            setError("");
            void cancelRestaurantOrder(order.id)
              .then(() => {
                setDashboard((current) => current
                  ? {
                      ...current,
                      orders: current.orders.filter((item) => item.id !== order.id),
                    }
                  : current);
              })
              .catch((cause: unknown) => {
                console.error("Merchant could not cancel the order.", cause);
                setError(
                  cause instanceof Error
                    ? cause.message
                    : "Could not cancel this order.",
                );
              })
              .finally(() => setBusyOrderId(""));
          },
        },
      ],
    );
  };

  const handover = async () => {
    if (!handoverOrder) return;
    setBusyOrderId(handoverOrder);
    setError("");
    try {
      const updated = await verifyCourierHandover(handoverOrder, handoverCode);
      setDashboard((current) => current
        ? { ...current, orders: current.orders.map((item) => item.id === updated.id ? updated : item) }
        : current);
      setHandoverOrder(null);
      setHandoverCode("");
    } catch (cause) {
      console.error("Courier handover verification failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not verify the courier handover.");
    } finally {
      setBusyOrderId("");
    }
  };

  const signOut = async () => {
    try {
      await clearPartnerSession();
      router.replace("/driver");
    } catch (cause) {
      console.error("Restaurant sign-out failed.", cause);
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  };

  return (
    <PartnerAccessGate allowedRoles={RESTAURANT_ROLES}>
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <ScreenHeader
          title={dashboard?.restaurantName ?? "Kitchen terminal"}
          right={
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              onPress={() => void signOut()}
              style={styles.iconButton}
            >
              <Ionicons name="log-out-outline" size={20} color={Theme.colors.text} />
            </TouchableOpacity>
          }
        />
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="large" color="#00A8FF" />
            </View>
          ) : null}
          {dashboard ? (
            <>
              <View style={styles.availability}>
                <View style={styles.copy}>
                  <Text style={styles.title}>{dashboard.online ? "Kitchen is open" : "Kitchen is paused"}</Text>
                  <Text style={styles.muted}>
                    {dashboard.online ? "New Vonix orders are enabled." : "You will not receive new orders."}
                  </Text>
                </View>
                <Switch
                  value={dashboard.online}
                  onValueChange={(value) => void changeAvailability(value)}
                  trackColor={{ false: "#3A3A3A", true: "#00A8FF" }}
                  accessibilityLabel="Accept restaurant orders"
                />
              </View>
              <View style={styles.metrics}>
                <Metric label="TODAY'S SALES" value={amd(dashboard.earningsTodayAmd)} />
                <Metric label="ORDERS TODAY" value={String(dashboard.ordersToday)} />
              </View>
              <View style={styles.toolbar}>
                <Text style={styles.sectionTitle}>Kitchen queue</Text>
                <View style={styles.toolbarActions}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => router.push("/restaurant/business-onboarding")}
                    style={styles.menuButton}
                  >
                    <Ionicons name="document-text-outline" size={16} color="#00A8FF" />
                    <Text style={styles.menuButtonText}>Business</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => router.push("/restaurant-manager")}
                    style={styles.menuButton}
                  >
                    <Ionicons name="restaurant-outline" size={16} color="#00A8FF" />
                    <Text style={styles.menuButtonText}>Menu</Text>
                  </TouchableOpacity>
                </View>
              </View>
              {dashboard.orders.length === 0 ? (
                <View style={styles.empty}>
                  <Ionicons name="receipt-outline" size={28} color="#8491A2" />
                  <Text style={styles.title}>No orders in the kitchen queue</Text>
                  <Text style={styles.muted}>Incoming orders appear here while your restaurant is open.</Text>
                </View>
              ) : dashboard.orders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  expanded={expandedOrderId === order.id}
                  onToggle={() => setExpandedOrderId((current) => current === order.id ? null : order.id)}
                  onLoadCatalog={async () => {
                    const sections = await fetchRestaurantMenu();
                    return sections.flatMap((section) => section.items);
                  }}
                  prepMinutes={prepMinutes[order.id] ?? 15}
                  busy={busyOrderId === order.id}
                  onPrepMinutes={(minutes) => setPrepMinutes((current) => ({ ...current, [order.id]: minutes }))}
                  onAdvance={(action) => void advanceOrder(order, action)}
                  onControl={(action) => void controlOrder(order, action)}
                  onEdit={(input) => void editOrder(order, input)}
                  onCancel={() => cancelOrder(order)}
                  onOutOfStock={(itemId) => void markItemOutOfStock(order, itemId)}
                  onHandover={() => {
                    setHandoverOrder(order.id);
                    setHandoverCode("");
                  }}
                  darkMode={darkMode}
                />
              ))}
            </>
          ) : !loading ? (
            <View style={styles.empty}>
              <Ionicons name="cloud-offline-outline" size={28} color={Theme.colors.danger} />
              <Text style={styles.title}>Kitchen service unavailable</Text>
              <Text accessibilityRole="alert" style={styles.muted}>{error}</Text>
              <PrimaryButton label="Retry" busy={false} onPress={() => void load()} />
            </View>
          ) : null}
          {error && dashboard ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </ScrollView>
        {handoverOrder ? (
          <View style={styles.modalOverlay}>
            <View style={styles.handoverModal}>
              <Text style={styles.title}>Verify courier pickup</Text>
              <Text style={styles.muted}>Enter the four-digit code shown by the courier. The server verifies it before handover.</Text>
              <TextInput
                accessibilityLabel="Four digit courier handover code"
                keyboardType="number-pad"
                maxLength={4}
                onChangeText={setHandoverCode}
                placeholder="••••"
                placeholderTextColor="#7D8898"
                style={styles.codeInput}
                value={handoverCode}
              />
              <PrimaryButton
                label="Verify and hand over"
                busy={busyOrderId === handoverOrder}
                onPress={() => void handover()}
              />
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setHandoverOrder(null)}
                style={styles.cancelButton}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </PartnerAccessGate>
  );
}

function OrderCard({
  order,
  expanded,
  onLoadCatalog,
  prepMinutes,
  busy,
  onPrepMinutes,
  onToggle,
  onAdvance,
  onControl,
  onEdit,
  onCancel,
  onOutOfStock,
  onHandover,
  darkMode,
}: {
  order: KitchenOrder;
  expanded: boolean;
  onLoadCatalog: () => Promise<MenuItem[]>;
  prepMinutes: number;
  busy: boolean;
  onPrepMinutes: (minutes: number) => void;
  onToggle: () => void;
  onAdvance: (action: "accept" | "preparing" | "ready" | "dispatch") => void;
  onControl: (action: "hold" | "resume") => void;
  onEdit: (input: {
    items: { itemId: string; quantity: number }[];
    additions: { catalogItemId: string; quantity: number }[];
    notes: string;
  }) => void;
  onCancel: () => void;
  onOutOfStock: (itemId: string) => void;
  onHandover: () => void;
  darkMode: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [draftNotes, setDraftNotes] = useState("");
  const [availableItems, setAvailableItems] = useState<MenuItem[]>([]);
  const [draftAdditions, setDraftAdditions] = useState<Record<string, number>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const title: Record<KitchenOrder["status"], string> = {
    incoming: "New order",
    preparing: "In preparation",
    ready: "Ready for pickup",
    picked_up: "Picked up",
    delivered: "Delivered",
  };
  const beginEditing = async () => {
    const linesWithIds = order.lines.filter((line): line is typeof line & { id: string } => Boolean(line.id));
    if (linesWithIds.length !== order.lines.length || linesWithIds.length === 0) {
      Alert.alert("Edit order", "This order cannot be edited because its item details are unavailable.");
      return;
    }
    setLoadingCatalog(true);
    try {
      const catalog = await onLoadCatalog();
      setAvailableItems(catalog.filter((item) =>
        item.available && item.optionGroups.every((group) => !group.required && group.minSelections === 0),
      ));
    } catch (cause) {
      console.error("Could not load products for merchant order editing.", cause);
      Alert.alert("Edit order", cause instanceof Error ? cause.message : "Could not load the product catalog.");
      return;
    } finally {
      setLoadingCatalog(false);
    }
    setDraftQuantities(Object.fromEntries(linesWithIds.map((line) => [line.id, line.quantity])));
    setDraftAdditions({});
    setDraftNotes(order.notes ?? "");
    setEditing(true);
  };
  const saveEdit = () => {
    const items = order.lines.flatMap((line) =>
      line.id ? [{ itemId: line.id, quantity: draftQuantities[line.id] ?? line.quantity }] : [],
    );
    if (items.length !== order.lines.length) {
      Alert.alert("Edit order", "This order cannot be edited because its item details are unavailable.");
      return;
    }
    onEdit({
      items,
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
        line.id ? draftQuantities[line.id] ?? line.quantity : line.quantity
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
  const draftServiceFee = originalSubtotal > 0
    ? Math.max(
        100,
        Math.round(
          editedSubtotal *
            ((order.receiptLines.find((line) => line.label === "Service fee")?.amountAmd ?? 0) /
              originalSubtotal),
        ),
      )
    : 0;
  const draftTotal = editedSubtotal + (order.receiptLines
    .filter((line) => line.label !== "Items" && line.label !== "Service fee")
    .reduce((sum, line) => sum + line.amountAmd, 0)) + draftServiceFee;

  return (
    <View style={styles.order}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Order ${order.id.slice(-6)} details`}
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={styles.orderHeader}
      >
        <View>
            <Text style={styles.title}>{order.isOnHold ? "Order paused" : title[order.status]}</Text>
          <Text style={styles.muted}>Order {order.id.slice(-6)} · {new Date(order.createdAt).toLocaleTimeString()}</Text>
        </View>
        <Text style={styles.price}>{amd(order.totalAmd)}</Text>
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={Theme.colors.muted} />
      </TouchableOpacity>
      {order.isOnHold ? (
        <View style={[styles.holdNotice, darkMode && styles.holdNoticeDark]}>
          <Ionicons name="pause-circle-outline" size={16} color="#2563EB" />
          <Text style={styles.dispatchNote}>Your organization paused this order. Do not prepare or dispatch it.</Text>
        </View>
      ) : null}
      {editing ? (
        <View style={styles.editOrderCard}>
          <Text style={styles.controlLabel}>Adjust item quantities</Text>
          {order.lines.map((line) => {
            const quantity = line.id ? draftQuantities[line.id] ?? line.quantity : line.quantity;
            return (
              <View key={line.id ?? line.name} style={styles.editItemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lineText}>{line.name}</Text>
                  <Text style={styles.muted}>{amd(line.unitPriceAmd)} each</Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Remove one ${line.name}`}
                  onPress={() => line.id && setDraftQuantities((current) => ({
                    ...current,
                    [line.id!]: Math.max(0, quantity - 1),
                  }))}
                  style={styles.quantityButton}
                >
                  <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={16} color="#00A8FF" />
                </TouchableOpacity>
                <Text style={styles.lineText}>{quantity}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Add one ${line.name}`}
                  disabled={quantity >= 99}
                  onPress={() => line.id && setDraftQuantities((current) => ({
                    ...current,
                    [line.id!]: Math.min(99, quantity + 1),
                  }))}
                  style={styles.quantityButton}
                >
                  <Ionicons name="add" size={16} color="#00A8FF" />
                </TouchableOpacity>
              </View>
            );
          })}
          <Text style={styles.controlLabel}>Add products from your catalog</Text>
          {loadingCatalog ? <ActivityIndicator color="#00A8FF" /> : null}
          {availableItems
            .filter((item) => !order.lines.some((line) => line.catalogItemId === item.id))
            .map((item) => {
              const quantity = draftAdditions[item.id] ?? 0;
              return (
                <View key={item.id} style={styles.editItemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lineText}>{item.name}</Text>
                    <Text style={styles.muted}>{amd(item.priceAmd)}</Text>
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
                    <Ionicons name="remove" size={16} color="#00A8FF" />
                  </TouchableOpacity>
                  <Text style={styles.lineText}>{quantity}</Text>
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
                    <Ionicons name="add" size={16} color="#00A8FF" />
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
            placeholderTextColor="#7D8898"
            style={styles.editNotesInput}
            value={draftNotes}
          />
          <View style={styles.receiptSummary}>
            <Text style={styles.receiptSummaryTitle}>Updated order summary</Text>
            <Text style={styles.receiptSummaryRow}>Items · {amd(editedSubtotal)}</Text>
            <Text style={styles.receiptSummaryRow}>Service fee · {amd(draftServiceFee)}</Text>
            <Text style={styles.receiptSummaryTotal}>New total · {amd(draftTotal)}</Text>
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
              <Text style={styles.editCancelText}>Keep order</Text>
            </TouchableOpacity>
            <PrimaryButton
              label="Save changes"
              busy={busy}
              disabled={draftTotal > order.totalAmd}
              onPress={saveEdit}
            />
          </View>
        </View>
      ) : order.lines.map((line, index) => (
        <View key={`${line.name}-${index}`} style={styles.line}>
          <View style={styles.itemLine}>
            <Text style={[
              styles.lineText,
              line.availability === "OUT_OF_STOCK" && styles.unavailableLine,
            ]}>
              {line.quantity} × {line.name}
            </Text>
            {line.availability === "OUT_OF_STOCK" ? (
              <Text style={styles.unavailableLabel}>OUT OF STOCK</Text>
            ) : line.id &&
              order.status !== "picked_up" &&
              order.status !== "delivered" ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${line.name} out of stock`}
                  disabled={busy || order.isOnHold}
                  onPress={() => onOutOfStock(line.id!)}
                  style={styles.outOfStockButton}
                >
                  <Text style={styles.outOfStockText}>Out of stock</Text>
                </TouchableOpacity>
              ) : null}
          </View>
          {line.options.length ? <Text style={styles.muted}>{line.options.join(" · ")}</Text> : null}
          {line.specialRequest ? <Text style={styles.request}>Note: {line.specialRequest}</Text> : null}
        </View>
      ))}
      {!editing && order.notes ? <Text style={styles.request}>Order note: {order.notes}</Text> : null}
      {!editing ? (
        <View style={styles.receiptSummary}>
          <Text style={styles.receiptSummaryTitle}>Order receipt</Text>
          {order.receiptLines.map((line) => (
            <View key={line.label} style={styles.receiptRow}>
              <Text style={styles.dispatchNote}>{line.label}</Text>
              <Text style={styles.dispatchNote}>{amd(line.amountAmd)}</Text>
            </View>
          ))}
          {order.pendingRefundAmd > 0 ? (
            <Text style={styles.refundNotice}>
              {amd(order.pendingRefundAmd)} card refund is pending payment-provider processing.
            </Text>
          ) : null}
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
              color="#00A8FF"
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
          <Ionicons name="create-outline" size={17} color="#00A8FF" />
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
          <Text style={styles.merchantCancelText}>Cancel order</Text>
        </TouchableOpacity>
      ) : null}
      <View style={styles.addressRow}>
        <Ionicons name="location-outline" size={15} color="#00A8FF" />
        <Text style={styles.muted}>{order.deliveryAddress}</Text>
      </View>
      {order.courierAssigned ? (
        <CourierTracking order={order} darkMode={darkMode} />
      ) : null}
      {order.status === "incoming" && !order.isOnHold ? (
        <>
          <Text style={styles.controlLabel}>Choose preparation time</Text>
          <View style={styles.prepTimes}>
            {[10, 15, 20, 30].map((minutes) => (
              <TouchableOpacity
                key={minutes}
                accessibilityRole="radio"
                accessibilityState={{ selected: prepMinutes === minutes }}
                onPress={() => onPrepMinutes(minutes)}
                style={[styles.prepChoice, prepMinutes === minutes && styles.prepActive]}
              >
                <Text style={[styles.prepText, prepMinutes === minutes && styles.prepTextActive]}>{minutes} min</Text>
              </TouchableOpacity>
            ))}
          </View>
          <PrimaryButton label="Accept order" busy={busy} onPress={() => onAdvance("accept")} />
        </>
      ) : null}
      {order.status === "preparing" && !order.isOnHold ? (
        <>
          {order.pickupVerificationPayload ? (
            <PickupQrCard payload={order.pickupVerificationPayload} />
          ) : null}
          {order.courierAssigned ? (
            <Text style={styles.dispatchNote}>
              A courier has accepted this order. Live tracking is shown above; only one courier can handle an order at a time.
            </Text>
          ) : order.dispatchScheduledAt ? (
            <Text style={styles.dispatchNote}>
              {`Courier search scheduled for ${new Date(order.dispatchScheduledAt).toLocaleTimeString()} (starts automatically then, or immediately if that time has passed).`}
            </Text>
          ) : (
            <Text style={styles.dispatchNote}>
              Courier search starts halfway through the preparation time you selected.
            </Text>
          )}
          {!order.courierAssigned && order.courierDispatchCalls < 2 ? (
            <PrimaryButton
              label={
                order.courierDispatchCalls === 0
                  ? "Call courier now"
                  : "Call courier again (2 of 2)"
              }
              busy={busy}
              onPress={() => onAdvance("dispatch")}
            />
          ) : !order.courierAssigned ? (
            <Text style={styles.dispatchNote}>
              Courier search has reached the two-call limit. Refresh the order or contact support if no courier is available.
            </Text>
          ) : null}
          <PrimaryButton label="Mark ready for pickup" busy={busy} onPress={() => onAdvance("ready")} />
        </>
      ) : null}
      {order.status === "ready" && !order.isOnHold ? (
        <>
          {order.pickupVerificationPayload ? (
            <PickupQrCard payload={order.pickupVerificationPayload} />
          ) : null}
          {order.handoverRequired ? (
            <PrimaryButton label="Verify courier code" busy={busy} onPress={onHandover} />
          ) : null}
        </>
      ) : null}
      {order.status === "picked_up" ? (
        <View style={styles.completedRow}>
          <Ionicons name="checkmark-circle" size={18} color="#00A8FF" />
          <Text style={styles.dispatchNote}>Courier collected this order.</Text>
        </View>
      ) : null}
    </View>
  );
}

function CourierTracking({
  order,
  darkMode,
}: {
  order: KitchenOrder;
  darkMode: boolean;
}) {
  const cameraRef = useRef<CameraRef>(null);
  const [mapReady, setMapReady] = useState(false);
  const courier = order.courierPosition;
  const pickup = order.pickupPosition;
  const hasPickup = pickup !== null;
  const mapCenter = courier && pickup
    ? {
        lat: (courier.latitude + pickup.latitude) / 2,
        lng: (courier.longitude + pickup.longitude) / 2,
      }
    : courier
      ? { lat: courier.latitude, lng: courier.longitude }
      : pickup
        ? { lat: pickup.latitude, lng: pickup.longitude }
        : null;
  const mapCenterLat = mapCenter?.lat;
  const mapCenterLng = mapCenter?.lng;

  useEffect(() => {
    if (!mapReady || mapCenterLat === undefined || mapCenterLng === undefined) return;
    cameraRef.current?.easeTo({
        center: [mapCenterLng, mapCenterLat],
        zoom: hasPickup ? 12.5 : 14,
        duration: 500,
        easing: "ease",
    });
  }, [hasPickup, mapCenterLat, mapCenterLng, mapReady]);

  return (
    <View style={styles.trackingSection}>
      <View style={styles.courierInfo}>
        <Text style={styles.courierTitle}>{order.courierName ?? "Vonix courier"}</Text>
        <Text style={styles.courierEta}>
          {order.courierEtaMinutes === null
            ? courier
              ? "Live location"
              : "Waiting for location"
            : `${Math.ceil(order.courierEtaMinutes)} min away`}
        </Text>
      </View>
      {courier && mapCenter ? (
        <View style={styles.mapFrame}>
          <VonixMap
            cameraRef={cameraRef}
            darkMode={darkMode}
            initialCenter={mapCenter}
            initialZoom={pickup ? 12.5 : 14}
            initialPitch={0}
            onDidFinishRenderingMapFully={() => setMapReady(true)}
            style={StyleSheet.absoluteFill}
          >
            {pickup ? (
              <Marker
                id={`restaurant-${order.id}`}
                lngLat={[pickup.longitude, pickup.latitude]}
                anchor="center"
              >
                <View
                  style={[
                    styles.pickupMapMarker,
                    darkMode && styles.darkMapMarkerOutline,
                  ]}
                >
                  <Ionicons name="restaurant" size={15} color="#FFFFFF" />
                </View>
              </Marker>
            ) : null}
            <Marker
              id={`courier-${order.id}`}
              lngLat={[courier.longitude, courier.latitude]}
              anchor="center"
            >
              <View
                style={[
                  styles.mapMarker,
                  darkMode && styles.darkMapMarkerOutline,
                ]}
              >
                <Ionicons name="bicycle" size={17} color="#FFFFFF" />
              </View>
            </Marker>
          </VonixMap>
        </View>
      ) : (
        <Text style={styles.dispatchNote}>
          Courier accepted the order. The map will appear when their next location update arrives.
        </Text>
      )}
      {courier ? (
        <Text style={styles.locationUpdated}>
          Location updated {new Date(courier.updatedAt).toLocaleTimeString()}
        </Text>
      ) : null}
    </View>
  );
}

function PickupQrCard({ payload }: { payload: string }) {
  return (
    <View style={styles.pickupQrCard}>
      <Text style={styles.pickupQrTitle}>Courier pickup verification</Text>
      <Text style={styles.pickupQrSubtitle}>Show this QR code to your assigned courier. For simulator testing, long-press the code below to copy it.</Text>
      <QRCode value={payload} size={176} />
      <Text selectable style={styles.pickupCodeText}>{payload}</Text>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function PrimaryButton({
  label,
  busy,
  disabled = false,
  onPress,
}: {
  label: string;
  busy: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.82}
      disabled={busy || disabled}
      onPress={onPress}
      style={[styles.primaryButton, disabled && styles.disabledButton]}
    >
      {busy ? <ActivityIndicator color="#071018" /> : <Text style={styles.primaryText}>{label}</Text>}
    </TouchableOpacity>
  );
}

export default function RestaurantKitchenRoute() {
  return <RestaurantKitchenTerminal />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { gap: 14, padding: 16, paddingBottom: 40 },
  loading: { minHeight: 120, alignItems: "center", justifyContent: "center" },
  availability: {
    minHeight: 78, flexDirection: "row", alignItems: "center", padding: 15,
    borderRadius: 22, borderCurve: "continuous", borderWidth: 1, borderColor: Theme.surfaces.glassBorder, backgroundColor: Theme.surfaces.glass, ...Theme.card,
  },
  copy: { flex: 1, gap: 5 },
  title: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  muted: { color: Theme.colors.muted, fontSize: 12, lineHeight: 17 },
  metrics: { flexDirection: "row", gap: 10 },
  metric: { flex: 1, gap: 8, padding: 15, borderRadius: 22, borderCurve: "continuous", backgroundColor: Theme.surfaces.glass, borderWidth: 1, borderColor: Theme.surfaces.glassBorder, ...Theme.card },
  metricLabel: { color: "#8D98A8", fontSize: 9, fontWeight: "800", letterSpacing: 0.8 },
  metricValue: { color: Theme.colors.text, fontSize: 19, fontWeight: "800" },
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 4 },
  toolbarActions: { flexDirection: "row", gap: 7 },
  sectionTitle: { color: Theme.colors.text, fontSize: 20, fontWeight: "800" },
  menuButton: { flexDirection: "row", alignItems: "center", gap: 6, padding: 10, borderRadius: 15, backgroundColor: Theme.colors.blueSoft },
  menuButtonText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "800" },
  empty: { alignItems: "center", gap: 10, padding: 24, borderRadius: 22, backgroundColor: Theme.surfaces.glass, ...Theme.card },
  order: { gap: 12, padding: 15, borderRadius: 22, borderCurve: "continuous", borderWidth: 1, borderColor: Theme.surfaces.glassBorder, backgroundColor: Theme.surfaces.glass, ...Theme.card },
  pickupQrCard: { alignItems: "center", gap: 10, padding: 16, borderRadius: 18, backgroundColor: "#FFFFFF" },
  pickupQrTitle: { color: "#0F172A", fontSize: 16, fontWeight: "800" },
  pickupQrSubtitle: { color: "#475569", fontSize: 12, lineHeight: 17, textAlign: "center" },
  pickupCodeText: { color: "#475569", fontSize: 10, lineHeight: 15, textAlign: "center" },
  orderHeader: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  price: { color: Theme.colors.amber, fontSize: 16, fontWeight: "900" },
  line: { gap: 3, paddingVertical: 3 },
  itemLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  merchantOrderControls: { flexDirection: "row", gap: 10, paddingVertical: 4 },
  merchantControlButton: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.blueSoft },
  merchantControlText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "800" },
  editOrderCard: { gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.background },
  editItemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  quantityButton: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  editNotesInput: { minHeight: 60, padding: 10, borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 12, color: Theme.colors.text, textAlignVertical: "top" },
  editActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  editCancelButton: { minHeight: 48, flex: 1, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 16 },
  editCancelText: { color: Theme.colors.muted, fontSize: 12, fontWeight: "800" },
  receiptSummary: { gap: 7, padding: 12, borderRadius: 14, backgroundColor: Theme.colors.blueSoft },
  receiptSummaryTitle: { color: Theme.colors.text, fontSize: 12, fontWeight: "900" },
  receiptSummaryRow: { color: Theme.colors.muted, fontSize: 11 },
  receiptSummaryTotal: { color: Theme.colors.text, fontSize: 13, fontWeight: "900" },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  refundNotice: { color: "#2563EB", fontSize: 11, lineHeight: 16 },
  lineText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  unavailableLine: { color: "#8491A2", textDecorationLine: "line-through" },
  unavailableLabel: { color: "#F87171", fontSize: 9, fontWeight: "900" },
  outOfStockButton: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 9, borderWidth: 1, borderColor: "#F87171" },
  outOfStockText: { color: "#F87171", fontSize: 9, fontWeight: "800" },
  request: { color: "#F2C46D", fontSize: 11, lineHeight: 16 },
  addressRow: { flexDirection: "row", alignItems: "flex-start", gap: 7, paddingTop: 4 },
  controlLabel: { color: Theme.colors.muted, fontSize: 11, fontWeight: "700" },
  prepTimes: { flexDirection: "row", gap: 7 },
  prepChoice: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 13, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.white },
  prepActive: { backgroundColor: Theme.colors.blueSoft, borderColor: Theme.colors.blue },
  prepText: { color: Theme.colors.muted, fontSize: 11, fontWeight: "700" },
  prepTextActive: { color: "#00A8FF" },
  primaryButton: { minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#00A8FF" },
  disabledButton: { opacity: 0.45 },
  primaryText: { color: "#071018", fontSize: 13, fontWeight: "900" },
  dispatchNote: { color: "#9BA8B8", fontSize: 11, lineHeight: 17 },
  holdNotice: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, borderRadius: 10, backgroundColor: "#EFF6FF" },
  holdNoticeDark: { backgroundColor: "#17243A" },
  trackingSection: { gap: 8 },
  courierInfo: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  courierTitle: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  courierEta: { color: "#00A8FF", fontSize: 12, fontWeight: "800" },
  locationUpdated: { color: "#9BA8B8", fontSize: 10 },
  mapFrame: { height: 185, overflow: "hidden", borderRadius: 22, borderWidth: 1, borderColor: "#292929" },
  mapMarker: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: "#00A8FF", borderWidth: 2, borderColor: "#FFFFFF" },
  pickupMapMarker: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#2563EB", borderWidth: 2, borderColor: "#FFFFFF" },
  darkMapMarkerOutline: { borderColor: "#2A3242" },
  completedRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  merchantCancelButton: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#7F1D1D",
    backgroundColor: "rgba(127,29,29,0.12)",
  },
  merchantCancelText: { color: "#FCA5A5", fontSize: 12, fontWeight: "800" },
  error: { color: Theme.colors.danger, fontSize: 12, lineHeight: 18 },
  iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 15, borderWidth: 1, borderColor: "#333333" },
  modalOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 22, backgroundColor: "rgba(15,23,42,0.14)" },
  handoverModal: { width: "100%", gap: 13, padding: 20, borderRadius: 22, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.surfaces.elevated },
  codeInput: { height: 54, borderRadius: 15, borderWidth: 1, borderColor: Theme.colors.border, backgroundColor: Theme.colors.background, color: Theme.colors.text, textAlign: "center", fontSize: 22, letterSpacing: 8 },
  cancelButton: { minHeight: 42, alignItems: "center", justifyContent: "center" },
  cancelText: { color: Theme.colors.muted, fontSize: 12, fontWeight: "700" },
});
