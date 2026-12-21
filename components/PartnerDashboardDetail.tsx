import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { OfflineNotice, ScreenState, Section } from "@/components/ui/kit";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, ScrollView, StyleSheet, Switch, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessDemoBanner } from "@/components/BusinessDemoBanner";
import { CampaignBanner } from "@/components/CampaignBanner";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import {
  fetchDriverDashboard,
  fetchDriverHistory,
  fetchDriverDocuments,
  fetchDriverPayouts,
  type DriverDashboardData,
  type DriverDocument,
  type DriverPayout,
  type RecentDriverTrip,
} from "@/services/driverApi";
import {
  fetchMopedCourierDashboard,
  type MopedCourierDashboard,
} from "@/services/courier";
import {
  addMerchantStaff,
  createMerchantPromotion,
  fetchMerchantAnalytics,
  fetchMerchantFinance,
  fetchMerchantDeliveryPricing,
  fetchMerchantPromotions,
  fetchMerchantReviews,
  fetchMerchantStaff,
  fetchRestaurantDashboard,
  removeMerchantStaff,
  replyToMerchantReview,
  setMerchantPromotionActive,
  setMerchantPromotionSponsored,
  fetchPartnerSupportTickets,
  createPartnerSupportTicket,
  updateMerchantDeliveryPricing,
  type MerchantDeliveryPricing,
  type MerchantDeliveryPricingSettings,
  type PartnerSupportTicket,
  type MerchantAnalytics,
  type MerchantFinance,
  type MerchantPromotion,
  type MerchantReview,
  type MerchantStaffMember,
  type RestaurantDashboard,
} from "@/services/restaurantPortal";
import {
  deleteStoreAccount,
  fetchStoreProfile,
  storeOperatingHours,
  updateStoreProfile,
  type StoreDayKey,
  type StoreHoursWindow,
  type StoreProfile,
  type StoreProfilePatch,
} from "@/services/storeProfile";
import { uploadMerchantImage } from "@/services/media";
import { loadImagePicker } from "@/services/optionalImagePicker";
import { BranchLocationPicker, type PickedBranchLocation } from "@/components/BranchLocationPicker";
import {
  createMerchantBranch,
  deleteMerchantBranch,
  fetchMerchantBranches,
  fetchRestaurantMenu,
  saveMerchantOrganization,
  updateMerchantBranch,
  type MerchantBranch,
  type MerchantOrganizationCategory,
} from "@/services/restaurant";
import {
  getPartnerRole,
  signOutPartner,
  type PartnerRole,
} from "@/services/partnerOnboarding";
import { deactivateBusinessDemo } from "@/services/businessDemo";
import { useAppTheme } from "@/services/theme";
import { APP_LANGUAGES, useLanguage } from "@/services/language";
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
  payouts: "Payouts & settlements",
  staff: "Staff management",
  promotions: "Promotions",
  reviews: "Customer reviews",
  deliveryPricing: "Delivery pricing",
  profile: "Store profile",
  courierDispatch: "Request courier",
};

