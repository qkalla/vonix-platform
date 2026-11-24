import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { CampaignBanner } from "@/components/CampaignBanner";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import {
  fetchDriverDashboard,
  fetchDriverHistory,
  type DriverDashboardData,
  type RecentDriverTrip,
} from "@/services/driverApi";
import {
  fetchMopedCourierDashboard,
  type MopedCourierDashboard,
} from "@/services/courier";
import {
  fetchRestaurantDashboard,
  type RestaurantDashboard,
} from "@/services/restaurantPortal";
import {
  getPartnerRole,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import type { PartnerDashboardView } from "@/components/PartnerDashboardLinks";

type WorkspaceRole = "driver" | "cargo" | "moped" | "shop" | "restaurant";
type DashboardData =
  | DriverDashboardData
  | MopedCourierDashboard
  | RestaurantDashboard;
type DataKind = "driver" | "courier" | "merchant";

const titles: Record<PartnerDashboardView, string> = {
  earnings: "Earnings & payouts",
  rating: "Rating & feedback",
  performance: "Performance",
  documents: "Vehicle documents",
  history: "Delivery history",
  batches: "Active batches",
  equipment: "Equipment",
  analytics: "Store analytics",
  catalog: "Catalog",
  payouts: "Payout settings",
  staff: "Staff management",
};

const viewsByRole: Record<WorkspaceRole, readonly PartnerDashboardView[]> = {
  driver: ["earnings", "history", "rating", "performance", "documents"],
  cargo: ["earnings", "history", "batches", "equipment"],
  moped: ["earnings", "history", "batches", "equipment"],
  shop: ["analytics", "catalog", "payouts", "staff"],
  restaurant: ["analytics", "catalog", "payouts", "staff"],
};

const roleForWorkspace: Record<WorkspaceRole, readonly PartnerRole[]> = {
  driver: ["ride_driver"],
  cargo: ["cargo_driver"],
  moped: ["moped_courier"],
  shop: ["retail_shop", "grocery_store"],
  restaurant: ["restaurant"],
};

const formatAmd = (amount: number) =>
  `${new Intl.NumberFormat("hy-AM", { maximumFractionDigits: 0 }).format(amount)} ֏`;

function isWorkspaceRole(value: string): value is WorkspaceRole {
  return value === "driver" ||
    value === "cargo" ||
    value === "moped" ||
    value === "shop" ||
    value === "restaurant";
}

function isWorkspaceView(value: string): value is PartnerDashboardView {
  return Object.prototype.hasOwnProperty.call(titles, value);
}

function dataKind(role: WorkspaceRole): DataKind {
  if (role === "moped") return "courier";
  if (role === "shop" || role === "restaurant") return "merchant";
  return "driver";
}

function DriverHistoryList({ icon }: { icon: keyof typeof Ionicons.glyphMap }) {
  const { themeColors, styles } = usePartnerStyles();
  const [trips, setTrips] = useState<RecentDriverTrip[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (nextCursor: string | null, append: boolean) => {
    if (append) setLoadingMore(true);
    else setLoading(true);
    try {
      const page = await fetchDriverHistory(nextCursor ?? undefined);
      setTrips((current) => {
        const merged = append ? [...current, ...page.trips] : page.trips;
        const seen = new Set<string>();
        return merged.filter((trip) => {
          if (seen.has(trip.requestId)) return false;
          seen.add(trip.requestId);
          return true;
        });
      });
      setCursor(page.nextCursor);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void load(null, false);
  }, [load]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={themeColors.blue} />
      </View>
    );
  }
  if (failed) {
    return (
      <InfoCard
        title="History unavailable"
        detail="Completed deliveries could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
      />
    );
  }
  return (
    <>
      {trips.length ? (
        trips.map((trip) => (
          <DataRow
            key={trip.requestId}
            title={`${trip.pickupLabel} → ${trip.dropoffLabel}`}
            detail={new Date(trip.completedAt).toLocaleString()}
            value={formatAmd(trip.fareAmd)}
            icon={icon}
          />
        ))
      ) : (
        <InfoCard
          title="No completed deliveries yet"
          detail="Completed deliveries and their fares will appear here after dispatch."
          icon="file-tray-outline"
        />
      )}
      {cursor ? (
        <TouchableOpacity
          style={styles.loadMoreButton}
          onPress={() => void load(cursor, true)}
          disabled={loadingMore}
        >
          {loadingMore ? (
            <ActivityIndicator color={themeColors.blue} />
          ) : (
            <Text style={styles.loadMoreText}>Load older deliveries</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </>
  );
}

export function PartnerDashboardDetail({
  roleValue,
  viewValue,
}: {
  roleValue: string;
  viewValue: string;
}) {
  const { themeColors, styles } = usePartnerStyles();
  const router = useRouter();
  const [partnerRole, setPartnerRole] = useState<PartnerRole | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const role = isWorkspaceRole(roleValue) ? roleValue : null;
  const view = isWorkspaceView(viewValue) ? viewValue : null;

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!role || !view || !viewsByRole[role].includes(view)) {
        setError("This partner workspace page is not available.");
        setLoading(false);
        return;
      }
      try {
        const currentRole = await getPartnerRole();
        if (!currentRole || !roleForWorkspace[role].includes(currentRole)) {
          throw new Error("Sign in with the matching partner account to continue.");
        }
        const kind = dataKind(role);
        const result =
          kind === "driver"
            ? await fetchDriverDashboard()
            : kind === "courier"
              ? await fetchMopedCourierDashboard()
              : await fetchRestaurantDashboard();
        if (active) {
          setPartnerRole(currentRole);
          setDashboard(result);
          setError("");
        }
      } catch (cause) {
        if (!active) return;
        console.error("Could not load partner workspace details.", cause);
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not load this partner workspace page.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [role, view]);

  if (!role || !view || !viewsByRole[role].includes(view)) {
    return (
      <SafeAreaView style={styles.screen}>
        <ScreenHeader title="Workspace unavailable" />
        <InfoCard
          title="Page not found"
          detail="Choose a workspace page from your dashboard."
          icon="alert-circle-outline"
        />
      </SafeAreaView>
    );
  }

  const roleForRoute: WorkspaceRole =
    partnerRole === "cargo_driver"
      ? "cargo"
      : partnerRole === "moped_courier"
        ? "moped"
        : partnerRole === "restaurant"
          ? "restaurant"
          : partnerRole === "retail_shop" || partnerRole === "grocery_store"
            ? "shop"
            : "driver";

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.screen}>
      <ScreenHeader
        title={titles[view]}
        onClose={() => {
          if (roleForRoute === "moped") router.replace("/moped");
          else if (roleForRoute === "restaurant") router.replace("/restaurant");
          else if (roleForRoute === "shop") router.replace("/dashboard");
          else router.replace("/driver/dashboard");
        }}
      />
      <BusinessDemoBanner />
      <CampaignBanner audience="BUSINESS" />
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={themeColors.blue} />
          <Text style={styles.muted}>Loading live partner data…</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.pageIntro}>
            <Text style={styles.pageTitle}>{titles[view]}</Text>
            <Text style={styles.muted}>
              Values on this page are read from your Vonix partner account.
            </Text>
          </View>
          {error ? (
            <InfoCard
              title="Live data unavailable"
              detail={error}
              icon="cloud-offline-outline"
              danger
            />
          ) : dashboard ? (
            <WorkspaceContent role={role} view={view} dashboard={dashboard} />
          ) : null}
          <View style={styles.dataNote}>
            <Ionicons
              name="information-circle-outline"
              size={17}
              color={themeColors.muted}
            />
            <Text style={styles.dataNoteText}>
              Metrics that are not currently exposed by the partner API are not
              estimated or fabricated.
            </Text>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function WorkspaceContent({
  role,
  view,
  dashboard,
}: {
  role: WorkspaceRole;
  view: PartnerDashboardView;
  dashboard: DashboardData;
}) {
  const { styles } = usePartnerStyles();
  const router = useRouter();
  if (dataKind(role) === "driver" && "driver" in dashboard) {
    const driver = dashboard as DriverDashboardData;
    if (view === "earnings") {
      return (
        <>
          <MetricCard
            label="Today’s earnings"
            value={formatAmd(driver.earningsTodayAmd)}
            icon="wallet-outline"
          />
          <MetricCard
            label="Completed trips today"
            value={String(driver.completedTripsToday)}
            icon="car-outline"
          />
          <SectionTitle title="Recent completed trips" />
          {driver.recentTrips.length ? (
            driver.recentTrips.map((trip) => (
              <DataRow
                key={trip.requestId}
                title={`${trip.pickupLabel} → ${trip.dropoffLabel}`}
                detail={new Date(trip.completedAt).toLocaleString()}
                value={formatAmd(trip.fareAmd)}
                icon="navigate-outline"
              />
            ))
          ) : (
            <InfoCard
              title="No completed trips yet"
              detail="Completed trips and their fares will appear here after Vonix dispatch."
              icon="receipt-outline"
            />
          )}
        </>
      );
    }
    if (role === "cargo" && view === "history") {
      return (
        <>
          <MetricCard
            label="Completed cargo trips today"
            value={String(driver.completedTripsToday)}
            icon="cube-outline"
          />
          <SectionTitle title="Delivery history" />
          <DriverHistoryList icon="cube-outline" />
        </>
      );
    }
    if (view === "history") {
      return (
        <>
          <MetricCard
            label="Completed trips today"
            value={String(driver.completedTripsToday)}
            icon="car-outline"
          />
          <SectionTitle title="Trip history" />
          <DriverHistoryList icon="car-sport-outline" />
        </>
      );
    }
    if (role === "cargo" && view === "batches") {
      const jobs = [
        ...(driver.activeJob ? [driver.activeJob] : []),
        ...(driver.queuedJob ? [driver.queuedJob] : []),
      ];
      return (
        <>
          <MetricCard
            label="Active or queued jobs"
            value={String(jobs.length)}
            icon="layers-outline"
          />
          {jobs.length ? (
            jobs.map((job) => (
              <DataRow
                key={job.requestId}
                title={`${job.pickup.label} → ${job.dropoff.label}`}
                detail={`${job.status.replaceAll("_", " ")} · ${job.itemSummary ?? "Cargo delivery"}`}
                value={formatAmd(job.fareAmd)}
                icon="cube-outline"
              />
            ))
          ) : (
            <InfoCard
              title="No active batch"
              detail={
                driver.offers.length
                  ? `${driver.offers.length} live dispatch offer${driver.offers.length === 1 ? "" : "s"} available on the main dashboard.`
                  : "Active cargo jobs and dispatch offers will appear here when available."
              }
              icon="layers-outline"
            />
          )}
        </>
      );
    }
    if (role === "cargo" && view === "equipment") {
      return (
        <>
          <DataRow
            title="Registered vehicle"
            detail={driver.driver.vehicle}
            value={driver.driver.vehicleRegistration ?? "No registration"}
            icon="car-outline"
          />
          <SectionTitle title="Cargo booking classes" />
          <CapacityCard
            title="Small cargo van"
            capacity="Up to 500 kg"
          />
          <CapacityCard
            title="Medium box truck"
            capacity="Up to 1.5 tons"
          />
          <CapacityCard
            title="XL heavy cargo"
            capacity="Large loads, furniture & relocation"
          />
          <Text style={styles.muted}>
            Booking class estimates are shown here. Verified payload capacity
            for your specific vehicle is not available in the partner profile.
          </Text>
        </>
      );
    }
    if (view === "rating") {
      return (
        <>
          <MetricCard
            label="Passenger rating"
            value={
              driver.driver.rating === null || driver.driver.rating === undefined
                ? "Not available"
                : `${driver.driver.rating.toFixed(2)} / 5`
            }
            icon="star-outline"
          />
          <DataRow
            title="Completed trips"
            detail="Lifetime total is not included in the current dashboard response."
            value={String(driver.completedTripsToday)}
            icon="people-outline"
          />
          <InfoCard
            title="Feedback details"
            detail="Written compliments and cancellation rate are not yet provided by the partner API."
            icon="chatbubble-ellipses-outline"
          />
        </>
      );
    }
    if (view === "performance") {
      return (
        <>
          <MetricCard
            label="Trips completed today"
            value={String(driver.completedTripsToday)}
            icon="checkmark-done-outline"
          />
          <MetricCard
            label="Pending live offers"
            value={String(driver.offers.length)}
            icon="radio-outline"
          />
          <DataRow
            title="Current availability"
            detail="Live status from Vonix dispatch"
            value={driver.driver.online ? "Online" : "Offline"}
            icon="power-outline"
          />
          <InfoCard
            title="Acceptance and cancellation rates"
            detail="These rates are not exposed by the current partner API."
            icon="speedometer-outline"
          />
        </>
      );
    }
    return (
      <>
        <DataRow
          title="Vehicle"
          detail={driver.driver.vehicle}
          value={driver.driver.vehicleRegistration ?? "No registration"}
          icon="car-outline"
        />
        <DataRow
          title="Identity verification"
          detail="Vonix account review"
          value={driver.driver.verificationStatus.replaceAll("_", " ")}
          icon="shield-checkmark-outline"
        />
        <DataRow
          title="Liveness"
          detail="Verified through the identity workflow"
          value={driver.driver.livenessStatus.replaceAll("_", " ")}
          icon="scan-outline"
        />
      </>
    );
  }

  if (dataKind(role) === "courier" && "activeDelivery" in dashboard) {
    const courier = dashboard as MopedCourierDashboard;
    if (view === "history") {
      return (
        <>
          <SectionTitle title="Delivery history" />
          <DriverHistoryList icon="bicycle-outline" />
        </>
      );
    }
    if (view === "batches") {
      const deliveries = [
        ...(courier.activeDelivery ? [courier.activeDelivery] : []),
        ...courier.offers,
      ];
      return (
        <>
          <MetricCard
            label="Active delivery"
            value={courier.activeDelivery ? "1" : "0"}
            icon="bicycle-outline"
          />
          <MetricCard
            label="Incoming offers"
            value={String(courier.offers.length)}
            icon="radio-outline"
          />
          {deliveries.length ? (
            deliveries.map((delivery) => (
              <DataRow
                key={delivery.deliveryId}
                title={delivery.restaurant}
                detail={`${delivery.pickup.label} → ${delivery.dropoff.label}`}
                value={formatAmd(delivery.fareAmd)}
                icon="cube-outline"
              />
            ))
          ) : (
            <InfoCard
              title="No active deliveries"
              detail="Active batches and incoming dispatch offers will appear here."
              icon="file-tray-outline"
            />
          )}
        </>
      );
    }
    if (view === "earnings") {
      return (
        <>
          <InfoCard
            title="Earnings ledger unavailable"
            detail="The courier API does not expose completed delivery earnings yet. Active offer fares are not counted as earnings."
            icon="wallet-outline"
          />
          {courier.activeDelivery ? (
            <DataRow
              title="Active delivery fare"
              detail="Earned after delivery completion"
              value={formatAmd(courier.activeDelivery.fareAmd)}
              icon="receipt-outline"
            />
          ) : null}
        </>
      );
    }
    return (
      <>
        <DataRow
          title="Courier approval"
          detail="Vonix document review"
          value={courier.documentsStatus.replaceAll("_", " ")}
          icon="shield-checkmark-outline"
        />
        <DataRow
          title="Vehicle"
          detail="Registered moped and safety equipment"
          value="Review your approved courier profile"
          icon="bicycle-outline"
        />
        <DataRow
          title="Maximum package weight"
          detail="Courier service limit"
          value="20 kg"
          icon="cube-outline"
        />
      </>
    );
  }

  if ("restaurantName" in dashboard) {
    const merchant = dashboard as RestaurantDashboard;
    if (view === "analytics") {
      const orderCounts = merchant.orders.reduce(
        (counts, order) => ({
          ...counts,
          [order.status]: (counts[order.status] ?? 0) + 1,
        }),
        {} as Partial<Record<RestaurantDashboard["orders"][number]["status"], number>>,
      );
      return (
        <>
          <MetricCard
            label="Sales today"
            value={formatAmd(merchant.earningsTodayAmd)}
            icon="wallet-outline"
          />
          <MetricCard
            label="Completed orders today"
            value={String(merchant.ordersToday)}
            icon="receipt-outline"
          />
          <SectionTitle title="Current order pipeline" />
          {(["incoming", "preparing", "ready", "picked_up"] as const).map(
            (status) => (
              <DataRow
                key={status}
                title={status.replaceAll("_", " ")}
                detail="Live orders"
                value={String(orderCounts[status] ?? 0)}
                icon="layers-outline"
              />
            ),
          )}
        </>
      );
    }
    if (view === "catalog") {
      return (
        <>
          <InfoCard
            title="Manage your catalog"
            detail="Edit item availability, descriptions, and AMD prices in the live catalog manager."
            icon="albums-outline"
          />
          <PrimaryAction
            label="Open catalog manager"
            onPress={() => router.push("/restaurant-manager")}
          />
        </>
      );
    }
    return (
      <InfoCard
        title={view === "payouts" ? "Payout controls unavailable" : "Staff controls unavailable"}
        detail={
          view === "payouts"
            ? "The merchant API currently provides sales totals but not payout schedules, cash-out history, or bank-account editing."
            : "Staff invitations and permissions are not currently exposed by the merchant API."
        }
        icon={view === "payouts" ? "card-outline" : "people-outline"}
      />
    );
  }
  return null;
}

function SectionTitle({ title }: { title: string }) {
  const { styles } = usePartnerStyles();
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

function MetricCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { themeColors, styles } = usePartnerStyles();
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Ionicons name={icon} size={19} color={themeColors.blue} />
      </View>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

function DataRow({
  title,
  detail,
  value,
  icon,
}: {
  title: string;
  detail: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { themeColors, styles } = usePartnerStyles();
  return (
    <View style={styles.dataRow}>
      <View style={styles.dataIcon}>
        <Ionicons name={icon} size={18} color={themeColors.blue} />
      </View>
      <View style={styles.dataCopy}>
        <Text style={[styles.rowTitle, styles.capacityHeaderTitle]}>{title}</Text>
        <Text numberOfLines={2} style={styles.muted}>{detail}</Text>
      </View>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function InfoCard({
  title,
  detail,
  icon,
  danger = false,
}: {
  title: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
}) {
  const { themeColors, styles } = usePartnerStyles();
  return (
    <View style={styles.infoCard}>
      <Ionicons
        name={icon}
        size={21}
        color={danger ? themeColors.danger : themeColors.blue}
      />
      <Text style={styles.infoTitle}>{title}</Text>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}

function PrimaryAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { styles } = usePartnerStyles();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={styles.primaryAction}
    >
      <Text style={styles.primaryActionText}>{label}</Text>
      <Ionicons name="arrow-forward" size={17} color={Theme.brand.white} />
    </TouchableOpacity>
  );
}

function CapacityCard({
  title,
  capacity,
}: {
  title: string;
  capacity: string;
}) {
  const { themeColors, styles } = usePartnerStyles();
  return (
    <View style={styles.capacityCard}>
      <View style={styles.capacityHeader}>
        <Ionicons name="cube-outline" size={18} color={themeColors.blue} />
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.capacityValue}>{capacity}</Text>
      </View>
    </View>
  );
}

function usePartnerStyles() {
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  return { themeColors, styles: createStyles(themeColors) };
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: themeColors.background },
  content: { padding: Theme.spacing.lg, gap: Theme.spacing.md, paddingBottom: 40 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: Theme.spacing.md },
  pageIntro: { gap: Theme.spacing.xs, marginBottom: Theme.spacing.xs },
  eyebrow: { color: themeColors.blue, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  pageTitle: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  muted: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  sectionTitle: { marginTop: Theme.spacing.sm, color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  metricCard: {
    minHeight: 128,
    gap: Theme.spacing.xs,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    ...Theme.card,
  },
  metricIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.soft,
  },
  metricValue: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700", fontVariant: ["tabular-nums"] },
  dataRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    ...Theme.card,
  },
  dataIcon: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.soft,
  },
  dataCopy: { flex: 1, gap: Theme.spacing.xxs },
  rowTitle: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  rowValue: { maxWidth: "42%", color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"], textAlign: "right" },
  infoCard: {
    alignItems: "flex-start",
    gap: Theme.spacing.sm,
    padding: Theme.spacing.lg,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    ...Theme.card,
  },
  infoTitle: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  dataNote: { flexDirection: "row", alignItems: "flex-start", gap: Theme.spacing.sm, paddingTop: Theme.spacing.xs },
  dataNoteText: { flex: 1, color: themeColors.muted, fontSize: Theme.typography.metadata.fontSize, lineHeight: Theme.typography.metadata.lineHeight },
  primaryAction: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Theme.spacing.sm,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  primaryActionText: { color: Theme.brand.white, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  capacityCard: {
    gap: Theme.spacing.sm,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
    ...Theme.card,
  },
  centered: {   paddingVertical: Theme.spacing.xxl, alignItems: "center" },
  loadMoreButton: {
    minHeight: Theme.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  loadMoreText: { color: themeColors.blue, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  capacityHeader: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.sm },
  capacityHeaderTitle: { flex: 1 },
  capacityValue: { color: themeColors.blue, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
});
