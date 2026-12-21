import { useRouter } from "expo-router";
import {
  AppText as Text,
  DangerButton,
  Dialog,
  PrimaryButton as SharedPrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { setAudioModeAsync } from "expo-audio";
import QRCode from "react-native-qrcode-svg";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { Marker } from "@maplibre/maplibre-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { PartnerDashboardLinks } from "@/components/PartnerDashboardLinks";
import { ScreenHeader } from "@/components/ScreenHeader";
import { VonixMap } from "@/components/map/VonixMap";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [dashboard, setDashboard] = useState<KitchenDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState("");
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const orderMutationInFlight = useRef(false);
  const availabilityInFlight = useRef(false);
  const [dialog, setDialog] = useState<{
    title: string;
    description: string;
    confirmLabel?: string;
    onConfirm?: () => void;
  } | null>(null);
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
      setError("Could not load orders. Please try again.");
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
        setError("Could not refresh orders. Please try again.");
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
    if (availabilityInFlight.current) return;
    availabilityInFlight.current = true;
    setAvailabilityBusy(true);
    try {
      const actual = await setRestaurantOnline(online);
      setDashboard((current) => current ? { ...current, online: actual } : current);
      setError("");
    } catch (cause) {
      console.error("Restaurant availability update failed.", cause);
      setError("Could not change order availability. Please try again.");
    } finally {
      availabilityInFlight.current = false;
      setAvailabilityBusy(false);
    }
  };

  const advanceOrder = async (
    order: KitchenOrder,
    action: "accept" | "preparing" | "ready" | "dispatch",
  ) => {
    if (orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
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
        setError("Could not update this order. Please try again.");
      }
    } finally {
      orderMutationInFlight.current = false;
      setBusyOrderId("");
    }
  };

  const controlOrder = async (order: KitchenOrder, action: "hold" | "resume") => {
    if (orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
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
        setError("Could not update this order. Please try again.");
      }
    } finally {
      orderMutationInFlight.current = false;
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
    if (orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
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
        setError("Could not edit this order. Please try again.");
      }
    } finally {
      orderMutationInFlight.current = false;
      setBusyOrderId("");
    }
  };

  const markItemOutOfStock = async (order: KitchenOrder, itemId: string) => {
    if (orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
    setBusyOrderId(order.id);
    setError("");
    try {
      const adjustment = await markRestaurantItemOutOfStock(order.id, itemId);
      await load(true);
      if (adjustment.refundStatus === "PENDING_PROVIDER") {
        setDialog({
          title: "Refund requested",
          description: `A refund of ${amd(adjustment.refundAmd)} has been queued for processing.`,
        });
      }
    } catch (cause) {
      if (cause instanceof RestaurantServiceError && cause.statusCode === 409) {
        await load(true);
      } else {
        console.error("Could not mark the restaurant item out of stock.", cause);
        setError("Could not update this order item. Please try again.");
      }
    } finally {
      orderMutationInFlight.current = false;
      setBusyOrderId("");
    }
  };

  const confirmCancelOrder = async (order: KitchenOrder) => {
    if (orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
    setBusyOrderId(order.id);
    setError("");
    try {
      await cancelRestaurantOrder(order.id);
      setDashboard((current) => current
        ? {
            ...current,
            orders: current.orders.filter((item) => item.id !== order.id),
          }
        : current);
    } catch (cause) {
      console.error("Merchant could not cancel the order.", cause);
      setError("Could not cancel this order. Please try again.");
    } finally {
      orderMutationInFlight.current = false;
      setBusyOrderId("");
    }
  };

  const cancelOrder = (order: KitchenOrder) => {
    setDialog({
      title: "Cancel this order?",
      description: "The customer and assigned courier will be notified. This cannot be undone.",
      confirmLabel: "Cancel order",
      onConfirm: () => {
        setDialog(null);
        void confirmCancelOrder(order);
      },
    });
  };

  const handover = async () => {
    if (!handoverOrder || orderMutationInFlight.current) return;
    orderMutationInFlight.current = true;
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
      setError("Could not verify the courier handover. Check the code and try again.");
    } finally {
      orderMutationInFlight.current = false;
      setBusyOrderId("");
    }
  };

  const signOut = async () => {
    try {
      await clearPartnerSession();
      router.replace("/driver");
    } catch (cause) {
      console.error("Restaurant sign-out failed.", cause);
      setError("Could not sign out. Please try again.");
    }
  };

  return (
    <PartnerAccessGate allowedRoles={RESTAURANT_ROLES}>
      <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
        <ScreenHeader
          title={dashboard?.restaurantName ?? "Kitchen terminal"}
          buttonMode="none"
          right={
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              onPress={() => void signOut()}
              style={styles.iconButton}
            >
              <Ionicons name="log-out-outline" size={20} color={tokens.colors.text} />
            </TouchableOpacity>
          }
        />
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
        >
          {loading ? (
            <View style={styles.loading}>
              <ActivityIndicator size="large" color={tokens.colors.textMuted} />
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
                  disabled={availabilityBusy}
                  trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
                  accessibilityLabel="Accept restaurant orders"
                />
              </View>
              <View style={styles.metrics}>
                <Metric label="TODAY'S SALES" value={amd(dashboard.earningsTodayAmd)} />
                <Metric label="ORDERS TODAY" value={String(dashboard.ordersToday)} />
              </View>
              <PartnerDashboardLinks role="restaurant" />
              <View style={styles.toolbar}>
                <Text style={styles.sectionTitle}>Kitchen queue</Text>
                <View style={styles.toolbarActions}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Open business details"
                    onPress={() => router.push("/dashboard/restaurant/profile")}
                    style={styles.menuButton}
                  >
                    <Ionicons name="document-text-outline" size={16} color={tokens.colors.textMuted} />
                    <Text style={styles.menuButtonText}>Business</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Manage restaurant menu"
                    onPress={() => router.push("/restaurant-manager")}
                    style={styles.menuButton}
                  >
                    <Ionicons name="restaurant-outline" size={16} color={tokens.colors.textMuted} />
                    <Text style={styles.menuButtonText}>Menu</Text>
                  </TouchableOpacity>
                </View>
              </View>
              {dashboard.orders.length === 0 ? (
                <View style={styles.empty}>
                  <Ionicons name="receipt-outline" size={28} color={tokens.colors.textMuted} />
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
                  darkMode={tokens.colors.surface !== "#FFFFFF"}
                />
              ))}
            </>
          ) : !loading ? (
            <View style={styles.empty}>
              <Ionicons name="cloud-offline-outline" size={28} color={tokens.colors.danger} />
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
        <Dialog
          visible={dialog !== null}
          title={dialog?.title ?? ""}
          description={dialog?.description}
          onClose={() => setDialog(null)}
        >
          <View style={{ flexDirection: "row", gap: tokens.spacing.sm, marginTop: tokens.spacing.md }}>
            {dialog?.onConfirm ? (
              <>
                <SecondaryButton
                  label="Keep order"
                  onPress={() => setDialog(null)}
                  style={{ flex: 1 }}
                />
                <DangerButton
                  label={dialog.confirmLabel ?? "Confirm"}
                  onPress={dialog.onConfirm}
                  style={{ flex: 1 }}
                />
              </>
            ) : (
              <SharedPrimaryButton label="Okay" onPress={() => setDialog(null)} />
            )}
          </View>
        </Dialog>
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const themeColors = tokens.colors;
  const [editing, setEditing] = useState(false);
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [draftNotes, setDraftNotes] = useState("");
  const [availableItems, setAvailableItems] = useState<MenuItem[]>([]);
  const [draftAdditions, setDraftAdditions] = useState<Record<string, number>>({});
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [editNotice, setEditNotice] = useState<string | null>(null);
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
      setEditNotice("This order cannot be edited because its item details are unavailable.");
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
      setEditNotice("Could not load the product catalog. Please try again.");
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
      setEditNotice("This order cannot be edited because its item details are unavailable.");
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
        <Ionicons name={expanded ? "chevron-up" : "chevron-down"} size={18} color={themeColors.muted} />
      </TouchableOpacity>
      {order.isOnHold ? (
        <View style={[styles.holdNotice, darkMode && styles.holdNoticeDark]}>
          <Ionicons name="pause-circle-outline" size={16} color={tokens.colors.textMuted} />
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
                  <Ionicons name={quantity <= 1 ? "trash-outline" : "remove"} size={16} color={tokens.colors.textMuted} />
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
                  <Ionicons name="add" size={16} color={tokens.colors.textMuted} />
                </TouchableOpacity>
              </View>
            );
          })}
          <Text style={styles.controlLabel}>Add products from your catalog</Text>
          {loadingCatalog ? <ActivityIndicator color={tokens.colors.textMuted} /> : null}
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
                    <Ionicons name="remove" size={16} color={tokens.colors.textMuted} />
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
<Ionicons name="add" size={16} color={tokens.colors.textMuted} />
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
              color={tokens.colors.textMuted}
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
          <Ionicons name="create-outline" size={17} color={tokens.colors.textMuted} />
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
        <Ionicons name="location-outline" size={15} color={tokens.colors.textMuted} />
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
                accessibilityLabel={`${minutes} minute preparation time`}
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
          <Ionicons name="checkmark-circle" size={18} color={tokens.colors.textMuted} />
          <Text style={styles.dispatchNote}>Courier collected this order.</Text>
        </View>
      ) : null}
      <Dialog
        visible={editNotice !== null}
        title="Edit order"
        description={editNotice ?? undefined}
        onClose={() => setEditNotice(null)}
      >
        <SharedPrimaryButton label="Okay" onPress={() => setEditNotice(null)} />
      </Dialog>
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
                  <Ionicons name="restaurant" size={15} color={tokens.colors.onPrimary} />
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
                <Ionicons name="bicycle" size={17} color={tokens.colors.onPrimary} />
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      activeOpacity={0.82}
      disabled={busy || disabled}
      onPress={onPress}
      style={[styles.primaryButton, disabled && styles.disabledButton]}
    >
      {busy ? <ActivityIndicator color={tokens.colors.onPrimary} /> : <Text style={styles.primaryText}>{label}</Text>}
    </TouchableOpacity>
  );
}

