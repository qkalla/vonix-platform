import {
  AppText as Text,
  BottomSheet,
  Divider,
  PrimaryButton,
  SecondaryButton,
} from "@/components/ui";
import { MonogramTile } from "@/components/commerce/StoreMedia";
import { formatAmd } from "@/services/orderTotals";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useTokens } from "@/components/ui/useTokens";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { LiveOrderTimeline } from "@/components/LiveOrderTimeline";
import { OrderAgainShelf } from "@/components/OrderAgainShelf";
import { useDispatch, useSelector } from "react-redux";
import {
  mergeStoredTripHistory,
  requestStatusChanged,
  resetBooking,
  selectBooking,
  selectService,
  selectTripHistory,
  selectOrigin,
  selectDestination,
  selectQuote,
} from "@/store/vonixSlices";
import type { RequestStatus, ServiceType } from "@/type";
import { useLanguage } from "@/services/language";
import {
  fetchServerTripHistory,
  fetchUnifiedOrderHistory,
  type UnifiedHistoryEntry,
} from "@/services/orderHistory";
import {
  foodOrderStatusFromApi,
  foodOrderStatusTranslationKey,
  getCustomerFoodOrderHistory,
  type FoodOrder,
  type FoodOrderStatus,
  type FoodStoreCategory,
} from "@/services/foodOrders";
import { TapScale } from "@/components/ui/VonixMotion";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { useAuthState } from "@/services/authState";
import { requireSignIn } from "@/services/authGuard";
import { OfflineNotice, ScreenState } from "@/components/ui/kit";
import {
  cancelBooking,
  cancelCustomerOrder,
  fetchOrderStatus,
  getCustomerOrders,
  isActiveCustomerOrder,
  isTerminalOrderStatus,
  type CustomerOrderSummary,
} from "@/services/vonixApi";

const serviceKey: Record<ServiceType, string> = {
  taxi: "service.start",
  moped: "service.moped",
  cargo: "service.cargo",
};

const ACTIVE_RIDE_STATUSES: readonly RequestStatus[] = [
  "matching",
  "driver_assigned",
  "en_route",
  "in_progress",
];

const ACTIVE_FOOD_ORDER_STATUSES = new Set<FoodOrderStatus>([
  "placed",
  "confirmed",
  "preparing",
  "picked_up",
  "delivering",
]);

// Store orders render through the dedicated food-order cards; the unified
// orders endpoint would otherwise duplicate them in the Active tab.
const STORE_ORDER_TYPES = new Set([
  "FOOD_DELIVERY",
  "GROCERY_PICKUP",
  "PHARMA_PRESCRIPTION",
]);

const storeCategoryIcon = (
  category: string | null,
): React.ComponentProps<typeof Ionicons>["name"] => {
  switch (category) {
    case "restaurant":
      return "restaurant-outline";
    case "grocery":
      return "basket-outline";
    case "pharmacy":
      return "medkit-outline";
    case "beauty":
      return "sparkles-outline";
    case "shop":
      return "bag-outline";
    default:
      return "storefront-outline";
  }
};

