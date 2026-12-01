import { AppText as Text } from "@/components/ui";
import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Keyboard, Platform, ScrollView, Share, StyleSheet, TouchableOpacity, View } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import { useRouteEstimate } from "@/hooks/useRouteEstimate";
import { useOSRMRoute } from "@/hooks/useOSRMRoute";
import type { AppDispatch } from "@/store/store";
import {
  selectBooking,
  selectDestination,
  selectOrigin,
  selectQuote,
  selectQuoteError,
  selectQuoteStatus,
  selectService,
  setDestination,
  setOrigin,
  setService,
} from "@/store/vonixSlices";
import type { RequestStatus, ServiceType } from "@/type";
import { TripProgressBar } from "@/components/TripProgressBar";
import {
  ServicePicker,
  filterForServiceType,
  serviceTypeForFilter,
  type ServiceFilter,
} from "./ServicePicker";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import SearchBar from "@/components/SearchBar";
import { PinpointPanel } from "@/components/PinpointPanel";
import { useLanguage } from "@/services/language";
import { reverseGeocode } from "@/services/locationSearch";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";

const serviceKeys: Record<ServiceType, string> = {
  taxi: "service.start",
  moped: "service.moped",
  cargo: "service.cargo",
};

const statusKeys: Record<RequestStatus, string> = {
  matching: "status.matching",
  driver_assigned: "status.assigned",
  en_route: "status.arriving",
  in_progress: "status.progress",
  completed: "status.completed",
  cancelled: "status.cancelled",
  failed: "status.failed",
};

