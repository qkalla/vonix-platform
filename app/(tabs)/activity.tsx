import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { Link, useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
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
import { useDispatch, useSelector } from "react-redux";
import {
  mergeStoredTripHistory,
  selectBooking,
  selectService,
  selectTripHistory,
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
  type FoodStoreCategory,
} from "@/services/foodOrders";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { ServiceLoadingState } from "@/components/ServiceLoadingState";
import type { CustomerOrderSummary } from "@/services/vonixApi";

const serviceKey: Record<ServiceType, string> = {
  taxi: "service.start",
  moped: "service.moped",
  cargo: "service.cargo",
};

const statusKey = (status: RequestStatus, service: ServiceType) => {
  if (status === "matching") return "status.matching";
  if (status === "driver_assigned") return "status.assigned";
  if (status === "en_route") return "status.arriving";
  if (status === "in_progress") {
    return service === "taxi" ? "status.progress" : "status.pickedUp";
  }
  if (status === "completed") return "status.completed";
  if (status === "cancelled") return "status.cancelled";
  return "status.failed";
};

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
  const [serverHistory, setServerHistory] = useState<UnifiedHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<"active" | "past">("active");
  const router = useRouter();
  const dispatch = useDispatch();
  const isActive = Boolean(booking.requestId && booking.requestStatus);

  const activeOrder: CustomerOrderSummary | null = isActive
    ? {
        id: booking.requestId,
        orderNumber: null,
        type: service,
        status: booking.requestStatus,
        pickupLabel: booking.origin?.description ?? "",
        dropoffLabel: booking.destination?.description ?? "",
        pickupLocation: booking.origin?.location,
        dropoffLocation: booking.destination?.location,
        fareAmd: 0,
        createdAt: null,
        driverName: booking.driver?.name ?? null,
        vehicleLabel: booking.driver?.vehicle ?? null,
      }
    : null;

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      if (connectionState !== "online") {
        return () => {
          cancelled = true;
        };
      }
      void Promise.resolve()
        .then(() => {
          if (cancelled) return;
          setHistoryLoading(true);
          setRefreshing(true);
          return Promise.all([
            fetchServerTripHistory()
              .then((trips) => {
                if (!cancelled && trips.length) {
                  dispatch(mergeStoredTripHistory(trips));
                }
              })
              .catch((cause: unknown) => {
                console.warn("Could not load server trip history.", cause);
              }),
            fetchUnifiedOrderHistory()
              .then((entries) => {
                if (!cancelled) setServerHistory(entries);
              })
              .catch((cause: unknown) => {
                console.warn("Could not load unified order history.", cause);
              }),
          ]);
        })
        .finally(() => {
          if (!cancelled) {
            setHistoryLoading(false);
            setRefreshing(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }, [connectionState, dispatch]),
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

  const historyNeedsLoading =
    displayHistory.length === 0 &&
    (historyLoading || connectionState !== "online");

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

  const shareReceipt = async (entry: UnifiedHistoryEntry) => {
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

  const handleReorder = (entry: UnifiedHistoryEntry) => {
    selectionHaptic();
    if (entry.kind === "store" && entry.merchantName) {
      router.push(`/services/food?store=${encodeURIComponent(entry.merchantName)}` as never);
    } else {
      router.push("/" as never);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScreenHeader title={t("activity.title")} />

      <View style={styles.tabBar}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ checked: tab === "active" }}
          onPress={() => setTab("active")}
          style={[styles.tabButton, tab === "active" && styles.tabButtonActive]}
        >
          <Text style={[styles.tabLabel, tab === "active" && styles.tabLabelActive]}>
            {t("activity.tabActive")}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ checked: tab === "past" }}
          onPress={() => setTab("past")}
          style={[styles.tabButton, tab === "past" && styles.tabButtonActive]}
        >
          <Text style={[styles.tabLabel, tab === "past" && styles.tabLabelActive]}>
            {t("activity.tabPast")}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void retry()} />
        }
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {tab === "active" ? (
          <>
            {activeOrder ? (
              <LiveOrderTimeline order={activeOrder} onPress={() => router.push("/map" as never)} />
            ) : (
              <Link href="/map" asChild>
                <TouchableOpacity style={styles.activeCard}>
                  <View style={styles.activeHeading}>
                    <View style={styles.serviceIcon}>
                      <MobilityArtwork type={service} size={32} />
                    </View>
                    <View style={styles.activeTitleGroup}>
                      <Text style={styles.activeService}>
                        {t(serviceKey[service])}
                      </Text>
                      <Text style={styles.activeStatus}>
                        {t(statusKey(booking.requestStatus!, service))}
                      </Text>
                    </View>
                    <View style={styles.livePill}>
                      <View style={styles.liveDot} />
                      <Text style={styles.liveText}>{t("activity.live")}</Text>
                    </View>
                  </View>
                  {booking.driver ? (
                    <View style={styles.driverRow}>
                      <Ionicons name="person-circle-outline" size={19} color={tokens.colors.muted} />
                      <Text style={styles.driverText}>
                        {booking.driver.name} · {booking.driver.vehicle}
                        {booking.driver.rating === null
                          ? ""
                          : ` · ${t("driver.rating")} ${booking.driver.rating.toFixed(1)}`}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.activeFooter}>
                    <Text style={styles.activeFooterText}>{t("activity.track")}</Text>
                    <Ionicons name="arrow-forward" size={17} color={tokens.colors.blue} />
                  </View>
                </TouchableOpacity>
              </Link>
            )}
            {isActive && !activeOrder ? (
              <View style={styles.emptyActive}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="navigate-outline" size={23} color={tokens.colors.blue} />
                </View>
                <Text style={styles.emptyTitle}>{t("activity.noTrips")}</Text>
                <Link href="/" asChild>
                  <TouchableOpacity style={styles.planButton}>
                    <Text style={styles.planButtonText}>{t("activity.planTrip")}</Text>
                  </TouchableOpacity>
                </Link>
              </View>
            )}
          </>
        ) : (
          pastHistory.length ? (
            pastHistory.map((entry) => (
              <View key={entry.id} style={styles.tripCard}>
                <View style={styles.tripIcon}>
                  {entry.kind === "store" ? (
                    <Ionicons
                      name={storeCategoryIcon(entry.storeCategory)}
                      size={24}
                      color={tokens.colors.blue}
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
                      accessibilityLabel="Reorder"
                      onPress={() => handleReorder(entry)}
                      style={[styles.receiptAction, { backgroundColor: tokens.colors.blueSoft }]}
                    >
                      <Ionicons
                        name="repeat-outline"
                        size={15}
                        color={tokens.colors.blue}
                      />
                      <Text style={[styles.receiptActionText, { color: tokens.colors.blue, fontWeight: "700" }]}>
                        Reorder
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyHistory}>
              <Ionicons name="time-outline" size={19} color={tokens.colors.blue} />
              <Text style={styles.emptyHistoryText}>
                {t("activity.completedList")}
              </Text>
            </View>
          )
        )}
        <Text style={styles.disclaimer}>
          {t("activity.sessionNote")}
        </Text>
      </ScrollView>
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
    paddingHorizontal: tokens.spacing.screen,
    marginTop: tokens.spacing.sm,
    gap: 1,
  },
  tabButton: {
    flex: 1,
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: tokens.spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.divider,
    backgroundColor: tokens.colors.surface,
  },
  tabButtonActive: {
    borderBottomColor: tokens.colors.blue,
    borderBottomWidth: 2,
  },
  tabLabel: { color: tokens.colors.textMuted, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  tabLabelActive: { color: tokens.colors.blue },
  activeCard: {
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  activeHeading: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  serviceIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.blueSoft,
  },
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
  driverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingTop: tokens.spacing.md,
  },
  driverText: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize },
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
  emptyActive: {
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  emptyIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: tokens.colors.blueSoft,
  },
  emptyTitle: { color: tokens.colors.text, fontSize: 13, fontWeight: "700" },
  emptyText: { color: tokens.colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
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
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  tripIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.soft,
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
  emptyHistory: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 15,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    ...tokens.shadows.floating,
  },
  emptyHistoryText: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize },
  disclaimer: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.captionSmall.lineHeight,
    marginTop: 5,
  },
});
