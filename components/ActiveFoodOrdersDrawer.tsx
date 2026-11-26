import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { ServiceLoadingState } from "@/components/ServiceLoadingState";
import { OrderTrackingCard } from "@/components/OrderTrackingCard";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useLanguage } from "@/services/language";
import { useDispatch } from "react-redux";
import { orderReadyForRating } from "@/store/vonixSlices";
import {
  foodStatusFromTrackingEvent,
  shouldApplyFoodOrderUpdate,
  trackingStageFromEvent,
} from "@/services/foodOrderTracking";
import {
  getCustomerFoodOrderHistory,
  getFoodOrder,
  foodOrderStatusTranslationKey,
  foodOrderTimelineTranslationKey,
  isStandaloneServiceOrder,
  type FoodOrder,
} from "@/services/foodOrders";
import {
  deleteDraftBasket,
  loadDraftBaskets,
  type DraftBasket,
} from "@/services/draftBaskets";
import {
  subscribeToDriverLocation,
  subscribeToOrderStatus,
  type TrackingConnectionState,
} from "@/services/trackingSocket";
import { bearingBetween } from "@/services/vehicleMotion";

const activeStatuses = new Set<FoodOrder["status"]>([
  "placed",
  "confirmed",
  "preparing",
  "picked_up",
  "delivering",
]);

const terminalStatuses = new Set<FoodOrder["status"]>([
  "delivered",
  "cancelled",
  "failed",
]);
const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM").format(amount)} ֏`;