const NavigateCard = ({
  compact = false,
  pinpoint = null,
  onPinpointRequest,
}: {
  compact?: boolean;
  pinpoint?: {
    targetLabel: string;
    address: string | null;
    resolving: boolean;
    onConfirm: () => void;
    onCancel: () => void;
  } | null;
  onPinpointRequest?: (target: "origin" | "destination") => void;
}) => {
  const { t, language } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const dispatch = useDispatch<AppDispatch>();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  const quote = useSelector(selectQuote);
  const quoteError = useSelector(selectQuoteError);
  const quoteStatus = useSelector(selectQuoteStatus);
  const bookingState = useSelector(selectBooking);
  const [selectedFilter, setSelectedFilter] = React.useState<ServiceFilter>(
    filterForServiceType(service),
  );
  const [etaClock, setEtaClock] = React.useState(Date.now);
  React.useEffect(() => {
    if (!bookingState.requestId) return;
    const syncClock = () => setEtaClock(Date.now());
    const initialSync = setTimeout(syncClock, 0);
    const timer = setInterval(syncClock, 1_000);
    return () => {
      clearTimeout(initialSync);
      clearInterval(timer);
    };
  }, [bookingState.requestId]);
  useRouteEstimate(
    undefined,
    0,
    selectedFilter === "comfort" ? "comfort" : "start",
  );
  const { getCurrentLocation, loading: locationLoading, error: locationError } =
    useCurrentLocation();
  const booking = useBookingFlow();
  const activeBooking = Boolean(bookingState.requestId);
  const isMatching = activeBooking && !bookingState.driver;
  const etaDestination =
    bookingState.requestStatus === "in_progress" ? destination : origin;
  const driverRoute = useOSRMRoute(
    service,
    bookingState.driverLocation,
    etaDestination?.location ?? null,
  );
  const cachedEtaSeconds = bookingState.etaAt
    ? Math.max(0, Math.ceil((Date.parse(bookingState.etaAt) - etaClock) / 1_000))
    : bookingState.routeDurationSeconds;
  const arrivalSeconds =
    driverRoute && driverRoute.durationSeconds > 0
      ? Math.ceil(driverRoute.durationSeconds)
      : cachedEtaSeconds;
  const canCancelRide = bookingState.requestStatus !== "in_progress";

  // Real trip progress: approach-to-pickup fills the first 30% of the bar,
  // the ride itself fills the remaining 70%. All values come from live
  // telemetry (OSRM remaining distance, backend ETA) — never timers.
  const approachBaseline = React.useRef<{ key: string; meters: number } | null>(
    null,
  );
  const tripProgress = React.useMemo(() => {
    const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
    const status = bookingState.requestStatus;
    if (!bookingState.requestId || !status || status === "matching") return 0;
    if (status === "completed") return 1;
    if (status === "cancelled" || status === "failed") return 0;
    const remaining = driverRoute?.distanceMeters ?? null;
    if (status === "in_progress") {
      const totalMeters = quote?.distanceMeters ?? null;
      if (remaining !== null && totalMeters !== null && totalMeters > 0) {
        return 0.3 + 0.7 * clamp01(1 - remaining / totalMeters);
      }
      if (bookingState.etaAt && bookingState.routeDurationSeconds) {
        const remainingSeconds =
          (Date.parse(bookingState.etaAt) - Date.now()) / 1_000;
        if (bookingState.routeDurationSeconds > 0) {
          return (
            0.3 +
            0.7 *
              clamp01(1 - remainingSeconds / bookingState.routeDurationSeconds)
          );
        }
      }
      return 0.65;
    }
    // driver_assigned / en_route — driver approaching the pickup point.
    if (remaining !== null && remaining > 0) {
      const key = `${bookingState.requestId}:${bookingState.driver?.id ?? "driver"}:approach`;
      if (
        approachBaseline.current?.key !== key ||
        approachBaseline.current.meters <= 0
      ) {
        approachBaseline.current = { key, meters: remaining };
      }
      const baseline = approachBaseline.current.meters;
      if (baseline > 0) {
        return 0.3 * clamp01(1 - remaining / baseline);
      }
    }
    return status === "driver_assigned" ? 0.08 : 0.18;
  }, [
    bookingState.driver?.id,
    bookingState.etaAt,
    bookingState.requestId,
    bookingState.requestStatus,
    bookingState.routeDurationSeconds,
    driverRoute,
    quote?.distanceMeters,
  ]);

  const [locationFieldTarget, setLocationFieldTarget] = React.useState<
    "origin" | "destination"
  >("origin");
  const setDeviceLocation = async (
    target: "origin" | "destination" = locationFieldTarget,
  ) => {
    const location = await getCurrentLocation();
    if (!location) return;
    let description = t("home.currentLocationLabel");
    try {
      const address = await reverseGeocode(location, language);
      if (address.description?.trim()) description = address.description.trim();
    } catch {
      // Keep the coordinate even if reverse geocoding is unavailable.
    }
    const place = { location, description };
    dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
  };

  const canBook =
    Boolean(origin && destination && quote) &&
    quoteStatus === "ready" &&
    !activeBooking &&
    !booking.isSubmitting;
  const fareText = quote
    ? new Intl.NumberFormat("hy-AM", {
        style: "currency",
        currency: "AMD",
        maximumFractionDigits: 0,
      }).format(quote.fareAmd)
    : null;
  const distanceText = quote
    ? `${(quote.distanceMeters / 1000).toFixed(1)} km`
    : null;
  const etaText = quote
    ? `${Math.max(1, Math.round(quote.durationSeconds / 60))} min`
    : null;
  const tierNames: Record<ServiceFilter, string> = {
    start: "Vonix Start",
    comfort: "Vonix Comfort",
    comfort_plus: "Vonix Comfort+",
    multi_place: "Vonix Multi-place",
    business: "Vonix Business",
    select: "Vonix Electro",
    moped: "Moped Express",
    cargo: "Vonix Cargo",
    airport: "Airport transfer",
  };
  const selectedTierName =
    service === "taxi" ? tierNames[selectedFilter] : t(serviceKeys[service]);
  const driverInitials = bookingState.driver?.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  const shareRide = async () => {
    try {
      await Share.share({
        message: [
          t("booking.shareRideIntro"),
          `${t("booking.pickup")}: ${origin?.description ?? "—"}`,
          `${t("booking.dropoff")}: ${destination?.description ?? "—"}`,
          bookingState.driver?.name
            ? `${t("booking.driver")}: ${bookingState.driver.name}`
            : null,
        ]
          .filter(Boolean)
          .join("\n"),
      });
    } catch (cause) {
      console.error("Could not share ride details.", cause);
    }
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border },
        compact && styles.compactCard,
        compact && { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border },
      ]}
    >
      {pinpoint ? (
        <PinpointPanel
          targetLabel={pinpoint.targetLabel}
          address={pinpoint.address}
          resolving={pinpoint.resolving}
          onConfirm={pinpoint.onConfirm}
          onCancel={pinpoint.onCancel}
        />
      ) : activeBooking ? (
        <View style={[styles.activeContent, compact && styles.compactActiveContent]}>
          <View style={styles.activeHeadingRow}>
            <View style={styles.activeHeadingCopy}>
              <Text style={[styles.heading, { color: tokens.colors.text }]}>
                {isMatching
                  ? t("booking.searchingTitle")
                  : bookingState.requestStatus === "in_progress"
                    ? t("status.progress")
                    : t("status.arriving")}
              </Text>
              <Text style={[styles.activeSubtitle, { color: tokens.colors.muted }]}>{selectedTierName}</Text>
            </View>
            {fareText ? <Text style={[styles.fare, { color: tokens.colors.text }]}>{fareText}</Text> : null}
          </View>
          {isMatching ? (
            <View style={[styles.searchStatusCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
              <ActivityIndicator size="small" color={tokens.colors.blue} />
              <View style={styles.searchCopy}>
                <Text style={[styles.bookingStatus, { color: tokens.colors.text }]}>
                  {bookingState.rematchGeneration > 0
                    ? t("booking.searchingAgain")
                    : t("status.matching")}
                </Text>
                <Text style={[styles.quoteDetails, { color: tokens.colors.muted }]}>
                  {bookingState.rematchGeneration > 0
                    ? t("booking.searchingAgainSubtitle")
                    : t("booking.searchingSubtitle")}
                </Text>
              </View>
            </View>
          ) : bookingState.driver ? (
            <>
              <View style={[styles.driverCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
                <View style={[styles.driverAvatar, { backgroundColor: tokens.colors.primarySoft }]}>
                  <Text style={[styles.driverInitials, { color: tokens.colors.blue }]}>
                    {driverInitials || "V"}
                  </Text>
                </View>
                <View style={styles.driverIdentity}>
                  <Text style={[styles.driverName, { color: tokens.colors.text }]} numberOfLines={1}>
                    {bookingState.driver.name}
                  </Text>
                  <Text style={[styles.driverDetails, { color: tokens.colors.muted }]} numberOfLines={1}>
                    {bookingState.driver.vehicle}
                  </Text>
                </View>
                {bookingState.driver.rating !== null ? (
                  <View style={styles.driverRating}>
                    <Ionicons name="star" size={14} color={tokens.colors.blue} />
                    <Text style={[styles.driverRatingText, { color: tokens.colors.blue }]}>
                      {bookingState.driver.rating.toFixed(2)}
                    </Text>
                  </View>
                ) : null}
              </View>
              {bookingState.driver.vehicleRegistration ? (
                <View style={[styles.plateBadge, { backgroundColor: tokens.colors.muted + "20" }]}>
                  <Text style={[styles.plateLabel, { color: tokens.colors.muted }]}>
                    {t("booking.licensePlate")}
                  </Text>
                  <Text style={[styles.plateText, { color: tokens.colors.text }]}>
                    {bookingState.driver.vehicleRegistration}
                  </Text>
                </View>
              ) : null}
              {arrivalSeconds !== null ? (
                <View style={[styles.etaCard, { backgroundColor: tokens.colors.primarySoft }]}>
                  <Ionicons
                    name="navigate-circle-outline"
                    size={23}
                    color={tokens.colors.blue}
                  />
                  <Text style={[styles.etaHeadline, { color: tokens.colors.text }]}>
                    {t("booking.arrivingIn")} {Math.ceil(arrivalSeconds / 60)} min
                  </Text>
                </View>
              ) : null}
              <TripProgressBar progress={tripProgress} service={service} />
              <View style={styles.actionsRow}>
                <DriverAction
                  icon="call-outline"
                  label={t("booking.callDriver")}
                  darkMode={darkMode}
                  disabled
                  hint={t("booking.contactUnavailable")}
                />
                <DriverAction
                  icon="chatbubble-ellipses-outline"
                  label={t("booking.chat")}
                  darkMode={darkMode}
                  disabled
                  hint={t("booking.contactUnavailable")}
                />
                <DriverAction
                  icon="share-social-outline"
                  label={t("booking.shareRide")}
                  darkMode={darkMode}
                  onPress={() => void shareRide()}
                />
              </View>
            </>
          ) : (
            <View style={[styles.searchStatusCard, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
              <ActivityIndicator size="small" color={tokens.colors.blue} />
              <Text style={[styles.bookingStatus, { color: tokens.colors.text }]}>
                {t(statusKeys[bookingState.requestStatus ?? "matching"])}
              </Text>
            </View>
          )}
          {bookingState.bookingError ? (
            <Text
              accessibilityRole="alert"
              style={[
                styles.errorText,
                { color: tokens.colors.danger },
              ]}
            >
              {bookingState.bookingError}
            </Text>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            disabled={
              !canCancelRide ||
              booking.isSubmitting ||
              bookingState.cancellationPending
            }
            onPress={() => {
              selectionHaptic();
              void booking.cancel();
            }}
            style={[
              styles.cancelButton,
              { backgroundColor: tokens.colors.muted + "20", borderColor: tokens.colors.border },
              (!canCancelRide ||
                booking.isSubmitting ||
                bookingState.cancellationPending) &&
                styles.disabledButton,
            ]}
          >
            {booking.isSubmitting || bookingState.cancellationPending ? (
              <ActivityIndicator color={tokens.colors.danger} />
            ) : (
              <Text style={[styles.cancelButtonText, { color: tokens.colors.danger }]}>
                {canCancelRide
                  ? isMatching
                    ? t("home.cancelRequest")
                    : t("booking.cancelRide")
                  : t("booking.cannotCancelInProgress")}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScrollBeginDrag={() => Keyboard.dismiss()}
          nestedScrollEnabled
          contentContainerStyle={styles.content}
        >
          <Text style={styles.heading}>{t("booking.routeHeading")}</Text>
          <SearchBar
            target="origin"
            onChooseOnMap={() => onPinpointRequest?.("origin")}
            onFocusChange={(focused) => {
              if (focused) setLocationFieldTarget("origin");
            }}
            onUseCurrentLocation={() => void setDeviceLocation("origin")}
          />
          <TouchableOpacity
            accessibilityRole="button"
            disabled={locationLoading}
            onPress={() => {
              selectionHaptic();
              void setDeviceLocation();
            }}
            style={styles.locationButton}
          >
            {locationLoading ? (
              <ActivityIndicator size="small" color={tokens.colors.text} />
            ) : (
              <Text style={styles.locationButtonText}>
                {t("booking.useCurrentLocation")}
              </Text>
            )}
          </TouchableOpacity>
          <SearchBar
            target="destination"
            onChooseOnMap={() => onPinpointRequest?.("destination")}
            onFocusChange={(focused) => {
              if (focused) setLocationFieldTarget("destination");
            }}
            onUseCurrentLocation={() => void setDeviceLocation("destination")}
          />
          {(!origin || !destination) && (
            <Text style={styles.mapHint}>
              {t("booking.mapDestinationHint")}
            </Text>
          )}

          <ServicePicker
            selected={selectedFilter}
            availableFilters={["start", "comfort"]}
            onSelect={(filter) => {
              setSelectedFilter(filter);
              dispatch(setService(serviceTypeForFilter(filter)));
            }}
          />

          {quoteStatus === "loading" && (
            <View style={styles.quoteStatus}>
              <ActivityIndicator size="small" color={tokens.colors.text} />
              <Text style={styles.statusText}>{t("booking.calculatingShort")}</Text>
            </View>
          )}
          {quoteError && (
            <Text style={styles.errorText}>
              {t("booking.routeRetryError")}
            </Text>
          )}
          {quote && (
            <View style={styles.quoteRow}>
              <View>
                <Text style={styles.quoteService}>{selectedTierName}</Text>
                <Text style={styles.quoteDetails}>
                  {distanceText} · {etaText}
                </Text>
              </View>
              <Text style={styles.fare}>{fareText}</Text>
            </View>
          )}
          {(locationError || bookingState.bookingError) && (
            <Text style={styles.errorText}>
              {bookingState.bookingError
                ? bookingState.bookingError
                : t("booking.locationUnavailable")}
            </Text>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            disabled={!canBook}
            onPress={() => {
              selectionHaptic();
              void booking.book();
            }}
            style={[
              styles.primaryButton,
              !canBook && styles.disabledButton,
            ]}
          >
            {booking.isSubmitting ? (
              <ActivityIndicator color={tokens.colors.onPrimary} />
            ) : (
              <Text style={styles.primaryButtonText}>
                {t("booking.bookRide")}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  );
};

function DriverAction({
  icon,
  label,
  onPress,
  darkMode,
  disabled = false,
  hint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress?: () => void;
  darkMode: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const tokens = useTokens();
  const styles = createStyles(tokens);

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionButton, disabled && styles.actionButtonDisabled]}
    >
      <View
        style={[
          styles.actionIcon,
          { backgroundColor: darkMode ? tokens.colors.primarySoft : tokens.colors.primarySoft },
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={
            disabled
              ? darkMode
                ? tokens.colors.muted
                : tokens.colors.muted
              : tokens.colors.blue
          }
        />
      </View>
      <Text
        style={[
          styles.actionLabel,
          { color: darkMode ? tokens.colors.onPrimary : tokens.colors.text },
          disabled && { color: tokens.colors.muted },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: tokens.colors.background,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    overflow: "visible",
  },
  compactCard: {
    flex: 0,
    borderRadius: tokens.radii.card,
    borderTopWidth: 1,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    overflow: "hidden",
    ...tokens.shadows.floating,
  },
  content: {
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.lg,
    paddingBottom: 100,
  },
  activeContent: {
    flex: 1,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.lg,
    gap: tokens.spacing.md,
  },
  compactActiveContent: {
    flex: 0,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.md,
    gap: tokens.spacing.sm,
  },
  activeHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.md,
  },
  activeHeadingCopy: { flex: 1, gap: tokens.spacing.xxs },
  activeSubtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
  },
  heading: {
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    lineHeight: tokens.typography.sectionTitle.lineHeight,
    fontWeight: "700",
    marginBottom: tokens.spacing.xs,
  },
  locationButton: {
    alignSelf: "flex-start",
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  locationButtonText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
  },
  mapHint: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    marginTop: tokens.spacing.sm,
  },
  quoteStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginBottom: tokens.spacing.md,
  },
  statusText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
  },
  quoteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: tokens.spacing.md,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
  },
  quoteService: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
  },
  quoteDetails: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    marginTop: 2,
  },
  fare: {
    color: tokens.colors.text,
    fontSize: tokens.typography.screenTitle.fontSize,
    fontWeight: "700",
  },
  bookingPanel: {
    padding: tokens.spacing.md,
    marginBottom: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  searchStatusCard: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  searchCopy: { flex: 1, gap: tokens.spacing.xxs },
  driverCard: {
    minHeight: 80,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.primarySoft,
  },
  driverInitials: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "700",
  },
  driverIdentity: { flex: 1, gap: tokens.spacing.xxs },
  driverName: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  plateBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.muted + "20",
  },
  plateLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "500",
  },
  plateText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    letterSpacing: 1,
  },
  etaCard: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.primarySoft,
  },
  etaHeadline: { color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: tokens.spacing.xxs,
  },
  actionButton: { alignItems: "center", justifyContent: "center", gap: tokens.spacing.xs, minWidth: tokens.sizes.touchTarget, minHeight: tokens.sizes.touchTarget },
  actionButtonDisabled: { opacity: 0.55 },
  actionIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.primarySoft,
  },
  actionLabel: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  actionLabelDisabled: { color: tokens.colors.muted },
  cancelButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.muted + "20",
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  cancelButtonText: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  bookingStatus: {
    color: tokens.colors.text,
    fontWeight: "700",
  },
  driverDetails: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    marginTop: tokens.spacing.xs,
  },
  driverLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing.sm },
  driverRating: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  driverRatingText: { color: tokens.colors.blue, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  errorText: {
    color: tokens.colors.danger,
    fontSize: tokens.typography.caption.fontSize,
    marginBottom: tokens.spacing.sm,
  },
  primaryButton: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.blue,
  },
  disabledButton: {
    backgroundColor: tokens.colors.border,
  },
  primaryButtonText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
    textAlign: "center",
  },
});

export default NavigateCard;