export default function RestaurantKitchenRoute() {
  return <RestaurantKitchenTerminal />;
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { gap: tokens.spacing.md, padding: tokens.spacing.lg, paddingBottom: 40 },
  loading: { minHeight: 120, alignItems: "center", justifyContent: "center" },
  availability: {
    minHeight: 92, flexDirection: "row", alignItems: "center", gap: tokens.spacing.md, padding: tokens.spacing.lg,
    borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface,
  },
  copy: { flex: 1, gap: tokens.spacing.xs },
  title: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, lineHeight: tokens.typography.body.lineHeight, fontWeight: "700" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  metrics: { flexDirection: "row", gap: tokens.spacing.sm },
  metric: { flex: 1, gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.inner, backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border },
  metricLabel: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight, fontWeight: "700", letterSpacing: 0.4 },
  metricValue: { color: tokens.colors.text, fontSize: tokens.typography.cardTitle.fontSize, lineHeight: tokens.typography.cardTitle.lineHeight, fontWeight: "700", fontVariant: ["tabular-nums"] },
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: tokens.spacing.xs },
  toolbarActions: { flexDirection: "row", gap: tokens.spacing.xs },
  sectionTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  menuButton: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md, borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  menuButtonText: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  empty: { alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.xl, borderRadius: tokens.radii.inner, backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border },
  order: { gap: tokens.spacing.md, padding: tokens.spacing.lg, borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  pickupQrCard: { alignItems: "center", gap: tokens.spacing.sm, padding: tokens.spacing.lg, borderRadius: tokens.radii.inner, backgroundColor: tokens.colors.onPrimary },
  pickupQrTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  pickupQrSubtitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, textAlign: "center" },
  pickupCodeText: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight, textAlign: "center" },
  orderHeader: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  price: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  line: { gap: tokens.spacing.xxs, paddingVertical: tokens.spacing.xxs },
  itemLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  merchantOrderControls: { flexDirection: "row", gap: 10, paddingVertical: 4 },
  merchantControlButton: { minHeight: tokens.sizes.touchTarget, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  merchantControlText: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  editOrderCard: { gap: tokens.spacing.sm, padding: tokens.spacing.md, borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.background },
  editItemRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  quantityButton: { width: tokens.sizes.touchTarget, height: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  editNotesInput: { minHeight: 60, padding: 10, borderWidth: 1, borderColor: tokens.colors.border, borderRadius: tokens.radii.small, color: tokens.colors.text, textAlignVertical: "top" },
  editActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  editCancelButton: { minHeight: tokens.sizes.touchTarget, flex: 1, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: tokens.colors.border, borderRadius: tokens.radii.small },
  editCancelText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  receiptSummary: { gap: tokens.spacing.xs, padding: tokens.spacing.md, borderRadius: tokens.radii.small, backgroundColor: tokens.colors.background, borderWidth: 1, borderColor: tokens.colors.border },
  receiptSummaryTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  receiptSummaryRow: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  receiptSummaryTotal: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  receiptRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  refundNotice: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  lineText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight, fontWeight: "600" },
  unavailableLine: { color: tokens.colors.muted, textDecorationLine: "line-through" },
  unavailableLabel: { color: tokens.colors.danger, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "700" },
  outOfStockButton: { minHeight: tokens.sizes.touchTarget, justifyContent: "center", paddingHorizontal: 10, borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.danger },
  outOfStockText: { color: tokens.colors.danger, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "700" },
  request: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  addressRow: { flexDirection: "row", alignItems: "flex-start", gap: 7, paddingTop: 4 },
  controlLabel: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  prepTimes: { flexDirection: "row", gap: 7 },
  prepChoice: { flex: 1, minHeight: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  prepActive: { backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.monochrome },
  prepText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  prepTextActive: { color: tokens.colors.textMuted },
  primaryButton: { minHeight: 52, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.button, backgroundColor: tokens.colors.monochrome },
  disabledButton: { opacity: 0.45 },
  primaryText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  dispatchNote: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  holdNotice: { flexDirection: "row", alignItems: "center", gap: 8, padding: tokens.spacing.sm, borderRadius: tokens.radii.small, backgroundColor: tokens.colors.surfaceMuted },
  holdNoticeDark: { backgroundColor: tokens.colors.surfaceMuted },
  trackingSection: { gap: tokens.spacing.sm },
  courierInfo: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  courierTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  courierEta: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  locationUpdated: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  mapFrame: { height: 185, overflow: "hidden", borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border },
  mapMarker: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: tokens.colors.monochrome, borderWidth: 2, borderColor: tokens.colors.onPrimary },
  pickupMapMarker: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: tokens.colors.monochrome, borderWidth: 2, borderColor: tokens.colors.onPrimary },
  darkMapMarkerOutline: { borderColor: tokens.colors.border },
  completedRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  merchantCancelButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.small,
    borderWidth: 1,
    borderColor: tokens.colors.danger,
    backgroundColor: tokens.colors.danger,
  },
  merchantCancelText: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
  error: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  iconButton: { width: tokens.sizes.touchTarget, height: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center", borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border },
  modalOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", padding: 22, backgroundColor: tokens.colors.muted },
  handoverModal: { width: "100%", gap: tokens.spacing.md, padding: tokens.spacing.lg, borderRadius: tokens.radii.inner, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.surface },
  codeInput: { height: 54, borderRadius: tokens.radii.small, borderWidth: 1, borderColor: tokens.colors.border, backgroundColor: tokens.colors.background, color: tokens.colors.text, textAlign: "center", fontSize: 22, letterSpacing: 8 },
  cancelButton: { minHeight: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center" },
  cancelText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "700" },
});
