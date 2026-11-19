import { Ionicons } from "@expo/vector-icons";
import { Link, useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { Theme } from "@/constants/Theme";
import { ScreenHeader } from "@/components/ScreenHeader";
import { MobilityArtwork } from "@/components/MobilityArtwork";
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

const formatAmd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

export default function Activity() {
  const { language, t } = useLanguage();
  const booking = useSelector(selectBooking);
  const service = useSelector(selectService);
  const history = useSelector(selectTripHistory);
  const [serverHistory, setServerHistory] = useState<UnifiedHistoryEntry[]>([]);
  const dispatch = useDispatch();
  const isActive = Boolean(booking.requestId && booking.requestStatus);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      fetchServerTripHistory()
        .then((trips) => {
          if (!cancelled && trips.length) {
            dispatch(mergeStoredTripHistory(trips));
          }
        })
        .catch(() => undefined);
      fetchUnifiedOrderHistory()
        .then((entries) => {
          if (!cancelled) setServerHistory(entries);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }, [dispatch]),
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
      `${entryServiceLabel(entry)} · ${formatAmd(entry.fareAmd)}`,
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

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style="auto" />
      <ScreenHeader
        title={t("activity.title")}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {isActive ? (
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
                  <Ionicons name="person-circle-outline" size={19} color={Theme.colors.muted} />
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
                <Ionicons name="arrow-forward" size={17} color={Theme.colors.blue} />
              </View>
            </TouchableOpacity>
          </Link>
        ) : (
          <View style={styles.emptyActive}>
            <View style={styles.emptyIcon}>
              <Ionicons name="navigate-outline" size={23} color={Theme.colors.blue} />
            </View>
            <Text style={styles.emptyTitle}>{t("activity.noTrips")}</Text>
            <Link href="/" asChild>
              <TouchableOpacity style={styles.planButton}>
                <Text style={styles.planButtonText}>{t("activity.planTrip")}</Text>
              </TouchableOpacity>
            </Link>
          </View>
        )}

        <View style={styles.historyHeading}>
          <Text style={styles.sectionTitle}>{t("activity.recent")}</Text>
          <Text style={styles.countText}>
            {displayHistory.length ? `${displayHistory.length} ${t("activity.savedCount")}` : t("activity.session")}
          </Text>
        </View>
        {displayHistory.length ? (
          displayHistory.map((entry) => (
            <View key={entry.id} style={styles.tripCard}>
              <View style={styles.tripIcon}>
                {entry.kind === "store" ? (
                  <Ionicons
                    name={storeCategoryIcon(entry.storeCategory)}
                    size={24}
                    color={Theme.colors.blue}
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
                  <Text style={styles.tripFare}>{formatAmd(entry.fareAmd)}</Text>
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
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t("activity.shareReceipt")}
                  onPress={() => void shareReceipt(entry)}
                  style={styles.receiptAction}
                >
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={Theme.colors.blue}
                  />
                  <Text style={styles.receiptActionText}>
                    {t("activity.shareReceipt")}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        ) : (
          <View style={styles.emptyHistory}>
            <Ionicons name="time-outline" size={19} color={Theme.colors.amber} />
            <Text style={styles.emptyHistoryText}>
              {t("activity.completedList")}
            </Text>
          </View>
        )}
        <Text style={styles.disclaimer}>
          {t("activity.sessionNote")}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  content: { padding: 20, paddingBottom: 112, gap: 14 },
  header: { marginBottom: 7 },
  eyebrow: {
    color: Theme.colors.blue,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  title: {
    color: Theme.colors.text,
    fontSize: 30,
    fontWeight: "800",
    marginTop: 5,
  },
  subtitle: {
    color: Theme.colors.muted,
    fontSize: 13,
    marginTop: 5,
  },
  activeCard: {
    padding: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  activeHeading: { flexDirection: "row", alignItems: "center", gap: 11 },
  serviceIcon: {
    width: 43,
    height: 43,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.soft,
  },
  activeTitleGroup: { flex: 1 },
  activeService: { color: Theme.colors.text, fontSize: 15, fontWeight: "800" },
  activeStatus: { color: Theme.colors.muted, fontSize: 12, marginTop: 4 },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: Theme.colors.successSoft,
  },
  liveDot: { width: 6, height: 6, borderRadius: 4, backgroundColor: Theme.colors.success },
  liveText: { color: Theme.colors.success, fontSize: 9, fontWeight: "800" },
  driverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingTop: 13,
  },
  driverText: { color: Theme.colors.muted, fontSize: 12 },
  activeFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 13,
    marginTop: 13,
    borderTopWidth: 1,
    borderColor: Theme.colors.border,
  },
  activeFooterText: { color: Theme.colors.blue, fontSize: 12, fontWeight: "700" },
  emptyActive: {
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  emptyIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.soft,
  },
  emptyCopy: { flex: 1 },
  emptyTitle: { color: Theme.colors.text, fontSize: 13, fontWeight: "700" },
  emptyText: { color: Theme.colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 },
  planButton: {
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: Theme.colors.amber,
  },
  planButtonText: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  historyHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  sectionTitle: { color: Theme.colors.text, fontSize: 17, fontWeight: "800" },
  countText: { color: Theme.colors.muted, fontSize: 11 },
  tripCard: {
    flexDirection: "row",
    gap: 11,
    padding: 13,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  tripIcon: {
    width: 37,
    height: 37,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.soft,
  },
  tripMain: { flex: 1 },
  tripTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 5,
  },
  tripService: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
  tripStatus: {
    color: Theme.colors.blue,
    fontSize: 11,
    fontWeight: "700",
    marginTop: 1,
  },
  tripFare: { color: Theme.colors.text, fontSize: 12, fontWeight: "800" },
  tripLocation: { color: Theme.colors.muted, fontSize: 11, marginTop: 3 },
  tripDate: { color: Theme.colors.muted, fontSize: 10, marginTop: 6 },
  receiptAction: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    alignSelf: "flex-start",
    marginTop: 8,
    paddingHorizontal: 10,
    borderRadius: 18,
    backgroundColor: Theme.colors.blueSoft,
  },
  receiptActionText: { color: Theme.colors.blue, fontSize: 11, fontWeight: "700" },
  emptyHistory: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 15,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  emptyHistoryText: { color: Theme.colors.muted, fontSize: 12 },
  disclaimer: {
    color: Theme.colors.muted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 5,
  },
});