export default function Activity() {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const { state: connectionState, retry } = useConnectivity();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const booking = useSelector(selectBooking);
  const service = useSelector(selectService);
  const history = useSelector(selectTripHistory);
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const quote = useSelector(selectQuote);
  const [serverHistory, setServerHistory] = useState<UnifiedHistoryEntry[]>([]);
  const [foodOrderHistory, setFoodOrderHistory] = useState<FoodOrder[]>([]);
  const [activeServerOrders, setActiveServerOrders] = useState<CustomerOrderSummary[]>([]);
  const [refreshing, setRefreshing] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshVersionRef = useRef(0);
  const [tab, setTab] = useState<"active" | "past">("active");
  const [selectedEntry, setSelectedEntry] = useState<UnifiedHistoryEntry | null>(null);
  const [cancellingRide, setCancellingRide] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const router = useRouter();
  const dispatch = useDispatch();
  const auth = useAuthState();
  const activeFoodOrders = useMemo(
    () =>
      foodOrderHistory.filter(
        (order) =>
          !order.serviceType && ACTIVE_FOOD_ORDER_STATUSES.has(order.status),
      ),
    [foodOrderHistory],
  );
  const isActiveRide = Boolean(
    booking.requestId &&
      booking.requestStatus &&
      ACTIVE_RIDE_STATUSES.includes(booking.requestStatus),
  );

  React.useEffect(() => {
    if (auth.status === "loading") return;
    if (auth.status !== "signedIn") {
      void requireSignIn({ type: "orders", returnTo: "/(tabs)/activity" });
      router.replace("/(tabs)" as never);
    }
  }, [auth.status, router]);

  const activeOrder: CustomerOrderSummary | null = isActiveRide
    ? {
        id: booking.requestId!,
        orderNumber: null,
        type: service,
        status: booking.requestStatus!,
        pickupLabel: origin?.description ?? "",
        dropoffLabel: destination?.description ?? "",
        pickupLocation: origin?.location ?? null,
        dropoffLocation: destination?.location ?? null,
        fareAmd: quote?.fareAmd ?? 0,
        createdAt: null,
        driverName: booking.driver?.name ?? null,
        vehicleLabel: booking.driver?.vehicle ?? null,
      }
    : null;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const isCurrentRefresh = () =>
        !cancelled && refreshVersion === refreshVersionRef.current;
      if (auth.status !== "signedIn" || connectionState !== "online") {
        if (connectionState === "offline") setRefreshing(false);
        return () => {
          cancelled = true;
        };
      }
      let failedRequests = 0;
      setHistoryError(false);
      void Promise.resolve()
        .then(() => {
          if (!isCurrentRefresh()) return;
          setRefreshing(true);
          return Promise.all([
            fetchServerTripHistory()
              .then((trips) => {
                if (isCurrentRefresh() && trips.length) {
                  dispatch(mergeStoredTripHistory(trips));
                }
              })
              .catch((cause: unknown) => {
                failedRequests += 1;
                console.warn("Could not load server trip history.", cause);
              }),
            fetchUnifiedOrderHistory()
              .then((entries) => {
                if (isCurrentRefresh()) setServerHistory(entries);
              })
              .catch((cause: unknown) => {
                failedRequests += 1;
                console.warn("Could not load unified order history.", cause);
              }),
            getCustomerFoodOrderHistory()
              .then((orders) => {
                if (isCurrentRefresh()) setFoodOrderHistory(orders);
              })
              .catch((cause: unknown) => {
                failedRequests += 1;
                console.warn("Could not load active food orders.", cause);
              }),
            getCustomerOrders()
              .then((orders) => {
                if (isCurrentRefresh()) {
                  setActiveServerOrders(
                    orders.filter(
                      (order) =>
                        isActiveCustomerOrder(order.status) &&
                        !STORE_ORDER_TYPES.has(order.type),
                    ),
                  );
                }
              })
              .catch((cause: unknown) => {
                failedRequests += 1;
                console.warn("Could not load active customer orders.", cause);
              }),
          ]).then(async () => {
            if (isCurrentRefresh()) setHistoryError(failedRequests === 4);
            // Reconcile the locally persisted active trip with the server —
            // a ride cancelled or completed while the app was closed must
            // not stay stuck under "Active".
            if (!isCurrentRefresh() || !isActiveRide || !booking.requestId) return;
            try {
              const status = await fetchOrderStatus(booking.requestId);
              if (!isCurrentRefresh() || !isTerminalOrderStatus(status)) return;
              dispatch(resetBooking());
              const entries = await fetchUnifiedOrderHistory();
              if (isCurrentRefresh()) setServerHistory(entries);
            } catch {
              // offline or order not visible — keep the local state
            }
          });
        })
        .finally(() => {
          if (isCurrentRefresh()) {
            setRefreshing(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [
      auth.status,
      connectionState,
      dispatch,
      isActiveRide,
      booking.requestId,
      refreshVersion,
    ]),
  );

  const handleRefresh = useCallback(async () => {
    if (connectionState !== "online") {
      await retry();
      return;
    }
    setRefreshing(true);
    const nextVersion = refreshVersionRef.current + 1;
    refreshVersionRef.current = nextVersion;
    setRefreshVersion(nextVersion);
  }, [connectionState, retry]);

  const handleCancelActiveRide = useCallback(async () => {
    const requestId = booking.requestId;
    if (!requestId || cancellingRide) return;
    setCancellingRide(true);
    setActionError(null);
    try {
      await cancelBooking(requestId);
      dispatch(
        requestStatusChanged({
          requestId,
          status: "cancelled",
          occurredAt: new Date().toISOString(),
        }),
      );
      const entries = await fetchUnifiedOrderHistory().catch(() => null);
      if (entries) setServerHistory(entries);
    } catch (cause) {
      console.warn("Could not cancel the active ride.", cause);
      setActionError(t("activity.cancelFailed"));
    } finally {
      setCancellingRide(false);
    }
  }, [booking.requestId, cancellingRide, dispatch, t]);

  const handleCancelServerOrder = useCallback(
    async (order: CustomerOrderSummary) => {
      setCancellingRide(true);
      setActionError(null);
      try {
        await cancelCustomerOrder(order.id, order.type);
        const [orders, entries] = await Promise.all([
          getCustomerOrders().catch(() => null),
          fetchUnifiedOrderHistory().catch(() => null),
        ]);
        if (orders) {
          setActiveServerOrders(
            orders.filter(
              (item) =>
                isActiveCustomerOrder(item.status) &&
                !STORE_ORDER_TYPES.has(item.type),
            ),
          );
        }
        if (entries) setServerHistory(entries);
      } catch (cause) {
        console.warn("Could not cancel the order.", cause);
        setActionError(t("activity.cancelFailed"));
      } finally {
        setCancellingRide(false);
      }
    },
    [t],
  );

  // The in-session Redux booking renders its own live card; skip the
  // duplicate server row for the same request.
  const visibleServerOrders = useMemo(
    () =>
      activeServerOrders.filter(
        (order) => !(isActiveRide && order.id === booking.requestId),
      ),
    [activeServerOrders, isActiveRide, booking.requestId],
  );

  const displayHistory = React.useMemo<UnifiedHistoryEntry[]>(() => {
    const merged = [...serverHistory];
    const seen = new Set(merged.map((entry) => entry.id));
    for (const trip of history) {
      if (seen.has(trip.requestId)) continue;
      merged.push({
        id: trip.requestId,
        kind: "ride",
        service: trip.service,
        storeCategory: null,
        merchantName: null,
        originLabel: trip.origin.description,
        destinationLabel: trip.destination.description,
        status: "COMPLETED",
        storeStatus: null,
        fareAmd: trip.fareAmd,
        timestamp: trip.completedAt,
      });
    }
    return merged.sort(
      (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp),
    );
  }, [serverHistory, history]);

  const pastHistory = useMemo(() => displayHistory.slice(0, 20), [displayHistory]);
  const hasActiveOrders = Boolean(
    activeOrder || visibleServerOrders.length || activeFoodOrders.length,
  );
  const hasPastOrders = pastHistory.length > 0;
  /** Badge counts are the real server-backed lists, never placeholders. */
  const pastEntryCount = pastHistory.length;

  const entryServiceLabel = (entry: UnifiedHistoryEntry): string => {
    if (entry.kind === "store") {
      if (entry.merchantName) return entry.merchantName;
      switch (entry.storeCategory) {
        case "restaurant":
          return t("mealsHub.restaurants");
        case "grocery":
          return t("home.suggestion.grocery");
        case "pharmacy":
          return t("retail.pharmacy");
        case "beauty":
          return t("retail.beauty");
        case "shop":
          return t("retail.shop");
        default:
          return t("food.title");
      }
    }
    return entry.service ? t(serviceKey[entry.service]) : t("activity.title");
  };

  const entryStatusLabel = (entry: UnifiedHistoryEntry): string => {
    if (entry.kind === "ride") {
      return entry.status === "CANCELLED"
        ? t("status.cancelled")
        : t("status.completed");
    }
    try {
      const mapped = foodOrderStatusFromApi(entry.status, entry.storeStatus ?? undefined);
      const category = (["restaurant", "grocery", "shop", "pharmacy", "beauty"] as const).find(
        (value) => value === entry.storeCategory,
      ) as FoodStoreCategory | undefined;
      return t(foodOrderStatusTranslationKey(mapped, category));
    } catch {
      return entry.status === "CANCELLED" ? t("status.cancelled") : t("status.completed");
    }
  };

  const foodOrderForEntry = (entry: UnifiedHistoryEntry): FoodOrder | undefined =>
    entry.kind === "store"
      ? foodOrderHistory.find((order) => order.id === entry.id)
      : undefined;

  const foodOrderItemSummary = (entry: UnifiedHistoryEntry): string | null => {
    const items = foodOrderForEntry(entry)?.items;
    return items?.length
      ? items.slice(0, 3).map((item) => `${item.quantity} × ${item.name}`).join(", ")
      : null;
  };

  const shareReceipt = async (entry: UnifiedHistoryEntry) => {
    const foodOrder = foodOrderForEntry(entry);
    const locale =
      language === "ru"
        ? "ru-RU"
        : language === "hy"
          ? "hy-AM"
          : language === "fr"
            ? "fr-FR"
            : "en-US";
    const message = [
      t("activity.receiptTitle"),
      `${entryServiceLabel(entry)}`,
      `${t("booking.pickup")}: ${entry.originLabel}`,
      `${t("booking.dropoff")}: ${entry.destinationLabel}`,
      ...(foodOrder?.items?.map(
        (item) => `${item.quantity} × ${item.name}`,
      ) ?? []),
      ...(foodOrder?.receiptLines?.map(
        (line) => `${line.label}: ${formatAmd(line.amountAmd)}`,
      ) ?? []),
      ...(entry.fareAmd > 0
        ? [`${t("checkout.total")}: ${formatAmd(entry.fareAmd)}`]
        : []),
      `${t("activity.receiptDate")}: ${new Date(entry.timestamp).toLocaleString(locale)}`,
      `${t("activity.receiptReference")}: ${entry.id}`,
      t("activity.receiptDisclaimer"),
    ].join("\n");
    try {
      selectionHaptic();
      await Share.share({ message, title: t("activity.receiptTitle") });
    } catch (cause) {
      console.error("Could not share trip receipt details.", cause);
    }
  };

  if (auth.status !== "signedIn") {
    return <SafeAreaView edges={["top"]} style={styles.screen} />;
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("activity.title")} />
      <OfflineNotice />

      {/* Uber-style segmented control: full pill, sliding indicator, live counts. */}
      <View style={styles.tabBar}>
        {tab === "active" || tab === "past" ? (
          <View
            pointerEvents="none"
            style={[
              styles.tabIndicator,
              tab === "past" && styles.tabIndicatorPast,
            ]}
          />
        ) : null}
        <TouchableOpacity
          accessibilityRole="tab"
          accessibilityLabel={t("activity.tabActive")}
          accessibilityState={{ selected: tab === "active" }}
          activeOpacity={0.85}
          onPress={() => {
            selectionHaptic();
            setTab("active");
          }}
          style={styles.tabButton}
        >
          <Ionicons
            name={tab === "active" ? "radio-button-on" : "radio-button-off"}
            size={15}
            color={tab === "active" ? tokens.colors.primary : tokens.colors.textMuted}
          />
          <Text style={[styles.tabLabel, tab === "active" && styles.tabLabelActive]}>
            {t("activity.tabActive")}
          </Text>
          {activeServerOrders.length > 0 ? (
            <View
              style={[
                styles.tabCount,
                tab === "active" && styles.tabCountActive,
              ]}
            >
              <Text
                style={[
                  styles.tabCountText,
                  tab === "active" && styles.tabCountTextActive,
                ]}
              >
                {activeServerOrders.length}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="tab"
          accessibilityLabel={t("activity.tabPast")}
          accessibilityState={{ selected: tab === "past" }}
          activeOpacity={0.85}
          onPress={() => {
            selectionHaptic();
            setTab("past");
          }}
          style={styles.tabButton}
        >
          <Ionicons
            name="time-outline"
            size={15}
            color={tab === "past" ? tokens.colors.primary : tokens.colors.textMuted}
          />
          <Text style={[styles.tabLabel, tab === "past" && styles.tabLabelActive]}>
            {t("activity.tabPast")}
          </Text>
          {pastEntryCount > 0 ? (
            <View
              style={[
                styles.tabCount,
                tab === "past" && styles.tabCountActive,
              ]}
            >
              <Text
                style={[
                  styles.tabCountText,
                  tab === "past" && styles.tabCountTextActive,
                ]}
              >
                {pastEntryCount > 99 ? "99+" : pastEntryCount}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {tab === "active" ? (
          <ScreenState
            loading={!hasActiveOrders && (refreshing || connectionState === "checking")}
            error={
              !refreshing &&
              !hasActiveOrders &&
              (historyError || connectionState === "offline")
                ? {
                    title: t("activity.title"),
                    description: t("food.ordersUnavailable"),
                    onRetry: handleRefresh,
                    retryLabel: t("connectivity.retry"),
                  }
                : null
            }
            empty={
              !refreshing &&
              !historyError &&
              connectionState === "online" &&
              !hasActiveOrders
                ? {
                    icon: "receipt-outline",
                    title: t("orders.noActive"),
                    description: t("activity.noTrips"),
                    action: (
                      <PrimaryButton
                        label={t("food.hubTitle")}
                        onPress={() => router.push("/services/restaurants")}
                      />
                    ),
                  }
                : null
            }
          >
          <>
            {activeOrder ? (
              <View>
                <LiveOrderTimeline
                  order={activeOrder}
                  onPress={() => router.push("/map" as never)}
                  onCancel={() => void handleCancelActiveRide()}
                  cancelLabel={t("booking.cancelRide")}
                  cancelling={cancellingRide}
                />
                {actionError ? (
                  <Text style={styles.actionError}>{actionError}</Text>
                ) : null}
              </View>
            ) : null}
            {visibleServerOrders.map((order) => (
              <View key={order.id}>
                <LiveOrderTimeline
                  order={order}
                  onPress={() =>
                    router.push(
                      `/order-tracking?orderId=${encodeURIComponent(order.id)}` as never,
                    )
                  }
                  onCancel={() => void handleCancelServerOrder(order)}
                  cancelLabel={t("booking.cancelRide")}
                  cancelling={cancellingRide}
                />
              </View>
            ))}
            {activeFoodOrders.map((order) => (
              <TapScale
                key={order.id}
                accessibilityRole="button"
                accessibilityLabel={order.restaurantName}
                onPress={() => {
                  selectionHaptic();
                  router.push(`/order-tracking?orderId=${encodeURIComponent(order.id)}` as never);
                }}
                style={styles.activeCard}
              >
                <View style={styles.activeHeading}>
                  <MonogramTile name={order.restaurantName} size={44} radius={12} />
                  <View style={styles.activeTitleGroup}>
                    <Text style={styles.activeService} numberOfLines={1}>
                      {order.restaurantName}
                    </Text>
                    <Text style={styles.activeStatus} numberOfLines={1}>
                      {t(foodOrderStatusTranslationKey(order.status, order.storeCategory))}
                    </Text>
                  </View>
                  <View style={styles.livePill}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveText}>{t("activity.live")}</Text>
                  </View>
                </View>
                <View style={styles.activeFooter}>
                  <Text style={[styles.activeFooterText, { fontVariant: ["tabular-nums"] }]}>
                    {`${t("activity.track")} · ${formatAmd(order.totalAmd)}`}
                  </Text>
                  <Ionicons name="arrow-forward" size={17} color={tokens.colors.blue} />
                </View>
              </TapScale>
            ))}

          </>
          </ScreenState>
        ) : (
          <ScreenState
            loading={!hasPastOrders && (refreshing || connectionState === "checking")}
            error={
              !refreshing &&
              !hasPastOrders &&
              (historyError || connectionState === "offline")
                ? {
                    title: t("activity.title"),
                    description: t("food.ordersUnavailable"),
                    onRetry: handleRefresh,
                    retryLabel: t("connectivity.retry"),
                  }
                : null
            }
            empty={
              !refreshing &&
              !historyError &&
              connectionState === "online" &&
              !hasPastOrders
                ? {
                    icon: "time-outline",
                    title: t("orders.noPast"),
                    description: t("activity.completedList"),
                  }
                : null
            }
          >
            <OrderAgainShelf vertical="restaurants" />
            <OrderAgainShelf vertical="magasins" />
            {pastHistory.map((entry) => (
              <TouchableOpacity
                key={entry.id}
                accessibilityRole="button"
                accessibilityLabel={entryServiceLabel(entry)}
                onPress={() => {
                  selectionHaptic();
                  setSelectedEntry(entry);
                }}
                activeOpacity={0.8}
                style={styles.tripCard}
              >
                <View style={styles.tripIcon}>
                  {entry.kind === "store" ? (
                    <MonogramTile
                      name={entryServiceLabel(entry)}
                      size={44}
                      radius={12}
                    />
                  ) : (
                    <MobilityArtwork type={entry.service ?? "taxi"} size={27} />
                  )}
                </View>
                <View style={styles.tripMain}>
                  <View style={styles.tripTop}>
                    <Text style={styles.tripService} numberOfLines={1}>
                      {entryServiceLabel(entry)}
                    </Text>
                    <Text style={styles.tripFare}>
                      {entry.fareAmd
                        ? new Intl.NumberFormat("hy-AM", {
                            style: "currency",
                            currency: "AMD",
                            maximumFractionDigits: 0,
                          }).format(entry.fareAmd)
                        : "—"}
                    </Text>
                  </View>
                  {entry.kind === "store" ? (
                    <Text numberOfLines={1} style={styles.tripStatus}>
                      {entryStatusLabel(entry)}
                    </Text>
                  ) : null}
                  {foodOrderItemSummary(entry) ? (
                    <Text numberOfLines={2} style={styles.tripLocation}>
                      {foodOrderItemSummary(entry)}
                    </Text>
                  ) : null}
                  <Text numberOfLines={1} style={styles.tripLocation}>
                    {entry.originLabel}
                  </Text>
                  <Text numberOfLines={1} style={styles.tripLocation}>
                    {entry.destinationLabel}
                  </Text>
                  <Text style={styles.tripDate}>
                    {new Date(entry.timestamp).toLocaleString(
                      language === "ru"
                        ? "ru-RU"
                        : language === "hy"
                          ? "hy-AM"
                          : language === "fr"
                            ? "fr-FR"
                            : "en-US",
                      {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 4 }}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={t("activity.shareReceipt")}
                      onPress={() => void shareReceipt(entry)}
                      style={styles.receiptAction}
                    >
                      <Ionicons
                        name="document-text-outline"
                        size={15}
                        color={tokens.colors.blue}
                      />
                      <Text style={styles.receiptActionText}>
                        {t("activity.shareReceipt")}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={t("tripChat.title")}
                      onPress={() => {
                        selectionHaptic();
                        router.push(
                          `/trip-chat?orderId=${encodeURIComponent(entry.id)}` as never,
                        );
                      }}
                      style={styles.receiptAction}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={15}
                        color={tokens.colors.blue}
                      />
                      <Text style={styles.receiptActionText}>
                        {t("tripChat.title")}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </TouchableOpacity>
            ))}
          </ScreenState>
        )}
        <Text style={styles.disclaimer}>
          {t("activity.sessionNote")}
        </Text>
      </ScrollView>

      <BottomSheet
        visible={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={selectedEntry ? entryServiceLabel(selectedEntry) : ""}
      >
        {selectedEntry ? (
          <View style={{ gap: 12, paddingBottom: 12 }}>
            <Text variant="label" style={{ color: tokens.colors.primary }}>
              {entryStatusLabel(selectedEntry)}
            </Text>
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {new Date(selectedEntry.timestamp).toLocaleString()}
            </Text>
            <Divider />
            <Text variant="bodyCompact" style={{ color: tokens.colors.text }}>
              {selectedEntry.originLabel}
            </Text>
            <Text variant="bodyCompact" style={{ color: tokens.colors.textMuted }}>
              {selectedEntry.destinationLabel}
            </Text>
            {foodOrderForEntry(selectedEntry)?.items?.map((item, index) => (
              <View
                key={`${item.id ?? item.name}-${item.quantity}-${index}`}
                style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}
              >
                <Text
                  variant="bodyCompact"
                  style={{ color: tokens.colors.text, flex: 1 }}
                  numberOfLines={2}
                >
                  {`${item.quantity} × ${item.name}`}
                </Text>
                <Text
                  variant="bodyCompact"
                  tabular
                  style={{ color: tokens.colors.textMuted }}
                >
                  {formatAmd(item.quantity * item.unitPriceAmd)}
                </Text>
              </View>
            ))}
            {selectedEntry.fareAmd ? (
              <>
                <Divider />
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text variant="label" style={{ color: tokens.colors.textMuted }}>
                    {t("checkout.total")}
                  </Text>
                  <Text variant="cardTitle" weight="bold" tabular style={{ color: tokens.colors.text }}>
                    {formatAmd(selectedEntry.fareAmd)}
                  </Text>
                </View>
              </>
            ) : null}
            <SecondaryButton
              label={t("activity.shareReceipt")}
              onPress={() => void shareReceipt(selectedEntry)}
            />
          </View>
        ) : null}
      </BottomSheet>
    </SafeAreaView>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { paddingHorizontal: tokens.spacing.lg, paddingTop: tokens.spacing.sm, paddingBottom: 112, gap: tokens.spacing.md },
  header: { marginBottom: tokens.spacing.xs },
  eyebrow: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    letterSpacing: 1.1,
  },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    lineHeight: tokens.typography.screenTitle.lineHeight,
    fontWeight: "700",
    marginTop: 5,
  },
  subtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.label.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
    marginTop: 5,
  },
  tabBar: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: tokens.spacing.lg,
    marginTop: tokens.spacing.sm,
    padding: 4,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  // White sliding segment that sits above the muted track.
  tabIndicator: {
    position: "absolute",
    top: 4,
    bottom: 4,
    left: 4,
    right: "50%",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  tabIndicatorPast: {
    left: "50%",
    right: 4,
  },
  tabButton: {
    flex: 1,
    zIndex: 1,
    flexDirection: "row",
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
  },
  tabButtonActive: {
    backgroundColor: "transparent",
  },
  tabLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  tabLabelActive: { color: tokens.colors.primary, fontWeight: "700" },
  tabCount: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  tabCountActive: {
    backgroundColor: tokens.colors.primary,
    borderColor: tokens.colors.primary,
  },
  tabCountText: {
    color: tokens.colors.textMuted,
    fontSize: 10,
    fontWeight: "700",
  },
  tabCountTextActive: {
    color: tokens.colors.onPrimary,
  },
  activeCard: {
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  activeHeading: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  activeTitleGroup: { flex: 1 },
  activeService: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  activeStatus: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, marginTop: tokens.spacing.xxs },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.successSoft,
  },
  liveDot: { width: 8, height: 8, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.success },
  liveText: { color: tokens.colors.success, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  actionError: {
    color: tokens.colors.danger,
    fontSize: 13,
    marginTop: 8,
    textAlign: "center",
  },
  activeFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 13,
    marginTop: 13,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
  },
  activeFooterText: { color: tokens.colors.blue, fontSize: 12, fontWeight: "700" },
  planButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  planButtonText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  tripCard: {
    flexDirection: "row",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  tripIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  tripMain: { flex: 1 },
  tripTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 5,
  },
  tripService: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  tripStatus: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
    marginTop: 1,
  },
  tripFare: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"] },
  tripLocation: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, marginTop: tokens.spacing.xxs },
  tripDate: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, marginTop: tokens.spacing.xs },
  receiptAction: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.blueSoft,
  },
  receiptActionText: { color: tokens.colors.blue, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  disclaimer: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
    marginTop: 5,
  },
});