export function ActiveFoodOrdersDrawer({
  mode = "store",
}: {
  mode?: "store" | "personal";
}) {
  const dispatch = useDispatch();
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const { state: connectionState, retry } = useConnectivity();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orders, setOrders] = useState<FoodOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [drafts, setDrafts] = useState<DraftBasket[]>([]);
  const router = useRouter();
  const refreshDrafts = useCallback(async () => {
    try {
      setDrafts(await loadDraftBaskets());
    } catch {
      setDrafts([]);
    }
  }, []);
  const [trackingConnection, setTrackingConnection] =
    useState<TrackingConnectionState>("disconnected");
  const hasLoadedRef = useRef(false);
  const refreshInProgressRef = useRef(false);
  const liveLocationsRef = useRef(new Map<
    string,
    {
      lat: number;
      lng: number;
      recordedAt: string;
      headingDeg?: number;
      etaAt?: string;
      routeProgress?: number;
    }
  >());
  const activeOrders = useMemo(
    () =>
      orders.filter((order) =>
        activeStatuses.has(order.status) &&
        (mode === "store"
          ? !isStandaloneServiceOrder(order)
          : isStandaloneServiceOrder(order)),
      ),
    [mode, orders],
  );
  const history = useMemo(
    () =>
      orders.filter((order) =>
        !activeStatuses.has(order.status) &&
        (mode === "store"
          ? !isStandaloneServiceOrder(order)
          : isStandaloneServiceOrder(order)),
      ),
    [mode, orders],
  );

  const refresh = useCallback(async () => {
    if (refreshInProgressRef.current) return;
    refreshInProgressRef.current = true;
    if (!hasLoadedRef.current) setLoading(true);
    setError(null);
    try {
      const history = await getCustomerFoodOrderHistory();
      const scopedHistory = history.filter((order) =>
        mode === "store"
          ? !isStandaloneServiceOrder(order)
          : isStandaloneServiceOrder(order),
      );
      const mostRecentDelivered = scopedHistory
        .filter((order) => order.status === "delivered")
        .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))[0];
      if (mostRecentDelivered) dispatch(orderReadyForRating(mostRecentDelivered.id));
      const liveOrders = await Promise.all(
        scopedHistory
          .filter(
            (order) =>
              activeStatuses.has(order.status) ||
              order.id === mostRecentDelivered?.id,
          )
          .map(async (order) => {
            try {
              return await getFoodOrder(order.id);
            } catch (cause) {
              console.warn("Could not refresh live store-order map data.", cause);
              return order;
            }
          }),
      );
      const liveById = new Map(liveOrders.map((order) => [order.id, order]));
      const merged = scopedHistory.map((historyOrder) => {
        const freshOrder = liveById.get(historyOrder.id) ?? historyOrder;
        const liveLocation = liveLocationsRef.current.get(historyOrder.id);
        return {
          ...freshOrder,
          ...(liveLocation
            ? {
                courierLocation: {
                  lat: liveLocation.lat,
                  lng: liveLocation.lng,
                },
                ...(liveLocation.etaAt ? { etaAt: liveLocation.etaAt } : {}),
                ...(liveLocation.headingDeg === undefined
                  ? {}
                  : { courierHeadingDeg: liveLocation.headingDeg }),
                ...(liveLocation.routeProgress === undefined
                  ? {}
                  : { routeProgress: liveLocation.routeProgress }),
              }
            : {}),
        };
      });
      const currentOrderIds = new Set(merged.map(({ id }) => id));
      for (const orderId of liveLocationsRef.current.keys()) {
        if (!currentOrderIds.has(orderId)) liveLocationsRef.current.delete(orderId);
      }
      setSelectedOrderId((current) =>
        current && !currentOrderIds.has(current) ? null : current,
      );
      setOrders((current) =>
        merged.map((freshOrder) => {
          const existing = current.find((order) => order.id === freshOrder.id);
          if (!existing) return freshOrder;
          const applyFreshStatus = shouldApplyFoodOrderUpdate(
            existing.status,
            existing.trackingStage,
            freshOrder.status,
            freshOrder.trackingStage,
          );
          return {
            ...freshOrder,
            ...(!applyFreshStatus && existing.status !== freshOrder.status
              ? { status: existing.status }
              : {}),
            trackingStage: Math.max(
              existing.trackingStage ?? 0,
              freshOrder.trackingStage ?? 0,
            ),
            ...(existing.trackingMessage && !freshOrder.trackingMessage
              ? { trackingMessage: existing.trackingMessage }
              : {}),
            ...(liveLocationsRef.current.has(freshOrder.id) && existing.courierLocation
              ? {
                  courierLocation: existing.courierLocation,
                  ...(existing.courierHeadingDeg === undefined
                    ? {}
                    : { courierHeadingDeg: existing.courierHeadingDeg }),
                }
              : {}),
          };
        }),
      );
      hasLoadedRef.current = true;
      return merged;
    } catch (cause) {
      console.error("Could not load customer store order history.", cause);
      setError(t("food.ordersUnavailable"));
    } finally {
      refreshInProgressRef.current = false;
      setLoading(false);
    }
  }, [dispatch, mode, t]);

  useEffect(() => {
    if (!visible || mode !== "store" || connectionState !== "online") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return refreshDrafts();
    });
    return () => {
      active = false;
    };
  }, [connectionState, mode, refreshDrafts, visible]);

  useEffect(() => {
    if (!visible || connectionState !== "online") return;
    void refresh();
  }, [connectionState, refresh, visible]);

  useEffect(() => {
    if (!visible || connectionState !== "online") return;
    const timer = setInterval(
      () => void refresh(),
      trackingConnection === "connected" ? 20_000 : 5_000,
    );
    return () => clearInterval(timer);
  }, [connectionState, refresh, trackingConnection, visible]);

  const activeOrderIds = activeOrders.map(({ id }) => id).join(",");
  useEffect(() => {
    if (!visible || !activeOrderIds) return;
    const unsubscribe = activeOrderIds
      .split(",")
      .map((orderId) => subscribeToOrderStatus(orderId, () => void refresh()));
    return () => unsubscribe.forEach((stop) => stop());
  }, [activeOrderIds, refresh, visible]);

  useEffect(() => {
    if (!visible || !activeOrderIds) return;
    const unsubscribe = activeOrderIds
      .split(",")
      .map((orderId) =>
        subscribeToDriverLocation(
          orderId,
          (event) => {
            const previousLocation = liveLocationsRef.current.get(orderId);
            if (
              previousLocation &&
              Date.parse(event.recordedAt) <= Date.parse(previousLocation.recordedAt)
            ) return;
            liveLocationsRef.current.set(orderId, {
              lat: event.lat,
              lng: event.lng,
              recordedAt: event.recordedAt,
              ...(event.headingDeg === undefined
                ? previousLocation
                  ? { headingDeg: bearingBetween(previousLocation, event) }
                  : {}
                : { headingDeg: event.headingDeg }),
              ...(event.etaAt ? { etaAt: event.etaAt } : {}),
              ...(event.routeProgress === undefined
                ? {}
                : { routeProgress: event.routeProgress }),
            });
            setOrders((current) =>
              current.map((order) =>
                order.id === orderId
                  ? {
                      ...order,
                      courierLocation: { lat: event.lat, lng: event.lng },
                      ...(event.headingDeg === undefined
                        ? previousLocation
                          ? {
                              courierHeadingDeg: bearingBetween(
                                previousLocation,
                                event,
                              ),
                            }
                          : {}
                        : { courierHeadingDeg: event.headingDeg }),
                      ...(event.etaAt ? { etaAt: event.etaAt } : {}),
                      ...(event.routeProgress === undefined
                        ? {}
                        : { routeProgress: event.routeProgress }),
                    }
                  : order,
              ),
            );
          },
          setTrackingConnection,
          undefined,
          (event) => {
            const nextStatus = foodStatusFromTrackingEvent(event.status);
            const nextStage = trackingStageFromEvent(event.status);
            if (nextStatus && nextStage !== null) {
              setOrders((current) =>
                current.map((order) => {
                  if (order.id !== orderId) return order;
                  if (terminalStatuses.has(order.status)) return order;
                  const applyNextStatus = shouldApplyFoodOrderUpdate(
                    order.status,
                    order.trackingStage,
                    nextStatus,
                    nextStage,
                  );
                  return {
                    ...order,
                    status: applyNextStatus ? nextStatus : order.status,
                    trackingStage: Math.max(order.trackingStage ?? 0, nextStage),
                    updatedAt: event.recordedAt,
                    ...(event.message
                      ? { trackingMessage: event.message }
                      : event.status === "DRIVER_EN_ROUTE"
                        ? {
                            trackingMessage: t(
                              foodOrderTimelineTranslationKey(2, order.storeCategory) ??
                                "food.timeline.toStore",
                            ),
                          }
                        : event.status === "ARRIVED_AT_PICKUP" ||
                            event.status === "READY_FOR_DELIVERY"
                          ? { trackingMessage: t("food.timeline.collecting") }
                          : event.status === "IN_TRANSIT"
                          ? { trackingMessage: t("food.timeline.enRoute") }
                          : {}),
                  };
                }),
              );
            }
            void refresh();
          },
        ),
      );
    return () => unsubscribe.forEach((dispose) => dispose());
  }, [activeOrderIds, refresh, t, visible]);

  const selectedOrder =
    orders.find((order) => order.id === selectedOrderId) ?? activeOrders[0];
  const selectedOrderIdForTracking = selectedOrder?.id;
  const selectedOrderIsActive =
    selectedOrder !== undefined && activeStatuses.has(selectedOrder.status);

  useEffect(() => {
    if (
      !visible ||
      connectionState !== "online" ||
      !selectedOrderIdForTracking ||
      !selectedOrderIsActive
    ) return;
    let active = true;
    let pollInProgress = false;
    let pollFailureLogged = false;
    const pollOrder = async () => {
      if (pollInProgress) return;
      pollInProgress = true;
      try {
        const freshOrder = await getFoodOrder(selectedOrderIdForTracking);
        if (!active) return;
        const liveLocation = liveLocationsRef.current.get(selectedOrderIdForTracking);
        setOrders((current) =>
          current.map((existing) => {
            if (existing.id !== freshOrder.id) return existing;
            const applyFreshStatus = shouldApplyFoodOrderUpdate(
              existing.status,
              existing.trackingStage,
              freshOrder.status,
              freshOrder.trackingStage,
            );
            return {
              ...freshOrder,
              ...(!applyFreshStatus && existing.status !== freshOrder.status
                ? { status: existing.status }
                : {}),
              trackingStage: Math.max(
                existing.trackingStage ?? 0,
                freshOrder.trackingStage ?? 0,
              ),
              ...(existing.trackingMessage && !freshOrder.trackingMessage
                ? { trackingMessage: existing.trackingMessage }
                : {}),
              ...(liveLocation
                ? {
                    courierLocation: {
                      lat: liveLocation.lat,
                      lng: liveLocation.lng,
                    },
                    ...(liveLocation.headingDeg === undefined
                      ? {}
                      : { courierHeadingDeg: liveLocation.headingDeg }),
                    ...(liveLocation.etaAt
                      ? { etaAt: liveLocation.etaAt }
                      : {}),
                    ...(liveLocation.routeProgress === undefined
                      ? {}
                      : { routeProgress: liveLocation.routeProgress }),
                  }
                : {}),
            };
          }),
        );
        setError(null);
        pollFailureLogged = false;
      } catch (cause) {
        if (!active) return;
        if (!pollFailureLogged) {
          console.warn("Could not poll the active food order.", cause);
          pollFailureLogged = true;
        }
        setError(t("food.trackingUnavailable"));
      } finally {
        pollInProgress = false;
      }
    };
    void pollOrder();
    const timer = setInterval(() => void pollOrder(), 5_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [
    connectionState,
    selectedOrderIdForTracking,
    selectedOrderIsActive,
    t,
    visible,
  ]);

  const renderOrder = (order: FoodOrder) => (
    <View key={order.id} style={styles.orderCard}>
      <View style={styles.orderHeading}>
        <View style={styles.orderIcon}>
          <Ionicons
            name={activeStatuses.has(order.status) ? "bicycle-outline" : "receipt-outline"}
            size={19}
            color={tokens.colors.blue}
          />
        </View>
        <View style={styles.orderCopy}>
          <Text numberOfLines={1} style={styles.merchantName}>
            {order.restaurantName}
          </Text>
          <Text style={styles.orderStatus}>
            {t(foodOrderStatusTranslationKey(order.status, order.storeCategory))}
          </Text>
        </View>
        <Text style={styles.orderTotal}>{formatAmd(order.totalAmd)}</Text>
      </View>
      <Text numberOfLines={2} style={styles.deliveryAddress}>
        {order.deliveryAddress}
      </Text>
      {order.trackingMessage ? (
        <Text style={styles.trackingMessage}>{order.trackingMessage}</Text>
      ) : null}
      <View style={styles.orderFooter}>
        <Text numberOfLines={1} style={styles.orderId}>
          {t("food.orderId")} #{order.orderNumber ?? order.id.replace(/[^0-9]/g, "").slice(-8)}
        </Text>
        <Text style={styles.updatedAt}>
          {new Date(order.updatedAt).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </Text>
      </View>
    </View>
  );

  return (
    <>
      {mode === "store" ? (
        <TouchableOpacity
          accessibilityLabel={t("food.orders")}
          accessibilityRole="button"
          onPress={() => {
            setHistoryExpanded(false);
            setVisible(true);
            void refresh().then((loaded) => {
              const firstActive = loaded?.find(
                (order) =>
                  activeStatuses.has(order.status) &&
                  !isStandaloneServiceOrder(order),
              );
              setSelectedOrderId(firstActive?.id ?? null);
            });
          }}
          style={[styles.floatingButton, { bottom: insets.bottom + 20 }]}
        >
          <Ionicons name="receipt-outline" size={23} color={tokens.colors.onPrimary} />
          {activeOrders.length ? (
            <View style={styles.orderBadge}>
              <Text style={styles.orderBadgeText}>
                {activeOrders.length > 9 ? "9+" : activeOrders.length}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => {
            setHistoryExpanded(false);
            setVisible(true);
            void refresh().then((loaded) => {
              const firstActive = loaded?.find(
                (order) =>
                  activeStatuses.has(order.status) &&
                  isStandaloneServiceOrder(order),
              );
              setSelectedOrderId(firstActive?.id ?? null);
            });
          }}
          style={styles.accountOrdersCard}
        >
          <View style={styles.accountOrdersIcon}>
            <Ionicons name="receipt-outline" size={21} color={tokens.colors.blue} />
          </View>
          <View style={styles.accountOrdersCopy}>
            <Text style={styles.accountOrdersTitle}>{t("orders.personalTitle")}</Text>
            <Text style={styles.accountOrdersDescription}>
              {activeOrders.length
                ? t("food.activeOrdersCount").replace(
                    "{count}",
                    String(activeOrders.length),
                  )
                : t("orders.personalDescription")}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={19} color={tokens.colors.muted} />
        </TouchableOpacity>
      )}
      <Modal
        animationType="slide"
        onRequestClose={() =>
          selectedOrderId ? setSelectedOrderId(null) : setVisible(false)
        }
        transparent
        visible={visible}
      >
        <View style={styles.modalRoot}>
          <ModalAtmosphere />
          <TouchableOpacity
            accessibilityLabel={t("food.closeOrders")}
            accessibilityRole="button"
            onPress={() => setVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.drawer,
              selectedOrderId
                ? styles.trackingDrawer
                : { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 },
            ]}
          >
            {selectedOrderId && selectedOrder ? (
              <OrderTrackingCard
                order={selectedOrder}
                trackingConnection={
                  activeStatuses.has(selectedOrder.status)
                    ? trackingConnection
                    : "disconnected"
                }
                onClose={() => setSelectedOrderId(null)}
                onOrderUpdated={(updatedOrder) =>
                  setOrders((current) =>
                    current.map((order) =>
                      order.id === updatedOrder.id ? updatedOrder : order,
                    ),
                  )
                }
              />
            ) : selectedOrderId ? (
              <View style={styles.loadingState}>
                <ActivityIndicator color={tokens.colors.blue} />
              </View>
            ) : (
              <>
            <View style={styles.drawerHeader}>
              <View style={styles.drawerHeading}>
                <Text style={styles.drawerTitle}>
                  {mode === "store" ? t("food.orders") : t("orders.personalTitle")}
                </Text>
                <Text style={styles.drawerSubtitle}>
                  {activeOrders.length
                    ? t("food.activeOrdersCount").replace(
                        "{count}",
                        String(activeOrders.length),
                      )
                    : t("food.orderTracking")}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityLabel={t("food.closeOrders")}
                accessibilityRole="button"
                onPress={() => setVisible(false)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={22} color={tokens.colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={styles.drawerContent}
              showsVerticalScrollIndicator={false}
            >
              {(loading || connectionState !== "online") && !orders.length ? (
                <ServiceLoadingState
                  compact
                  offline={connectionState === "offline"}
                  onRetry={() => void retry()}
                />
              ) : error ? (
                <View style={styles.errorState}>
                  <Text accessibilityRole="alert" style={styles.errorText}>
                    {error}
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => void refresh()}
                    style={styles.retryButton}
                  >
                    <Text style={styles.retryLabel}>{t("search.retry")}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <Text style={styles.sectionTitle}>{t("orders.current")}</Text>
              {activeOrders.length ? (
                <>
                  {activeOrders.map((order) => (
                    <TouchableOpacity
                      key={order.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedOrderId(order.id)}
                    >
                      {renderOrder(order)}
                    </TouchableOpacity>
                  ))}
                </>
              ) : !loading && !error ? (
                <View style={styles.emptyCurrentOrder}>
                  <View style={styles.emptyOrderIcon}>
                    <Ionicons name="receipt-outline" size={24} color={tokens.colors.blue} />
                  </View>
                  <Text style={styles.emptyCurrentTitle}>{t("orders.noActive")}</Text>
                  <Text style={styles.emptyText}>{t("orders.noActiveDescription")}</Text>
                </View>
              ) : null}
              {mode === "store" && drafts.length ? (
                <>
                  <Text style={styles.sectionTitle}>
                    {t("orders.continueOrdering")}
                  </Text>
                  {drafts.map((draft) => (
                    <View key={draft.merchantId} style={styles.draftCard}>
                      <TouchableOpacity
                        accessibilityRole="button"
                        style={styles.draftMain}
                        onPress={() => {
                          setVisible(false);
                          router.push({
                            pathname: "/services/food",
                            params: { merchantId: draft.merchantId },
                          });
                        }}
                      >
                        <View style={styles.draftIcon}>
                          {draft.merchantImageUrl ? (
                            <Image
                              source={{ uri: draft.merchantImageUrl }}
                              style={styles.draftImage}
                            />
                          ) : (
<Ionicons
                          name="cart-outline"
                          size={20}
                          color={tokens.colors.blue}
                        />
                          )}
                        </View>
                        <View style={styles.draftCopy}>
                          <Text numberOfLines={1} style={styles.merchantName}>
                            {draft.merchantName}
                          </Text>
                          <Text style={styles.draftMeta}>
                            {draft.itemCount} · ~{draft.deliveryMinutes} min · {formatAmd(draft.totalAmd)}
                          </Text>
                        </View>
                        <Ionicons
                          name="chevron-forward"
                          size={17}
                          color={tokens.colors.muted}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={t("orders.deleteDraft")}
                        onPress={() => {
                          void deleteDraftBasket(draft.merchantId)
                            .then(() => refreshDrafts())
                            .catch(() => undefined);
                        }}
                        style={styles.draftDelete}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={16}
                          color={tokens.colors.danger}
                        />
                      </TouchableOpacity>
                    </View>
                  ))}
                </>
              ) : null}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: historyExpanded }}
                onPress={() => setHistoryExpanded((expanded) => !expanded)}
                style={styles.historyToggle}
              >
                <Text style={styles.sectionTitle}>
                  {mode === "store" ? t("food.orderHistory") : t("orders.history")}
                </Text>
                <View style={styles.historyToggleRight}>
                  <Text style={styles.historyCount}>{history.length}</Text>
                  <Ionicons
                    name={historyExpanded ? "chevron-up" : "chevron-down"}
                    size={17}
                    color={tokens.colors.blue}
                  />
                </View>
              </TouchableOpacity>
              {historyExpanded && history.length ? (
                <>
                  {history.map((order) => (
                    <TouchableOpacity
                      key={order.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedOrderId(order.id)}
                    >
                      {renderOrder(order)}
                    </TouchableOpacity>
                  ))}
                </>
              ) : null}
              {historyExpanded && !history.length && !loading && !error ? (
                <View style={styles.emptyCurrentOrder}>
                  <Ionicons name="time-outline" size={23} color={tokens.colors.muted} />
                  <Text style={styles.emptyText}>{t("orders.noHistory")}</Text>
                </View>
              ) : null}
              {orders.length ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={loading}
                  onPress={() => void refresh()}
                  style={styles.refreshButton}
                >
                  {loading ? (
<ActivityIndicator color={tokens.colors.blue} />
                  ) : (
                    <>
                      <Ionicons name="refresh-outline" size={17} color={tokens.colors.blue} />
                      <Text style={styles.refreshLabel}>{t("food.refreshOrders")}</Text>
                    </>
                  )}
                </TouchableOpacity>
              ) : null}
            </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  draftCard: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    marginBottom: tokens.spacing.sm,
    overflow: "hidden",
  },
  draftMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
  },
  draftIcon: {
    width: 44,
    height: 44,
    borderRadius: tokens.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.primarySoft,
    overflow: "hidden",
  },
  draftImage: { width: 38, height: 38 },
  draftCopy: { flex: 1, gap: tokens.spacing.xxs },
  draftMeta: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "500" },
  draftDelete: { minWidth: tokens.sizes.touchTarget, minHeight: tokens.sizes.touchTarget, alignItems: "center", justifyContent: "center" },
  accountOrdersCard: {
    minHeight: 80,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  accountOrdersIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.primarySoft,
  },
  accountOrdersCopy: { flex: 1, gap: tokens.spacing.xxs },
  accountOrdersTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  accountOrdersDescription: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  floatingButton: {
    position: "absolute",
    right: 18,
    zIndex: 10,
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.blue,
    ...tokens.shadows.floating,
  },
  orderBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    paddingHorizontal: 4,
    backgroundColor: tokens.colors.blue,
  },
  orderBadgeText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  modalRoot: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "flex-end",
    backgroundColor: "transparent",
  },
  drawer: {
    width: "100%",
    height: "100%",
    paddingHorizontal: 0,
    backgroundColor: tokens.colors.background,
    borderLeftWidth: 1,
    borderColor: "rgba(59,130,246,0.24)",
    shadowColor: "#020617",
    shadowOffset: { width: -8, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 22,
    elevation: 18,
  },
  trackingDrawer: { paddingTop: 0, paddingBottom: 0 },
  drawerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: tokens.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.border,
  },
  drawerHeading: { flex: 1, gap: 4 },
  drawerTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  drawerSubtitle: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize },
  closeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  drawerContent: { gap: tokens.spacing.md, paddingTop: tokens.spacing.lg, paddingBottom: tokens.spacing.lg },
  sectionTitle: {
    marginTop: tokens.spacing.sm,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  historyToggle: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
  },
  historyToggleRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  historyCount: { color: tokens.colors.muted, fontSize: 11, fontWeight: "700" },
  emptyCurrentOrder: {
    minHeight: 160,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  emptyOrderIcon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.primarySoft,
  },
  emptyCurrentTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  orderCard: {
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  orderHeading: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  orderIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.primarySoft,
  },
  orderCopy: { flex: 1, gap: tokens.spacing.xxs },
  merchantName: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  orderStatus: { color: tokens.colors.blue, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  orderTotal: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  deliveryAddress: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  trackingMessage: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  orderFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
  },
  orderId: { flex: 1, color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  updatedAt: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize },
  loadingState: {
    minHeight: 140,
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.md,
  },
  emptyText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, textAlign: "center" },
  errorState: { alignItems: "center", gap: tokens.spacing.md, paddingVertical: tokens.spacing.lg },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, textAlign: "center" },
  retryButton: {
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.lg,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primarySoft,
  },
  retryLabel: { color: tokens.colors.blue, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  refreshButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    marginTop: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primarySoft,
  },
  refreshLabel: { color: tokens.colors.blue, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
});