const viewsByRole: Record<WorkspaceRole, readonly PartnerDashboardView[]> = {
  driver: ["earnings", "history", "payouts", "rating", "performance", "documents"],
  cargo: ["earnings", "history", "batches", "equipment"],
  moped: ["earnings", "history", "batches", "equipment"],
  shop: ["analytics", "catalog", "promotions", "reviews", "deliveryPricing", "payouts", "staff", "profile"],
  restaurant: ["analytics", "catalog", "promotions", "reviews", "deliveryPricing", "payouts", "staff", "profile"],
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
  const { tokens, styles } = usePartnerStyles();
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
    void Promise.resolve().then(() => load(null, false));
  }, [load]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={tokens.colors.textMuted} />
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
            <ActivityIndicator color={tokens.colors.textMuted} />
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
  const { tokens, styles } = usePartnerStyles();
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
          view === "profile"
            ? null
            : kind === "driver"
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
          <ActivityIndicator size="large" color={tokens.colors.textMuted} />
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
          ) : dashboard || view === "profile" ? (
            <WorkspaceContent role={role} view={view} dashboard={dashboard} />
          ) : null}
          <View style={styles.dataNote}>
            <Ionicons
              name="information-circle-outline"
              size={17}
              color={tokens.colors.muted}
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
  dashboard: DashboardData | null;
}) {
  const { styles } = usePartnerStyles();
  const router = useRouter();
  if (view === "profile") {
    return <StoreProfileSection />;
  }
  if (view === "deliveryPricing") {
    return <MerchantDeliveryPricingSection />;
  }
  if (!dashboard) return null;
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
    if (view === "payouts") {
      return <DriverPayoutsSection />;
    }
    if (view === "rating") {
      return (
        <>
          <MetricCard
            label="Passenger rating"
            value={
              driver.driver.rating === null ||
              driver.driver.rating === undefined ||
              !Number.isFinite(driver.driver.rating) ||
              driver.driver.rating <= 0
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
        <DriverDocumentsSection />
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
      return <MerchantAnalyticsSection fallback={merchant} />;
    }
    if (view === "promotions") {
      return <MerchantPromotionsSection />;
    }
    if (view === "reviews") {
      return <MerchantReviewsSection />;
    }
    if (view === "payouts") {
      return <MerchantFinanceSection />;
    }
    if (view === "staff") {
      return <MerchantStaffSection />;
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
    return null;
  }
  return null;
}

function MerchantDeliveryPricingSection() {
  const { tokens, styles } = usePartnerStyles();
  const [pricing, setPricing] = useState<MerchantDeliveryPricing | null>(null);
  const [draft, setDraft] = useState<MerchantDeliveryPricingSettings>({
    deliveryFeeOverrideAmd: null,
    deliveryFreeThresholdAmd: null,
    deliveryPromoFeeAmd: null,
  });
  const [fields, setFields] = useState({ fee: "", freeThreshold: "", promoFee: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const current = await fetchMerchantDeliveryPricing();
      setPricing(current);
      setDraft(current.settings);
      setFields({
        fee: current.settings.deliveryFeeOverrideAmd?.toString() ?? "",
        freeThreshold: current.settings.deliveryFreeThresholdAmd?.toString() ?? "",
        promoFee: current.settings.deliveryPromoFeeAmd?.toString() ?? "",
      });
    } catch (cause) {
      console.error("Could not load merchant delivery pricing.", cause);
      setError(cause instanceof Error ? cause.message : "Could not load delivery pricing.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    const parseOptionalAmount = (value: string, label: string, max: number) => {
      if (!value.trim()) return null;
      const amount = Number(value);
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > max) {
        throw new Error(`${label} must be a whole AMD amount from 0 to ${max}.`);
      }
      return amount;
    };
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const next = {
        deliveryFeeOverrideAmd: parseOptionalAmount(fields.fee, "Delivery fee", 100_000),
        deliveryFreeThresholdAmd: parseOptionalAmount(fields.freeThreshold, "Free-delivery threshold", 10_000_000),
        deliveryPromoFeeAmd: parseOptionalAmount(fields.promoFee, "Promotional delivery fee", 100_000),
      };
      const updated = await updateMerchantDeliveryPricing(next);
      setPricing(updated);
      setDraft(updated.settings);
      setFields({
        fee: updated.settings.deliveryFeeOverrideAmd?.toString() ?? "",
        freeThreshold: updated.settings.deliveryFreeThresholdAmd?.toString() ?? "",
        promoFee: updated.settings.deliveryPromoFeeAmd?.toString() ?? "",
      });
      setNotice("Delivery pricing settings saved.");
    } catch (cause) {
      console.error("Could not save merchant delivery pricing.", cause);
      setError(cause instanceof Error ? cause.message : "Could not save delivery pricing.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: tokens.spacing.lg }}>
      <OfflineNotice />
      <ScreenState
        loading={loading}
        loadingRows={3}
        error={
          error && !pricing
            ? {
                title: "Delivery pricing unavailable",
                description: error,
                onRetry: load,
                retryLabel: "Retry",
              }
            : null
        }
        empty={
          !loading && !error && !pricing
            ? {
                title: "No pricing data",
                description: "Delivery pricing is not currently available for this partner account.",
                icon: "pricetag-outline",
              }
            : null
        }
      >
        {pricing ? (
          <View style={{ gap: tokens.spacing.lg }}>
            <Section
              title="Active delivery rates"
              subtitle="Rates shown here come from your active OPS zones or the global distance rule."
            >
              {pricing.zones.length ? (
                pricing.zones.map((zone) => (
                  <DataRow
                    key={zone.id}
                    title={zone.name}
                    detail={`${zone.includedKm} km included · ${zone.perKmAmd} AMD/km · up to ${zone.maxDeliveryKm} km`}
                    value={`${formatAmd(zone.baseFeeAmd)} base`}
                    icon="map-outline"
                  />
                ))
              ) : (
                <DataRow
                  title="Global distance rate"
                  detail={`${pricing.defaultRule.includedKm} km included · ${pricing.defaultRule.perKmAmd} AMD/km · up to ${pricing.defaultRule.maxDeliveryKm} km`}
                  value={`${formatAmd(pricing.defaultRule.baseFeeAmd)} base`}
                  icon="navigate-outline"
                />
              )}
              {draft.deliveryFeeOverrideAmd !== null ? (
                <DataRow
                  title="Your flat delivery fee"
                  detail="This merchant-funded override is applied to eligible orders."
                  value={formatAmd(draft.deliveryFeeOverrideAmd)}
                  icon="cash-outline"
                />
              ) : null}
            </Section>
            <Section
              title="Merchant-funded offers"
              subtitle="Leave a field empty to use zone pricing without a merchant-funded offer."
            >
              <Text style={styles.muted}>Flat delivery fee override · AMD</Text>
              <TextInput
                accessibilityLabel="Flat delivery fee override in AMD"
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={(fee) => setFields((current) => ({ ...current, fee }))}
                placeholder="Use active zone rate"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={fields.fee}
              />
              <Text style={styles.muted}>Free delivery above order subtotal · AMD</Text>
              <TextInput
                accessibilityLabel="Free delivery threshold in AMD"
                keyboardType="number-pad"
                maxLength={8}
                onChangeText={(freeThreshold) => setFields((current) => ({ ...current, freeThreshold }))}
                placeholder="No merchant-funded threshold"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={fields.freeThreshold}
              />
              <Text style={styles.muted}>Promotional flat delivery fee · AMD</Text>
              <TextInput
                accessibilityLabel="Promotional flat delivery fee in AMD"
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={(promoFee) => setFields((current) => ({ ...current, promoFee }))}
                placeholder="No delivery promotion"
                placeholderTextColor={tokens.colors.muted}
                style={styles.input}
                value={fields.promoFee}
              />
              {error ? <Text style={styles.formError}>{error}</Text> : null}
              {notice ? <Text style={styles.muted}>{notice}</Text> : null}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                onPress={() => void save()}
                style={[styles.primaryAction, saving && { opacity: 0.6 }]}
              >
                {saving ? (
                  <ActivityIndicator color={tokens.colors.onPrimary} />
                ) : (
                  <Text style={styles.primaryActionText}>Save delivery settings</Text>
                )}
              </TouchableOpacity>
            </Section>
          </View>
        ) : null}
      </ScreenState>
    </View>
  );
}

const STORE_DAYS: readonly { key: StoreDayKey; label: string }[] = [
  { key: "mon", label: "Monday" },
  { key: "tue", label: "Tuesday" },
  { key: "wed", label: "Wednesday" },
  { key: "thu", label: "Thursday" },
  { key: "fri", label: "Friday" },
  { key: "sat", label: "Saturday" },
  { key: "sun", label: "Sunday" },
];

const STORE_STATUSES = ["open", "busy", "paused", "closed"] as const;

function storeField(profile: StoreProfile, key: string): string {
  const value = profile.storeSettings[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function StoreProfileSection() {
  const { tokens, styles } = usePartnerStyles();
  const local = storeProfileStyles(tokens);
  const router = useRouter();
  const { appearance, darkMode, setAppearance } = useAppTheme();
  const { language, setLanguage } = useLanguage();
  const [profile, setProfile] = useState<StoreProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"logo" | "banner" | null>(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [mediaError, setMediaError] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerIdNumber, setOwnerIdNumber] = useState("");
  const [legalName, setLegalName] = useState("");
  const [storePhone, setStorePhone] = useState("");
  const [managerPhone, setManagerPhone] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [organizationCategory, setOrganizationCategory] =
    useState<MerchantOrganizationCategory>("FOOD");
  const [shopActivity, setShopActivity] = useState("");
  const [mainAddressPin, setMainAddressPin] = useState<PickedBranchLocation | null>(null);
  const [mainAddressPickerOpen, setMainAddressPickerOpen] = useState(false);
  const [status, setStatus] = useState<(typeof STORE_STATUSES)[number]>("open");
  const [prepMinutes, setPrepMinutes] = useState("");
  const [minOrderAmd, setMinOrderAmd] = useState("");
  const [holidayClosed, setHolidayClosed] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [hours, setHours] = useState<Record<StoreDayKey, StoreHoursWindow>>({
    mon: { open: "09:00", close: "23:00" },
    tue: { open: "09:00", close: "23:00" },
    wed: { open: "09:00", close: "23:00" },
    thu: { open: "09:00", close: "23:00" },
    fri: { open: "09:00", close: "23:00" },
    sat: { open: "09:00", close: "23:00" },
    sun: { open: "09:00", close: "23:00" },
  });
  const [branchName, setBranchName] = useState("");
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null);
  const [branchPickerOpen, setBranchPickerOpen] = useState(false);
  const [branchPin, setBranchPin] = useState<PickedBranchLocation | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [opsBranches, setOpsBranches] = useState<MerchantBranch[]>([]);
  const [opsBranchesLoaded, setOpsBranchesLoaded] = useState(false);
  const [expandedBranchId, setExpandedBranchId] = useState<string | null>(null);
  const [branchHoursDraft, setBranchHoursDraft] = useState<
    Record<string, Record<StoreDayKey, StoreHoursWindow>>
  >({});
  const [catalogItems, setCatalogItems] = useState<
    { id: string; name: string }[]
  >([]);
  const [branchBusyId, setBranchBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const next = await fetchStoreProfile();
    setProfile(next);
    setOrganizationName(next.businessName);
    setOrganizationCategory(
      ["FOOD", "GROCERY", "PHARMACY", "SHOP", "BEAUTY"].includes(next.category)
        ? (next.category as MerchantOrganizationCategory)
        : "FOOD",
    );
    setShopActivity(storeField(next, "shopActivity"));
    setOwnerFullName(storeField(next, "ownerFullName"));
    setOwnerIdNumber(storeField(next, "ownerIdNumber"));
    setLegalName(storeField(next, "legalName"));
    setStorePhone(storeField(next, "storePhone"));
    setManagerPhone(storeField(next, "managerPhone"));
    setBusinessEmail(storeField(next, "businessEmail"));
    const savedStatus = storeField(next, "status");
    setStatus(
      (STORE_STATUSES as readonly string[]).includes(savedStatus)
        ? (savedStatus as (typeof STORE_STATUSES)[number])
        : "open",
    );
    setPrepMinutes(String(storeField(next, "averagePrepMinutes") || ""));
    setMinOrderAmd(String(storeField(next, "minOrderAmd") || ""));
    setHolidayClosed(storeField(next, "holidayClosed") === "true" || next.storeSettings.holidayClosed === true);
    setLogoUrl(storeField(next, "logoUrl") || next.imageUrl);
    setCoverUrl(storeField(next, "coverImageUrl"));
    const savedHours = storeOperatingHours(next);
    setHours((current) => {
      const merged = { ...current };
      for (const day of STORE_DAYS) {
        const window = savedHours[day.key];
        if (window) merged[day.key] = window;
      }
      return merged;
    });
    // Per-branch ops data: all branches (incl. paused) + catalog items for
    // the daily availability editor. Failures here must not break the page.
    try {
      const [branches, sections] = await Promise.all([
        fetchMerchantBranches(),
        fetchRestaurantMenu(),
      ]);
      setOpsBranches(branches);
      setOpsBranchesLoaded(true);
      setCatalogItems(
        sections.flatMap((section) =>
          section.items.map((item) => ({ id: item.id, name: item.name })),
        ),
      );
    } catch {
      // Branch ops are optional; the profile still renders without them.
    }
  }, []);

  useEffect(() => {
    let active = true;
    setFailed(false);
    setLoadError("");
    reload()
      .catch((cause: unknown) => {
        if (!active) return;
        setLoadError(
          cause instanceof Error ? cause.message : "Unknown error",
        );
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [reload]);

  const retryLoad = () => {
    setProfile(null);
    setFailed(false);
    setLoadError("");
    reload().catch((cause: unknown) => {
      setLoadError(
        cause instanceof Error ? cause.message : "Unknown error",
      );
      setFailed(true);
    });
  };

  const save = async (
    patch: StoreProfilePatch,
    successText: string,
  ): Promise<boolean> => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await updateStoreProfile(patch);
      await reload();
      setNotice(successText);
      Alert.alert("Saved", successText, [{ text: "Done" }]);
      return true;
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not save the store profile.";
      setError(message);
      Alert.alert("Could not save", message, [{ text: "Done" }]);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveOrganization = async () => {
    if (!profile) return;
    const address = mainAddressPin?.address ?? profile.address;
    const latitude = mainAddressPin?.latitude ?? profile.latitude;
    const longitude = mainAddressPin?.longitude ?? profile.longitude;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await saveMerchantOrganization(
        {
          businessName: organizationName.trim(),
          category: organizationCategory,
          address,
          latitude,
          longitude,
          ...(organizationCategory === "SHOP" ? { shopActivity: shopActivity.trim() } : {}),
        },
        true,
      );
      setProfile((current) =>
        current
          ? {
              ...current,
              businessName: saved.businessName,
              category: saved.category,
              address: saved.address,
              latitude: saved.latitude,
              longitude: saved.longitude,
              storeSettings: {
                ...current.storeSettings,
                shopActivity: saved.shopActivity,
              },
            }
          : current,
      );
      setOrganizationName(saved.businessName);
      setOrganizationCategory(saved.category);
      setShopActivity(saved.shopActivity ?? "");
      setMainAddressPin(null);
      await reload();
      setNotice("Organization profile saved.");
      Alert.alert("Saved", "Organization profile saved.", [{ text: "Done" }]);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not save organization details.";
      setError(message);
      Alert.alert("Could not save", message, [{ text: "Done" }]);
    } finally {
      setSaving(false);
    }
  };

  const patchBranch = async (
    branchId: string,
    patch: Parameters<typeof updateMerchantBranch>[1],
    successText: string,
  ) => {
    setBranchBusyId(branchId);
    setError("");
    setNotice("");
    try {
      const updated = await updateMerchantBranch(branchId, patch);
      setOpsBranches((current) =>
        current.map((branch) => (branch.id === branchId ? updated : branch)),
      );
      setNotice(successText);
      Alert.alert("Saved", successText, [{ text: "Done" }]);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Could not update the branch.";
      setError(message);
      Alert.alert("Could not save", message, [{ text: "Done" }]);
    } finally {
      setBranchBusyId(null);
    }
  };

  const branchHoursFor = (branch: MerchantBranch) => {
    const draft = branchHoursDraft[branch.id];
    if (draft) return draft;
    const fallback = { ...hours };
    const saved = branch.operatingHours;
    const merged = { ...fallback };
    if (saved && typeof saved === "object") {
      for (const day of STORE_DAYS) {
        const win = (saved as Record<string, unknown>)[day.key];
        if (
          win &&
          typeof win === "object" &&
          typeof (win as { open?: unknown }).open === "string" &&
          typeof (win as { close?: unknown }).close === "string"
        ) {
          merged[day.key] = {
            open: (win as { open: string }).open,
            close: (win as { close: string }).close,
          };
        }
      }
    }
    return merged;
  };

  const toggleBranchItem = (branch: MerchantBranch, itemId: string) => {
    const current = branch.itemAvailability?.[itemId];
    const nextAvailable = current?.available === false ? true : false;
    const map = { ...(branch.itemAvailability ?? {}) };
    map[itemId] = {
      ...current,
      available: nextAvailable,
      ...(current?.stock !== undefined ? { stock: current.stock } : {}),
    };
    void patchBranch(
      branch.id,
      { itemAvailability: map },
      nextAvailable ? "Item marked available today." : "Item marked unavailable today.",
    );
  };

  const pickMedia = async (kind: "logo" | "banner") => {
    if (uploading !== null || saving) return;
    setUploading(kind);
    setError("");
    setMediaError("");
    setNotice("");
    setUploadStatus("Requesting photo library access…");
    try {
      const ImagePicker = await loadImagePicker();
      if (!ImagePicker) {
        throw new Error("Photo uploads are unavailable in this app build.");
      }
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        const message = perm.canAskAgain
          ? "Photo library access is needed to update store media."
          : "Photo library access is disabled. Enable it in Settings to upload store media.";
        setError(message);
        setMediaError(message);
        setUploadStatus("");
        if (!perm.canAskAgain) {
          Alert.alert("Photo access is off", message, [
            { text: "Not now", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => {
                void Linking.openSettings().catch((cause: unknown) => {
                  console.warn("Could not open photo permissions in Settings.", cause);
                });
              },
            },
          ]);
        }
        return;
      }
      setUploadStatus("Choose a photo to upload.");
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.75,
        exif: false,
        allowsEditing: kind === "logo",
        aspect: kind === "logo" ? [1, 1] : [16, 9],
      });
      const asset = result.canceled ? null : result.assets?.[0];
      if (!asset?.uri) {
        setUploadStatus("");
        return;
      }
      setUploadStatus("Uploading image to secure storage…");
      const url = await uploadMerchantImage({ kind, fileUri: asset.uri });
      setUploadStatus("Saving image to your business profile…");
      let saved: boolean;
      if (kind === "logo") {
        setLogoUrl(url);
        saved = await save({ logoUrl: url }, "Store logo updated.");
      } else {
        setCoverUrl(url);
        saved = await save({ coverImageUrl: url }, "Cover banner updated.");
      }
      setUploadStatus(saved ? "Upload complete." : "Image uploaded, but profile saving failed.");
      if (!saved) setMediaError("The image uploaded, but your business profile was not updated.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not upload store media.";
      setError(message);
      setMediaError(message);
      setUploadStatus("");
    } finally {
      setUploading(null);
    }
  };

  const leaveApp = async () => {
    try {
      await signOutPartner();
    } catch (cause) {
      console.error("Partner sign-out failed.", cause);
    }
    try {
      await deactivateBusinessDemo();
    } catch (cause) {
      console.error("Could not clear the Business demo marker.", cause);
    }
    router.replace("/driver");
  };

  const confirmDeleteAccount = async () => {
    if (!deletePassword) {
      setError("Enter your account password to delete this store account.");
      return;
    }
    setDeleteBusy(true);
    setError("");
    try {
      await deleteStoreAccount(deletePassword);
      await leaveApp();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not delete the account. Try again.",
      );
      setDeleteBusy(false);
    }
  };

  const addBranch = async () => {
    if (branchName.trim().length < 2 || !branchPin) {
      setError("Enter a branch name and pick its location on the map.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (editingBranchId) {
        const updated = await updateMerchantBranch(editingBranchId, {
          name: branchName.trim(),
          address: branchPin.address,
          latitude: branchPin.latitude,
          longitude: branchPin.longitude,
        });
        setOpsBranches((current) =>
          current.map((branch) => branch.id === updated.id ? updated : branch),
        );
        setOpsBranchesLoaded(true);
      } else {
        const created = await createMerchantBranch({
          name: branchName.trim(),
          address: branchPin.address,
          latitude: branchPin.latitude,
          longitude: branchPin.longitude,
        });
        setOpsBranches((current) => [...current, created]);
        setOpsBranchesLoaded(true);
      }
      setBranchName("");
      setBranchPin(null);
      setEditingBranchId(null);
      const message = editingBranchId ? "Branch updated." : "Branch added.";
      setNotice(message);
      Alert.alert("Saved", message, [{ text: "Done" }]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save the branch.";
      setError(message);
      Alert.alert("Could not save", message, [{ text: "Done" }]);
    } finally {
      setSaving(false);
    }
  };

  const editBranch = (branch: MerchantBranch) => {
    setEditingBranchId(branch.id);
    setBranchName(branch.name);
    setBranchPin({
      address: branch.address,
      latitude: branch.latitude,
      longitude: branch.longitude,
    });
  };

  const confirmDeleteBranch = (branch: MerchantBranch) => {
    Alert.alert(
      "Delete branch?",
      "Branches with active orders cannot be deleted.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setBranchBusyId(branch.id);
            void deleteMerchantBranch(branch.id)
              .then(() => {
                setOpsBranches((current) => current.filter((entry) => entry.id !== branch.id));
                setOpsBranchesLoaded(true);
                setNotice("Branch deleted.");
                Alert.alert("Deleted", "Branch deleted.", [{ text: "Done" }]);
              })
              .catch((cause: unknown) => {
                const message =
                  cause instanceof Error ? cause.message : "Could not delete the branch.";
                setError(message);
                Alert.alert("Could not delete", message, [{ text: "Done" }]);
              })
              .finally(() => setBranchBusyId(null));
          },
        },
      ],
    );
  };

  if (failed) {
    return (
      <View>
        <InfoCard
          title="Store profile unavailable"
          detail={`Your storefront profile could not be loaded.${loadError ? ` ${loadError}` : ""} Check your connection and try again.`}
          icon="cloud-offline-outline"
          danger
        />
        <PrimaryAction label="Retry" onPress={retryLoad} />
      </View>
    );
  }
  if (!profile) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={tokens.colors.textMuted} />
      </View>
    );
  }

  const field = (label: string, value: string, onChange: (v: string) => void, opts?: { keyboard?: "default" | "phone-pad" | "email-address" | "number-pad"; placeholder?: string }) => (
    <View style={local.fieldWrap} key={label}>
      <Text style={local.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={opts?.placeholder ?? label}
        placeholderTextColor={tokens.colors.muted}
        keyboardType={opts?.keyboard ?? "default"}
        autoCapitalize="none"
        style={local.input}
      />
    </View>
  );
  const editedBranch = opsBranches.find((branch) => branch.id === editingBranchId);

  return (
    <>
      <InfoCard
        title={profile.businessName || "Your store"}
        detail={`${profile.category} · ${profile.address || "Location pending"}`}
        icon="storefront-outline"
      />

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Organization profile</Text>
        {field("Organization / store name", organizationName, setOrganizationName)}
        <Text style={local.fieldLabel}>CATEGORY / VERTICAL</Text>
        <View style={local.chipRow}>
          {([
            ["FOOD", "Restaurant"],
            ["GROCERY", "Grocery / Market"],
            ["PHARMACY", "Pharmacy"],
            ["SHOP", "Shop"],
            ["BEAUTY", "Beauty"],
          ] as const).map(([category, label]) => (
            <TouchableOpacity
              key={category}
              accessibilityRole="radio"
              accessibilityState={{ selected: organizationCategory === category }}
              onPress={() => setOrganizationCategory(category)}
              style={[local.chip, organizationCategory === category && local.chipActive]}
            >
              <Text style={[local.chipText, organizationCategory === category && local.chipTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {organizationCategory === "SHOP"
          ? field("Shop activity", shopActivity, setShopActivity, { placeholder: "Select or enter shop activity" })
          : null}
        <View style={local.infoRow}>
          <View style={local.infoCopy}>
            <Text style={styles.rowTitle}>Main address</Text>
            <Text numberOfLines={2} style={styles.muted}>
              {mainAddressPin?.address ?? profile.address}
            </Text>
          </View>
          <PrimaryAction
            label={mainAddressPin ? "Repin address" : "Choose address"}
            onPress={() => setMainAddressPickerOpen(true)}
          />
        </View>
        <PrimaryAction
          label="Save organization profile"
          disabled={saving}
          onPress={() => void saveOrganization()}
        />
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Branding</Text>
        <View style={local.mediaRow}>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={uploading !== null || saving}
            onPress={() => void pickMedia("logo")}
            style={local.logoBox}
          >
            {logoUrl ? (
              <Image source={{ uri: logoUrl }} style={local.logoImage} resizeMode="contain" />
            ) : (
              <Ionicons name="image-outline" size={26} color={tokens.colors.muted} />
            )}
            {uploading === "logo" ? <ActivityIndicator color={tokens.colors.textMuted} style={local.mediaSpinner} /> : null}
          </TouchableOpacity>
          <View style={local.mediaCopy}>
            <Text style={styles.rowTitle}>Store logo</Text>
            <Text style={styles.muted}>Square image, shown in the Vonix consumer app.</Text>
            <PrimaryAction
              label={uploading === "logo" ? "Uploading logo…" : logoUrl ? "Replace logo" : "Upload logo"}
              disabled={uploading !== null || saving}
              onPress={() => void pickMedia("logo")}
            />
          </View>
        </View>
        <View style={local.bannerBox}>
          {coverUrl ? (
            <Image source={{ uri: coverUrl }} style={local.bannerImage} resizeMode="cover" />
          ) : (
            <View style={[local.bannerImage, local.bannerPlaceholder]}>
              <Ionicons name="image-outline" size={26} color={tokens.colors.muted} />
            </View>
          )}
          {uploading === "banner" ? <ActivityIndicator color={tokens.colors.textMuted} style={local.mediaSpinner} /> : null}
        </View>
        <PrimaryAction
          label={uploading === "banner" ? "Uploading cover…" : coverUrl ? "Replace cover banner" : "Upload cover banner"}
          disabled={uploading !== null || saving}
          onPress={() => void pickMedia("banner")}
        />
        {uploadStatus ? (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            {uploadStatus}
          </Text>
        ) : null}
        {mediaError ? (
          <Text accessibilityRole="alert" style={styles.formError}>
            {mediaError}
          </Text>
        ) : null}
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Owner & legal</Text>
        {field("Owner full name", ownerFullName, setOwnerFullName)}
        {field("Owner ID", ownerIdNumber, setOwnerIdNumber)}
        {field("Business legal name", legalName, setLegalName)}
        <View style={local.infoRow}>
          <View style={local.infoCopy}>
            <Text style={local.fieldLabel}>Tax ID / TIN (ՀՎՀԿ)</Text>
            <Text style={styles.rowTitle}>{profile.taxRegistrationNumber || "Not provided"}</Text>
          </View>
          <View style={[local.badge, profile.isVerified ? local.badgeOk : local.badgeWarn]}>
            <Text style={[local.badgeText, profile.isVerified ? local.badgeOkText : local.badgeWarnText]}>
              {profile.isVerified ? "KYC verified" : profile.verificationStatus}
            </Text>
          </View>
        </View>
        <PrimaryAction
          label="Save owner & legal info"
          onPress={() => void save({
            ownerFullName: ownerFullName.trim() || null,
            ownerIdNumber: ownerIdNumber.trim() || null,
            legalName: legalName.trim() || null,
          }, "Owner & legal info saved.")}
        />
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Contacts</Text>
        {field("Public store phone", storePhone, setStorePhone, { keyboard: "phone-pad" })}
        {field("Manager phone", managerPhone, setManagerPhone, { keyboard: "phone-pad" })}
        {field("Business email", businessEmail, setBusinessEmail, { keyboard: "email-address" })}
        <PrimaryAction
          label="Save contacts"
          onPress={() => void save({
            storePhone: storePhone.trim() || null,
            managerPhone: managerPhone.trim() || null,
            businessEmail: businessEmail.trim() || null,
          }, "Contacts saved.")}
        />
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Operations</Text>
        <Text style={local.fieldLabel}>STORE STATUS</Text>
        <View style={local.chipRow}>
          {STORE_STATUSES.map((entry) => (
            <TouchableOpacity
              key={entry}
              accessibilityRole="button"
              onPress={() => setStatus(entry)}
              style={[local.chip, status === entry && local.chipActive]}
            >
              <Text style={[local.chipText, status === entry && local.chipTextActive]}>
                {entry === "open" ? "Store is open" : entry === "busy" ? "Busy" : entry === "paused" ? "Paused" : "Closed"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={local.twoCol}>
          {field("Avg prep / packing (min)", prepMinutes, setPrepMinutes, { keyboard: "number-pad", placeholder: "e.g. 25" })}
          {field("Minimum order (AMD)", minOrderAmd, setMinOrderAmd, { keyboard: "number-pad", placeholder: "e.g. 1000" })}
        </View>
        <View style={local.toggleRow}>
          <View style={local.infoCopy}>
            <Text style={styles.rowTitle}>Holiday closed</Text>
            <Text style={styles.muted}>Pause all ordering for holidays.</Text>
          </View>
          <TouchableOpacity
            accessibilityRole="switch"
            accessibilityState={{ checked: holidayClosed }}
            onPress={() => setHolidayClosed((v) => !v)}
            style={[local.toggle, holidayClosed && local.toggleOn]}
          >
            <View style={[local.toggleKnob, holidayClosed && local.toggleKnobOn]} />
          </TouchableOpacity>
        </View>
        <PrimaryAction
          label="Save operations"
          onPress={() => {
            const prep = Number(prepMinutes);
            const minOrder = Number(minOrderAmd);
            if (
              (prepMinutes.trim() && !Number.isFinite(prep)) ||
              (minOrderAmd.trim() && !Number.isFinite(minOrder))
            ) {
              setError("Prep time and minimum order must be whole numbers.");
              return;
            }
            const patch: StoreProfilePatch = { status, holidayClosed };
            if (prepMinutes.trim()) {
              patch.averagePrepMinutes = Math.min(180, Math.max(5, Math.round(prep)));
            }
            if (minOrderAmd.trim()) {
              patch.minOrderAmd = Math.min(100000, Math.max(0, Math.round(minOrder)));
            }
            void save(patch, "Operations saved.");
          }}
        />
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Opening hours</Text>
        {STORE_DAYS.map((day) => (
          <View key={day.key} style={local.dayRow}>
            <Text style={local.dayLabel}>{day.label}</Text>
            <TextInput
              value={hours[day.key].open}
              onChangeText={(v) => setHours((c) => ({ ...c, [day.key]: { ...c[day.key], open: v } }))}
              placeholder="09:00"
              placeholderTextColor={tokens.colors.muted}
              style={local.timeInput}
            />
            <Text style={styles.muted}>–</Text>
            <TextInput
              value={hours[day.key].close}
              onChangeText={(v) => setHours((c) => ({ ...c, [day.key]: { ...c[day.key], close: v } }))}
              placeholder="23:00"
              placeholderTextColor={tokens.colors.muted}
              style={local.timeInput}
            />
          </View>
        ))}
        <PrimaryAction
          label="Save opening hours"
          onPress={() => {
            const valid = STORE_DAYS.every(
              (day) =>
                /^\d{2}:\d{2}$/.test(hours[day.key].open) &&
                /^\d{2}:\d{2}$/.test(hours[day.key].close),
            );
            if (!valid) {
              setError("Use HH:MM format for every opening and closing time.");
              return;
            }
            void save({ operatingHours: hours }, "Opening hours saved.");
          }}
        />
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>Branches</Text>
        {(opsBranchesLoaded ? opsBranches : profile.branches).map((branch) => {
          const ops = "openStatus" in branch ? (branch as MerchantBranch) : null;
          const expanded = expandedBranchId === branch.id;
          const busy = branchBusyId === branch.id;
          const status = ops?.openStatus ?? "open";
          const hoursDraft = ops ? branchHoursFor(ops) : null;
          return (
            <View key={branch.id} style={local.branchCard}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() =>
                  setExpandedBranchId(expanded ? null : branch.id)
                }
                style={local.branchHeader}
              >
                <View style={local.infoCopy}>
                  <View style={local.branchTitleRow}>
                    <Text style={styles.rowTitle}>{branch.name}</Text>
                    {ops?.district ? (
                      <View style={local.districtChip}>
                        <Text style={local.districtChipText}>{ops.district}</Text>
                      </View>
                    ) : null}
                    {ops?.openNow !== undefined ? (
                      <View
                        style={[
                          local.openDot,
                          { backgroundColor: ops.openNow ? tokens.colors.success : tokens.colors.textMuted },
                        ]}
                      />
                    ) : null}
                  </View>
                  <Text numberOfLines={1} style={styles.muted}>
                    {branch.address}
                  </Text>
                </View>
                <Ionicons
                  name={expanded ? "chevron-up" : "chevron-down"}
                  size={18}
                  color={tokens.colors.muted}
                />
              </TouchableOpacity>

              {expanded && ops ? (
                <View style={local.branchBody}>
                  <View style={local.chipRow}>
                    <PrimaryAction
                      label="Edit branch"
                      onPress={() => editBranch(ops)}
                    />
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => confirmDeleteBranch(ops)}
                      style={local.chip}
                    >
                      <Text style={[local.chipText, { color: tokens.colors.danger }]}>
                        Delete branch
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View style={local.chipRow}>
                    {(["open", "busy", "paused", "closed"] as const).map(
                      (entry) => (
                        <TouchableOpacity
                          key={entry}
                          accessibilityRole="button"
                          disabled={busy}
                          onPress={() =>
                            void patchBranch(
                              branch.id,
                              { openStatus: entry },
                              `Branch set to ${entry}.`,
                            )
                          }
                          style={[
                            local.chip,
                            status === entry && local.chipActive,
                          ]}
                        >
                          <Text style={styles.rowTitle}>{entry}</Text>
                        </TouchableOpacity>
                      ),
                    )}
                  </View>
                  <View style={local.toggleRow}>
                    <View style={local.infoCopy}>
                      <Text style={styles.rowTitle}>Branch active</Text>
                      <Text style={styles.muted}>
                        Inactive branches never receive orders.
                      </Text>
                    </View>
                    <Switch
                      accessibilityLabel={`${branch.name} active`}
                      disabled={busy}
                      onValueChange={(enabled) =>
                        void patchBranch(
                          branch.id,
                          { isActive: enabled },
                          enabled ? "Branch activated." : "Branch paused.",
                        )
                      }
                      thumbColor={tokens.colors.onPrimary}
                      trackColor={{
                        false: tokens.colors.border,
                        true: tokens.colors.monochrome,
                      }}
                      value={branch.isActive}
                    />
                  </View>

                  <Text style={local.fieldLabel}>BRANCH HOURS (OPTIONAL)</Text>
                  {STORE_DAYS.map((day) => (
                    <View key={day.key} style={local.dayRow}>
                      <Text style={local.dayLabel}>{day.label}</Text>
                      <TextInput
                        value={hoursDraft?.[day.key]?.open ?? ""}
                        onChangeText={(v) =>
                          setBranchHoursDraft((current) => ({
                            ...current,
                            [branch.id]: {
                              ...(current[branch.id] ?? branchHoursFor(ops)),
                              [day.key]: {
                                ...(current[branch.id]?.[day.key] ??
                                  branchHoursFor(ops)[day.key]),
                                open: v,
                              },
                            },
                          }))
                        }
                        placeholder="09:00"
                        placeholderTextColor={tokens.colors.muted}
                        style={local.timeInput}
                      />
                      <Text style={styles.muted}>–</Text>
                      <TextInput
                        value={hoursDraft?.[day.key]?.close ?? ""}
                        onChangeText={(v) =>
                          setBranchHoursDraft((current) => ({
                            ...current,
                            [branch.id]: {
                              ...(current[branch.id] ?? branchHoursFor(ops)),
                              [day.key]: {
                                ...(current[branch.id]?.[day.key] ??
                                  branchHoursFor(ops)[day.key]),
                                close: v,
                              },
                            },
                          }))
                        }
                        placeholder="23:00"
                        placeholderTextColor={tokens.colors.muted}
                        style={local.timeInput}
                      />
                    </View>
                  ))}
                  <PrimaryAction
                    label="Save branch hours"
                    onPress={() => {
                      const draft = branchHoursFor(ops);
                      const valid = STORE_DAYS.every(
                        (day) =>
                          /^\d{2}:\d{2}$/.test(draft[day.key].open) &&
                          /^\d{2}:\d{2}$/.test(draft[day.key].close),
                      );
                      if (!valid) {
                        setError("Use HH:MM format for every branch hour.");
                        return;
                      }
                      void patchBranch(
                        branch.id,
                        { operatingHours: draft },
                        "Branch hours saved.",
                      );
                    }}
                  />

                  {catalogItems.length > 0 ? (
                    <>
                      <Text style={local.fieldLabel}>
                        ITEMS AVAILABLE TODAY
                      </Text>
                      {catalogItems.slice(0, 60).map((item) => {
                        const entry = ops.itemAvailability?.[item.id];
                        const available =
                          entry?.available !== false &&
                          !(typeof entry?.stock === "number" && entry.stock <= 0);
                        return (
                          <View key={item.id} style={local.itemAvailRow}>
                            <Text
                              numberOfLines={1}
                              style={[styles.rowTitle, { flex: 1 }]}
                            >
                              {item.name}
                            </Text>
                            <Switch
                              accessibilityLabel={`${item.name} available today`}
                              disabled={busy}
                              onValueChange={() =>
                                toggleBranchItem(ops, item.id)
                              }
                              thumbColor={tokens.colors.onPrimary}
                              trackColor={{
                                false: tokens.colors.border,
                                true: tokens.colors.monochrome,
                              }}
                              value={available}
                            />
                          </View>
                        );
                      })}
                    </>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
        {field(editingBranchId ? "Branch name" : "New branch name", branchName, setBranchName, { placeholder: "Branch name" })}
        <View style={local.infoRow}>
          <View style={local.infoCopy}>
            <Text style={styles.rowTitle}>{branchPin ? "Location pinned" : "Branch location"}</Text>
            <Text numberOfLines={2} style={styles.muted}>
              {branchPin?.address ?? "Pick the exact spot on the map."}
            </Text>
          </View>
          <PrimaryAction
            label={branchPin ? "Repin" : "Pick on map"}
            onPress={() => setBranchPickerOpen(true)}
          />
        </View>
          <PrimaryAction
            label={editingBranchId ? "Save branch changes" : "Add branch"}
            disabled={saving}
            onPress={() => void addBranch()}
          />
          {editingBranchId ? (
            <PrimaryAction
              label="Cancel branch edit"
              onPress={() => {
                setEditingBranchId(null);
                setBranchName("");
                setBranchPin(null);
              }}
            />
          ) : null}
      </View>

      <View style={local.card}>
        <Text style={styles.sectionTitle}>App preferences</Text>
        <View style={local.toggleRow}>
          <View style={local.infoCopy}>
            <Text style={styles.rowTitle}>Dark mode</Text>
            <Text style={styles.muted}>Switch the Vonix Business theme.</Text>
          </View>
          <Switch
            accessibilityLabel="Dark mode"
            onValueChange={(enabled) => void setAppearance(enabled ? "dark" : "light")}
            thumbColor={tokens.colors.onPrimary}
            trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
            value={appearance === "dark" || darkMode}
          />
        </View>
        <View style={local.fieldWrap}>
          <Text style={local.fieldLabel}>LANGUAGE</Text>
          <View style={local.chipRow}>
            {APP_LANGUAGES.map((item) => (
              <TouchableOpacity
                key={item.code}
                accessibilityRole="button"
                accessibilityState={{ selected: language === item.code }}
                onPress={() => void setLanguage(item.code)}
                style={[local.chip, language === item.code && local.chipActive]}
              >
                <Text style={[local.chipText, language === item.code && local.chipTextActive]}>
                  {item.nativeLabel}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => void leaveApp()}
          style={local.dangerButton}
        >
          <Ionicons name="log-out-outline" size={18} color={tokens.colors.danger} />
          <Text style={local.dangerButtonText}>Sign out</Text>
        </TouchableOpacity>
        {!deleteOpen ? (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              setDeleteOpen(true);
              setError("");
            }}
            style={local.dangerButton}
          >
            <Ionicons name="trash-outline" size={18} color={tokens.colors.danger} />
            <Text style={local.dangerButtonText}>Delete account</Text>
          </TouchableOpacity>
        ) : (
          <View style={local.deleteBox}>
            <Text style={styles.rowTitle}>Delete this store account?</Text>
            <Text style={styles.muted}>
              This signs you out, closes the storefront and permanently deletes the
              account after review. Enter your password to confirm.
            </Text>
            <TextInput
              value={deletePassword}
              onChangeText={setDeletePassword}
              placeholder="Account password"
              placeholderTextColor={tokens.colors.muted}
              secureTextEntry
              autoCapitalize="none"
              style={local.input}
            />
            <View style={local.deleteActions}>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={deleteBusy}
                onPress={() => {
                  setDeleteOpen(false);
                  setDeletePassword("");
                }}
                style={local.secondaryButton}
              >
                <Text style={local.secondaryButtonText}>Keep account</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={deleteBusy}
                onPress={() => void confirmDeleteAccount()}
                style={[local.secondaryButton, local.deleteConfirm]}
              >
                {deleteBusy ? (
                  <ActivityIndicator color={tokens.colors.onPrimary} size="small" />
                ) : (
                  <Text style={local.deleteConfirmText}>Delete permanently</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {notice ? <InfoCard title="Saved" detail={notice} icon="checkmark-circle-outline" /> : null}
      {error ? <InfoCard title="Could not save" detail={error} icon="alert-circle-outline" danger /> : null}

      <BranchLocationPicker
        initialCoordinate={
          editedBranch
            ? { lat: editedBranch.latitude, lng: editedBranch.longitude }
            : profile
              ? { lat: profile.latitude, lng: profile.longitude }
              : null
        }
        visible={branchPickerOpen}
        onCancel={() => setBranchPickerOpen(false)}
        onConfirm={(location) => {
          setBranchPin(location);
          setBranchPickerOpen(false);
        }}
      />
      <BranchLocationPicker
        initialCoordinate={
          mainAddressPin && profile
            ? { lat: mainAddressPin.latitude, lng: mainAddressPin.longitude }
            : profile
              ? { lat: profile.latitude, lng: profile.longitude }
              : null
        }
        visible={mainAddressPickerOpen}
        onCancel={() => setMainAddressPickerOpen(false)}
        onConfirm={(location) => {
          setMainAddressPin(location);
          setMainAddressPickerOpen(false);
        }}
      />
    </>
  );
}

const storeProfileStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    card: {
      gap: tokens.spacing.md,
      padding: tokens.spacing.lg,
      borderRadius: tokens.radii.card,
      borderCurve: "continuous",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    fieldWrap: { gap: 6 },
    fieldLabel: {
      color: tokens.colors.muted,
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "600",
      letterSpacing: 0.4,
    },
    input: {
      minHeight: 48,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.button,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.background,
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
    },
    mediaRow: { flexDirection: "row", gap: tokens.spacing.md, alignItems: "center" },
    logoBox: {
      width: 88,
      height: 88,
      borderRadius: 18,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
      overflow: "hidden",
    },
    logoImage: { width: "100%", height: "100%" },
    mediaCopy: { flex: 1, gap: 6 },
    mediaSpinner: { position: "absolute" },
    bannerBox: {
      width: "100%",
      aspectRatio: 16 / 9,
      borderRadius: tokens.radii.inner,
      overflow: "hidden",
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    bannerImage: { width: "100%", height: "100%" },
    bannerPlaceholder: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.colors.surfaceMuted,
    },
    infoRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.inner,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    infoCopy: { flex: 1, gap: 3 },
    badge: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: tokens.radii.pill,
    },
    badgeOk: { backgroundColor: tokens.colors.successSoft },
    badgeWarn: { backgroundColor: tokens.colors.dangerSoft },
    badgeText: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "700" },
    badgeOkText: { color: tokens.colors.success },
    badgeWarnText: { color: tokens.colors.danger },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
    chip: {
      paddingHorizontal: tokens.spacing.md,
      paddingVertical: 8,
      borderRadius: tokens.radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.background,
    },
    chipActive: { borderColor: tokens.colors.monochrome, backgroundColor: tokens.colors.surfaceMuted },
    chipText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
    chipTextActive: { color: tokens.colors.textMuted },
    twoCol: { flexDirection: "row", gap: tokens.spacing.sm },
    toggleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.inner,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    toggle: {
      width: 46,
      height: 28,
      borderRadius: 14,
      backgroundColor: tokens.colors.border,
      padding: 3,
      justifyContent: "center",
    },
    toggleOn: { backgroundColor: tokens.colors.monochrome },
    toggleKnob: {
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: tokens.colors.onPrimary,
    },
    toggleKnobOn: { alignSelf: "flex-end" },
    dayRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    dayLabel: {
      width: 92,
      color: tokens.colors.text,
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "600",
    },
    timeInput: {
      flex: 1,
      minHeight: 42,
      paddingHorizontal: tokens.spacing.sm,
      borderRadius: tokens.radii.button,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.background,
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
    },
    branchCard: {
      borderRadius: tokens.radii.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.background,
      padding: tokens.spacing.sm,
      marginBottom: tokens.spacing.sm,
    },
    branchHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
    },
    branchTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      flexWrap: "wrap",
    },
    districtChip: {
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
      backgroundColor: tokens.colors.surfaceMuted,
    },
    districtChipText: {
      color: tokens.colors.textMuted,
      fontSize: 10,
      fontWeight: "700",
    },
    openDot: { width: 8, height: 8, borderRadius: 4 },
    branchBody: { marginTop: tokens.spacing.sm, gap: tokens.spacing.xs },
    itemAvailRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingVertical: 4,
    },
    dangerButton: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.sm,
      borderRadius: tokens.radii.button,
      borderWidth: 1,
      borderColor: tokens.colors.danger,
      backgroundColor: tokens.colors.background,
    },
    dangerButtonText: {
      color: tokens.colors.danger,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "600",
    },
    deleteBox: {
      gap: tokens.spacing.sm,
      padding: tokens.spacing.md,
      borderRadius: tokens.radii.inner,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.danger,
      backgroundColor: tokens.colors.background,
    },
    deleteActions: { flexDirection: "row", gap: tokens.spacing.sm },
    secondaryButton: {
      flex: 1,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.button,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surface,
    },
    secondaryButtonText: {
      color: tokens.colors.text,
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "600",
    },
    deleteConfirm: { backgroundColor: tokens.colors.danger, borderColor: tokens.colors.danger },
    deleteConfirmText: {
      color: tokens.colors.onPrimary,
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "700",
    },
  });

function DriverPayoutsSection() {
  const { tokens, styles } = usePartnerStyles();
  const [payouts, setPayouts] = useState<DriverPayout[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchDriverPayouts()
      .then((rows) => {
        if (active) setPayouts(rows);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (failed) {
    return (
      <InfoCard
        title="Payouts unavailable"
        detail="Your payout history could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
        danger
      />
    );
  }
  if (payouts === null) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={tokens.colors.textMuted} />
      </View>
    );
  }
  return (
    <>
      {payouts.length ? (
        payouts.map((payout) => (
          <DataRow
            key={payout.id}
            title={`${formatAmd(payout.amountAmd)} · ${payout.method.toUpperCase()}`}
            detail={`${payout.status.toLowerCase().replaceAll("_", " ")} · ${new Date(payout.createdAt).toLocaleDateString()}`}
            value={payout.destination ?? "—"}
            icon="card-outline"
          />
        ))
      ) : (
        <InfoCard
          title="No payouts yet"
          detail="Withdrawal requests to your Armenian bank card, Idram or Telcell Wallet will appear here."
          icon="wallet-outline"
        />
      )}
    </>
  );
}

function MerchantAnalyticsSection({
  fallback,
}: {
  fallback: RestaurantDashboard;
}) {
  const { tokens, styles } = usePartnerStyles();
  const [analytics, setAnalytics] = useState<MerchantAnalytics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchMerchantAnalytics()
      .then((data) => {
        if (active) setAnalytics(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <MetricCard
        label="Sales today"
        value={formatAmd(fallback.earningsTodayAmd)}
        icon="wallet-outline"
      />
      <MetricCard
        label="Completed orders today"
        value={String(fallback.ordersToday)}
        icon="receipt-outline"
      />
      {analytics ? (
        <>
          <SectionTitle title={`Last ${analytics.windowDays} days`} />
          <MetricCard
            label="Gross revenue"
            value={formatAmd(analytics.grossRevenueAmd)}
            icon="trending-up-outline"
          />
          <MetricCard
            label="Average order value"
            value={formatAmd(analytics.averageOrderValueAmd)}
            icon="receipt-outline"
          />
          <MetricCard
            label="Cancellation rate"
            value={`${analytics.cancellationRate}%`}
            icon="alert-circle-outline"
          />
          <DataRow
            title="Peak hour (UTC)"
            detail="Busiest ordering hour"
            value={`${String(analytics.peakHourUtc).padStart(2, "0")}:00`}
            icon="time-outline"
          />
          {analytics.topItems.length ? (
            <>
              <SectionTitle title="Top selling items" />
              {analytics.topItems.map((item, index) => (
                <DataRow
                  key={`${item.name}-${index}`}
                  title={`${index + 1}. ${item.name}`}
                  detail={`${item.quantity} sold`}
                  value={formatAmd(item.revenueAmd)}
                  icon="cube-outline"
                />
              ))}
            </>
          ) : null}
        </>
      ) : failed ? (
        <InfoCard
          title="Extended analytics unavailable"
          detail="30-day revenue and top-item analytics could not be loaded."
          icon="cloud-offline-outline"
        />
      ) : (
        <View style={styles.centered}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      )}
    </>
  );
}

function promotionSummary(promotion: MerchantPromotion): string {
  switch (promotion.type) {
    case "percent":
      return promotion.valuePercent ? `${promotion.valuePercent}% off` : "Percent discount";
    case "fixed":
      return promotion.valueAmd ? `${formatAmd(promotion.valueAmd)} off` : "Fixed discount";
    case "free_delivery":
      return "Free delivery";
    case "promo_code":
      return promotion.code ? `Code ${promotion.code}` : "Promo code";
    case "bogo":
      return "2-for-1 deal";
    default:
      return promotion.type;
  }
}

function MerchantPromotionsSection() {
  const { tokens, styles } = usePartnerStyles();
  const [promotions, setPromotions] = useState<MerchantPromotion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [promoType, setPromoType] = useState<
    "percent" | "fixed" | "free_delivery" | "promo_code"
  >("percent");
  const [valueText, setValueText] = useState("");
  const [codeText, setCodeText] = useState("");

  const load = useCallback(() => {
    fetchMerchantPromotions()
      .then(setPromotions)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    const numeric = Number(valueText);
    if (promoType === "percent" && (!Number.isInteger(numeric) || numeric < 1 || numeric > 90)) {
      setFormError("Enter a percent discount between 1 and 90.");
      return;
    }
    if (promoType === "fixed" && (!Number.isInteger(numeric) || numeric < 100)) {
      setFormError("Enter a discount of at least 100 ֏.");
      return;
    }
    if (promoType === "promo_code" && !/^[A-Z0-9_-]{3,20}$/.test(codeText.trim().toUpperCase())) {
      setFormError("Promo code must be 3–20 letters, digits, _ or -.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await createMerchantPromotion({
        type: promoType,
        ...(promoType === "percent" ? { valuePercent: numeric } : {}),
        ...(promoType === "fixed" ? { valueAmd: numeric } : {}),
        ...(promoType === "promo_code" ? { code: codeText.trim().toUpperCase() } : {}),
        startsAt: new Date().toISOString(),
      });
      setValueText("");
      setCodeText("");
      load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not create the promotion.");
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (promotion: MerchantPromotion) => {
    try {
      await setMerchantPromotionActive(promotion.id, !promotion.isActive);
      load();
    } catch {
      setFormError("Could not update the promotion.");
    }
  };

  const toggleSponsored = async (promotion: MerchantPromotion) => {
    try {
      await setMerchantPromotionSponsored(promotion.id, !promotion.sponsored);
      load();
    } catch {
      setFormError("Could not update sponsored placement.");
    }
  };

  if (failed) {
    return (
      <InfoCard
        title="Promotions unavailable"
        detail="Your promotions could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
        danger
      />
    );
  }
  return (
    <>
      <SectionTitle title="Create promotion" />
      <View style={styles.chipRow}>
        {(["percent", "fixed", "free_delivery", "promo_code"] as const).map((type) => (
          <TouchableOpacity
            key={type}
            accessibilityRole="button"
            onPress={() => setPromoType(type)}
            style={[styles.chip, promoType === type && styles.chipActive]}
          >
            <Text style={[styles.chipText, promoType === type && styles.chipTextActive]}>
              {type === "percent"
                ? "% off"
                : type === "fixed"
                  ? "֏ off"
                  : type === "free_delivery"
                    ? "Free delivery"
                    : "Code"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {promoType !== "free_delivery" ? (
        <TextInput
          style={styles.input}
          keyboardType="number-pad"
          placeholder={promoType === "percent" ? "Discount percent" : "Discount in ֏"}
          placeholderTextColor={tokens.colors.muted}
          value={valueText}
          onChangeText={setValueText}
        />
      ) : null}
      {promoType === "promo_code" ? (
        <TextInput
          style={styles.input}
          autoCapitalize="characters"
          placeholder="Promo code (e.g. WELCOME10)"
          placeholderTextColor={tokens.colors.muted}
          value={codeText}
          onChangeText={setCodeText}
        />
      ) : null}
      {formError ? <Text style={styles.formError}>{formError}</Text> : null}
      <PrimaryAction
        label={busy ? "Creating…" : "Create promotion"}
        onPress={() => void create()}
      />
      <SectionTitle title="Active and past promotions" />
      {promotions === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      ) : promotions.length ? (
        promotions.map((promotion) => (
          <TouchableOpacity
            key={promotion.id}
            accessibilityRole="button"
            onPress={() => void toggle(promotion)}
          >
            <DataRow
              title={promotionSummary(promotion)}
              detail={`${promotion.isActive ? "Active — tap to pause" : "Paused — tap to activate"}${promotion.sponsored ? " · Sponsored" : ""} · spent ${formatAmd(promotion.spentAmd)}${promotion.budgetCapAmd ? ` / ${formatAmd(promotion.budgetCapAmd)}` : ""}`}
              value=""
              icon="pricetag-outline"
            />
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => void toggleSponsored(promotion)}
              style={styles.sponsoredToggle}
            >
              <Ionicons
                name={promotion.sponsored ? "sparkles" : "sparkles-outline"}
                size={15}
                color={tokens.colors.muted}
              />
              <Text style={[styles.chipText, { color: tokens.colors.muted }]}>
                {promotion.sponsored ? "Sponsored: on — tap to disable" : "Boost with sponsored placement"}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        ))
      ) : (
        <InfoCard
          title="No promotions yet"
          detail="Store-funded discounts appear here once created."
          icon="pricetag-outline"
        />
      )}
    </>
  );
}

function MerchantReviewsSection() {
  const { tokens, styles } = usePartnerStyles();
  const [reviews, setReviews] = useState<MerchantReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusy, setReplyBusy] = useState("");

  useEffect(() => {
    let active = true;
    fetchMerchantReviews()
      .then((rows) => {
        if (active) setReviews(rows);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const submitReply = async (review: MerchantReview) => {
    const reply = (replyDrafts[review.id] ?? "").trim();
    if (!reply) return;
    setReplyBusy(review.id);
    try {
      await replyToMerchantReview(review.id, reply);
      setReviews((current) =>
        current?.map((item) =>
          item.id === review.id
            ? { ...item, merchantReply: reply, merchantRepliedAt: new Date().toISOString() }
            : item,
        ) ?? current,
      );
      setReplyDrafts((current) => ({ ...current, [review.id]: "" }));
    } catch {
      // keep draft; user can retry
    } finally {
      setReplyBusy("");
    }
  };

  if (failed) {
    return (
      <InfoCard
        title="Reviews unavailable"
        detail="Customer reviews could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
        danger
      />
    );
  }
  return (
    <>
      {reviews === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      ) : reviews.length ? (
        reviews.map((review) => (
          <View key={review.id} style={styles.reviewCard}>
            <View style={styles.reviewHeader}>
              <Text style={styles.rowTitle}>{review.authorName}</Text>
              <Text style={styles.reviewRating}>{"★".repeat(Math.max(0, Math.min(5, Math.round(review.rating))))}{"☆".repeat(Math.max(0, 5 - Math.round(review.rating)))}</Text>
            </View>
            {review.comment ? <Text style={styles.muted}>{review.comment}</Text> : null}
            {review.merchantReply ? (
              <Text style={styles.muted}>You replied: {review.merchantReply}</Text>
            ) : (
              <>
                <TextInput
                  style={styles.input}
                  placeholder="Write a public reply…"
                  placeholderTextColor={tokens.colors.muted}
                  value={replyDrafts[review.id] ?? ""}
                  onChangeText={(text) =>
                    setReplyDrafts((current) => ({ ...current, [review.id]: text }))
                  }
                  maxLength={1000}
                />
                <PrimaryAction
                  label={replyBusy === review.id ? "Sending…" : "Send reply"}
                  onPress={() => void submitReply(review)}
                />
              </>
            )}
          </View>
        ))
      ) : (
        <InfoCard
          title="No reviews yet"
          detail="Customer ratings and comments will appear here."
          icon="star-outline"
        />
      )}
    </>
  );
}

function MerchantFinanceSection() {
  const { tokens, styles } = usePartnerStyles();
  const [finance, setFinance] = useState<MerchantFinance | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchMerchantFinance()
      .then((data) => {
        if (active) setFinance(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (failed) {
    return (
      <InfoCard
        title="Finance unavailable"
        detail="Your settlement ledger could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
        danger
      />
    );
  }
  if (finance === null) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={tokens.colors.textMuted} />
      </View>
    );
  }
  return (
    <>
      <SectionTitle title="Lifetime settlement" />
      <MetricCard
        label="Gross sales"
        value={formatAmd(finance.lifetime.grossAmd)}
        icon="trending-up-outline"
      />
      <MetricCard
        label="Vonix commission"
        value={formatAmd(finance.lifetime.commissionAmd)}
        icon="pricetag-outline"
      />
      <MetricCard
        label="Net payout"
        value={formatAmd(finance.lifetime.payoutAmd)}
        icon="wallet-outline"
      />
      <DataRow
        title="Orders awaiting settlement"
        detail="Active orders not yet in the ledger"
        value={String(finance.pendingOrders)}
        icon="time-outline"
      />
      <SectionTitle title="Recent ledger entries" />
      {finance.recentEntries.length ? (
        finance.recentEntries.slice(0, 20).map((entry) => (
          <DataRow
            key={entry.id}
            title={entry.order ? `Order ${entry.order.id.slice(-6)}` : "Ledger entry"}
            detail={`${new Date(entry.createdAt).toLocaleDateString()} · gross ${formatAmd(entry.grossAmd)} · commission ${formatAmd(entry.commissionAmd)}`}
            value={formatAmd(entry.payoutAmd)}
            icon="receipt-outline"
          />
        ))
      ) : (
        <InfoCard
          title="No settlements yet"
          detail="Completed-order payouts will appear here after dispatch."
          icon="file-tray-outline"
        />
      )}
      {finance.weeklySettlements.length ? (
        <>
          <SectionTitle title="Weekly settlements" />
          {finance.weeklySettlements.map((settlement) => (
            <DataRow
              key={settlement.id}
              title={`${new Date(settlement.periodStart).toLocaleDateString()} – ${new Date(settlement.periodEnd).toLocaleDateString()}`}
              detail={`${settlement.status.toLowerCase()} · commission ${formatAmd(settlement.commissionAmd)}`}
              value={formatAmd(settlement.payoutAmd)}
              icon="calendar-outline"
            />
          ))}
        </>
      ) : null}
    </>
  );
}

const STAFF_ROLE_OPTIONS = ["manager", "kitchen", "picker"] as const;

function MerchantStaffSection() {
  const { tokens, styles } = usePartnerStyles();
  const [staff, setStaff] = useState<MerchantStaffMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState<(typeof STAFF_ROLE_OPTIONS)[number]>("manager");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(() => {
    fetchMerchantStaff()
      .then(setStaff)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    if (name.trim().length < 2) {
      setFormError("Enter the staff member's name.");
      return;
    }
    if (pin && !/^\d{4}$/.test(pin)) {
      setFormError("PIN must be exactly 4 digits.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await addMerchantStaff({
        name: name.trim(),
        role,
        ...(pin ? { pin } : {}),
      });
      setName("");
      setPin("");
      load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not add staff.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (member: MerchantStaffMember) => {
    try {
      await removeMerchantStaff(member.id);
      setStaff((current) =>
        current?.map((item) =>
          item.id === member.id ? { ...item, isActive: false } : item,
        ) ?? current,
      );
    } catch {
      setFormError("Could not remove this staff member.");
    }
  };

  if (failed) {
    return (
      <InfoCard
        title="Staff unavailable"
        detail="Your staff list could not be loaded. Check your connection and try again."
        icon="cloud-offline-outline"
        danger
      />
    );
  }
  return (
    <>
      <SectionTitle title="Add staff member" />
      <TextInput
        style={styles.input}
        placeholder="Full name"
        placeholderTextColor={tokens.colors.muted}
        value={name}
        onChangeText={setName}
        maxLength={80}
      />
      <View style={styles.chipRow}>
        {STAFF_ROLE_OPTIONS.map((option) => (
          <TouchableOpacity
            key={option}
            accessibilityRole="button"
            onPress={() => setRole(option)}
            style={[styles.chip, role === option && styles.chipActive]}
          >
            <Text style={[styles.chipText, role === option && styles.chipTextActive]}>
              {option === "kitchen" ? "Kitchen" : option === "picker" ? "Picker" : "Manager"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextInput
        style={styles.input}
        keyboardType="number-pad"
        maxLength={4}
        placeholder="4-digit PIN (optional)"
        placeholderTextColor={tokens.colors.muted}
        value={pin}
        onChangeText={setPin}
      />
      {formError ? <Text style={styles.formError}>{formError}</Text> : null}
      <PrimaryAction
        label={busy ? "Adding…" : "Add staff member"}
        onPress={() => void add()}
      />
      <SectionTitle title="Team" />
      {staff === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      ) : staff.length ? (
        staff.map((member) => (
          <DataRow
            key={member.id}
            title={member.name}
            detail={`${member.role} · ${member.isActive ? "active" : "removed"}`}
            value={member.isActive ? "" : "Inactive"}
            icon="person-outline"
          />
        ))
      ) : (
        <InfoCard
          title="No staff yet"
          detail="Invite managers, kitchen or picker staff to share this workspace."
          icon="people-outline"
        />
      )}
      {staff?.some((member) => member.isActive) ? (
        <SectionTitle title="Manage" />
      ) : null}
      {staff
        ?.filter((member) => member.isActive)
        .map((member) => (
          <TouchableOpacity
            key={`remove-${member.id}`}
            accessibilityRole="button"
            onPress={() => void remove(member)}
            style={styles.removeButton}
          >
            <Text style={styles.removeButtonText}>Remove {member.name}</Text>
          </TouchableOpacity>
        ))}
      <PartnerSupportSection />
    </>
  );
}

function DriverDocumentsSection() {
  const { tokens, styles } = usePartnerStyles();
  const [documents, setDocuments] = useState<DriverDocument[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchDriverDocuments()
      .then((rows) => {
        if (active) setDocuments(rows);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (failed) {
    return (
      <InfoCard
        title="Documents unavailable"
        detail="Your KYC documents could not be loaded."
        icon="cloud-offline-outline"
      />
    );
  }
  return (
    <>
      <SectionTitle title="KYC documents" />
      {documents === null ? (
        <View style={styles.centered}>
          <ActivityIndicator color={tokens.colors.textMuted} />
        </View>
      ) : documents.length ? (
        documents.map((doc) => (
          <DataRow
            key={doc.id}
            title={doc.type.replaceAll("_", " ").toLowerCase()}
            detail={`Submitted ${doc.submittedAt ? new Date(doc.submittedAt).toLocaleDateString() : "—"}`}
            value={doc.status.replaceAll("_", " ").toLowerCase()}
            icon="document-text-outline"
          />
        ))
      ) : (
        <InfoCard
          title="No documents uploaded"
          detail="ID, license and vehicle documents appear here after submission."
          icon="document-outline"
        />
      )}
    </>
  );
}

function PartnerSupportSection() {
  const { tokens, styles } = usePartnerStyles();
  const [tickets, setTickets] = useState<PartnerSupportTicket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [sent, setSent] = useState(false);

  const load = useCallback(() => {
    fetchPartnerSupportTickets()
      .then(setTickets)
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    if (subject.trim().length < 3 || message.trim().length < 3) {
      setFormError("Enter a subject and a short description.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await createPartnerSupportTicket({
        subject: subject.trim(),
        message: message.trim(),
      });
      setSubject("");
      setMessage("");
      setSent(true);
      load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not send the ticket.");
    } finally {
      setBusy(false);
    }
  };

  if (failed) {
    return (
      <InfoCard
        title="Support tickets unavailable"
        detail="Your support tickets could not be loaded."
        icon="cloud-offline-outline"
      />
    );
  }
  return (
    <>
      <SectionTitle title="Partner support" />
      <TextInput
        style={styles.input}
        placeholder="Subject"
        placeholderTextColor={tokens.colors.muted}
        value={subject}
        onChangeText={setSubject}
        maxLength={160}
      />
      <TextInput
        style={[styles.input, styles.supportMessageInput]}
        placeholder="Describe the issue…"
        placeholderTextColor={tokens.colors.muted}
        value={message}
        onChangeText={setMessage}
        maxLength={4000}
        multiline
      />
      {formError ? <Text style={styles.formError}>{formError}</Text> : null}
      {sent ? <Text style={styles.muted}>Ticket sent — our team will reply in the app.</Text> : null}
      <PrimaryAction
        label={busy ? "Sending…" : "Send support ticket"}
        onPress={() => void submit()}
      />
      {tickets?.length ? (
        tickets.slice(0, 10).map((ticket) => (
          <DataRow
            key={ticket.id}
            title={ticket.referenceId ? `${ticket.referenceId} · ${ticket.subject}` : ticket.subject}
            detail={`${ticket.status.toLowerCase().replaceAll("_", " ")} · ${new Date(ticket.createdAt).toLocaleDateString()}`}
            value={ticket.resolution ? "Resolved" : ""}
            icon="help-buoy-outline"
          />
        ))
      ) : tickets !== null ? (
        <InfoCard
          title="No tickets yet"
          detail="Questions about payouts, documents or your store go here."
          icon="help-buoy-outline"
        />
      ) : null}
    </>
  );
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
  const { tokens, styles } = usePartnerStyles();
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricIcon}>
        <Ionicons name={icon} size={19} color={tokens.colors.textMuted} />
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
  const { tokens, styles } = usePartnerStyles();
  return (
    <View style={styles.dataRow}>
      <View style={styles.dataIcon}>
        <Ionicons name={icon} size={18} color={tokens.colors.textMuted} />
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
  const { tokens, styles } = usePartnerStyles();
  return (
    <View style={styles.infoCard}>
      <Ionicons
        name={icon}
        size={21}
        color={danger ? tokens.colors.danger : tokens.colors.textMuted}
      />
      <Text style={styles.infoTitle}>{title}</Text>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}

function PrimaryAction({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { tokens, styles } = usePartnerStyles();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.primaryAction, disabled && { opacity: 0.6 }]}
    >
      <Text style={styles.primaryActionText}>{label}</Text>
      <Ionicons name="arrow-forward" size={17} color={tokens.colors.onPrimary} />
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
  const { tokens, styles } = usePartnerStyles();
  return (
    <View style={styles.capacityCard}>
      <View style={styles.capacityHeader}>
        <Ionicons name="cube-outline" size={18} color={tokens.colors.textMuted} />
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.capacityValue}>{capacity}</Text>
      </View>
    </View>
  );
}

function usePartnerStyles() {
  const tokens = useTokens();
  return { tokens, styles: createStyles(tokens) };
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  content: { padding: tokens.spacing.lg, gap: tokens.spacing.md, paddingBottom: 40 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: tokens.spacing.md },
  pageIntro: { gap: tokens.spacing.xs, marginBottom: tokens.spacing.xs },
  eyebrow: { color: tokens.colors.textMuted, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600", letterSpacing: 0.4 },
  pageTitle: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700" },
  muted: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  sectionTitle: { marginTop: tokens.spacing.sm, color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  metricCard: {
    minHeight: 128,
    gap: tokens.spacing.xs,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  metricIcon: {
    alignItems: "center",
    justifyContent: "center",
  },
  metricValue: { color: tokens.colors.text, fontSize: tokens.typography.sectionTitle.fontSize, lineHeight: tokens.typography.sectionTitle.lineHeight, fontWeight: "700", fontVariant: ["tabular-nums"] },
  dataRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  dataIcon: {
    alignItems: "center",
    justifyContent: "center",
  },
  dataCopy: { flex: 1, gap: tokens.spacing.xxs },
  rowTitle: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  rowValue: { maxWidth: "42%", color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600", fontVariant: ["tabular-nums"], textAlign: "right" },
  infoCard: {
    alignItems: "flex-start",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.lg,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  infoTitle: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  dataNote: { flexDirection: "row", alignItems: "flex-start", gap: tokens.spacing.sm, paddingTop: tokens.spacing.xs },
  dataNoteText: { flex: 1, color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight },
  primaryAction: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.monochrome,
  },
  primaryActionText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  capacityCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  centered: {   paddingVertical: tokens.spacing.xxl, alignItems: "center" },
  loadMoreButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  loadMoreText: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  capacityHeader: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm },
  capacityHeaderTitle: { flex: 1 },
  capacityValue: { color: tokens.colors.textMuted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.xs },
  chip: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  chipActive: { backgroundColor: tokens.colors.monochrome, borderColor: tokens.colors.monochrome },
  chipText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  chipTextActive: { color: tokens.colors.onPrimary },
  input: {
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.inner,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
  },
  formError: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize },
  reviewCard: {
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  reviewHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reviewRating: { color: tokens.colors.textMuted, fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  removeButton: {
    minHeight: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.danger,
  },
  removeButtonText: { color: tokens.colors.danger, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  sponsoredToggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    alignSelf: "flex-start",
    paddingVertical: tokens.spacing.xs,
  },
  supportMessageInput: { minHeight: 88, textAlignVertical: "top", paddingTop: tokens.spacing.sm },
});
