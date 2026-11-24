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
import {
  ServicePicker,
  filterForServiceType,
  serviceTypeForFilter,
  type ServiceFilter,
} from "./ServicePicker";
import { Theme, type ThemePalette } from "@/constants/Theme";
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
  const palette = darkMode
    ? {
        surface: "#0A0A0A",
        card: "#121212",
        inset: "#171717",
        text: Theme.brand.white,
        muted: "#A1A1AA",
        border: "#2A3242",
        blueSoft: "#17243A",
        avatar: "#1B2738",
      }
    : {
        surface: Theme.brand.white,
        card: Theme.brand.white,
        inset: "#F8FAFC",
        text: Theme.brand.ink,
        muted: "#475569",
        border: "#E2E8F0",
        blueSoft: "#EFF6FF",
        avatar: "#DBEAFE",
      };
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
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
        { backgroundColor: palette.surface, borderColor: palette.border },
        compact && styles.compactCard,
        compact && { backgroundColor: palette.card, borderColor: palette.border },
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
              <Text style={[styles.heading, { color: palette.text }]}>
                {isMatching
                  ? t("booking.searchingTitle")
                  : bookingState.requestStatus === "in_progress"
                    ? t("status.progress")
                    : t("status.arriving")}
              </Text>
              <Text style={[styles.activeSubtitle, { color: palette.muted }]}>{selectedTierName}</Text>
            </View>
            {fareText ? <Text style={[styles.fare, { color: palette.text }]}>{fareText}</Text> : null}
          </View>
          {isMatching ? (
            <View style={[styles.searchStatusCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ActivityIndicator size="small" color={darkMode ? Theme.brand.blueLight : Theme.brand.blue} />
              <View style={styles.searchCopy}>
                <Text style={[styles.bookingStatus, { color: palette.text }]}>
                  {bookingState.rematchGeneration > 0
                    ? t("booking.searchingAgain")
                    : t("status.matching")}
                </Text>
                <Text style={[styles.quoteDetails, { color: palette.muted }]}>
                  {bookingState.rematchGeneration > 0
                    ? t("booking.searchingAgainSubtitle")
                    : t("booking.searchingSubtitle")}
                </Text>
              </View>
            </View>
          ) : bookingState.driver ? (
            <>
              <View style={[styles.driverCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                <View style={[styles.driverAvatar, { backgroundColor: palette.avatar }]}>
                  <Text style={[styles.driverInitials, { color: darkMode ? Theme.brand.blueLight : Theme.brand.blue }]}>
                    {driverInitials || "V"}
                  </Text>
                </View>
                <View style={styles.driverIdentity}>
                  <Text style={[styles.driverName, { color: palette.text }]} numberOfLines={1}>
                    {bookingState.driver.name}
                  </Text>
                  <Text style={[styles.driverDetails, { color: palette.muted }]} numberOfLines={1}>
                    {bookingState.driver.vehicle}
                  </Text>
                </View>
                {bookingState.driver.rating !== null ? (
                  <View style={styles.driverRating}>
                    <Ionicons name="star" size={14} color={themeColors.blue} />
                    <Text style={[styles.driverRatingText, { color: darkMode ? Theme.brand.blueLight : Theme.brand.blue }]}>
                      {bookingState.driver.rating.toFixed(2)}
                    </Text>
                  </View>
                ) : null}
              </View>
              {bookingState.driver.vehicleRegistration ? (
                <View style={[styles.plateBadge, { backgroundColor: palette.inset }]}>
                  <Text style={[styles.plateLabel, { color: palette.muted }]}>
                    {t("booking.licensePlate")}
                  </Text>
                  <Text style={[styles.plateText, { color: palette.text }]}>
                    {bookingState.driver.vehicleRegistration}
                  </Text>
                </View>
              ) : null}
              {arrivalSeconds !== null ? (
                <View style={[styles.etaCard, { backgroundColor: palette.blueSoft }]}>
                  <Ionicons
                    name="navigate-circle-outline"
                    size={23}
                    color={darkMode ? Theme.brand.blueLight : Theme.brand.blue}
                  />
                  <Text style={[styles.etaHeadline, { color: palette.text }]}>
                    {t("booking.arrivingIn")} {Math.ceil(arrivalSeconds / 60)} min
                  </Text>
                </View>
              ) : null}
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
            <View style={[styles.searchStatusCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ActivityIndicator size="small" color={darkMode ? Theme.brand.blueLight : Theme.brand.blue} />
              <Text style={[styles.bookingStatus, { color: palette.text }]}>
                {t(statusKeys[bookingState.requestStatus ?? "matching"])}
              </Text>
            </View>
          )}
          {bookingState.bookingError ? (
            <Text
              accessibilityRole="alert"
              style={[
                styles.errorText,
                { color: darkMode ? "#FCA5A5" : "#B91C1C" },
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
              { backgroundColor: palette.inset, borderColor: palette.border },
              (!canCancelRide ||
                booking.isSubmitting ||
                bookingState.cancellationPending) &&
                styles.disabledButton,
            ]}
          >
            {booking.isSubmitting || bookingState.cancellationPending ? (
              <ActivityIndicator color={darkMode ? "#F87171" : "#B91C1C"} />
            ) : (
              <Text style={[styles.cancelButtonText, { color: darkMode ? "#FCA5A5" : "#B91C1C" }]}>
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
              <ActivityIndicator size="small" color={themeColors.text} />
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
              <ActivityIndicator size="small" color={themeColors.text} />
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
              <ActivityIndicator color={themeColors.text} />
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
  const styles = createStyles(
    darkMode ? Theme.palette.dark : Theme.palette.light,
  );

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
          { backgroundColor: darkMode ? "#172A49" : "#EFF6FF" },
        ]}
      >
        <Ionicons
          name={icon}
          size={19}
          color={
            disabled
              ? darkMode
                ? "#94A3B8"
                : "#64748B"
              : darkMode
                ? Theme.brand.blueLight
                : Theme.brand.blue
          }
        />
      </View>
      <Text
        style={[
          styles.actionLabel,
          { color: darkMode ? Theme.brand.white : Theme.brand.ink },
          disabled && { color: darkMode ? "#94A3B8" : "#64748B" },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: themeColors.background,
    borderTopLeftRadius: Theme.radii.sheet,
    borderTopRightRadius: Theme.radii.sheet,
    borderTopWidth: 1,
    borderColor: themeColors.border,
    overflow: "visible",
  },
  compactCard: {
    flex: 0,
    borderRadius: Theme.radii.card,
    borderTopWidth: 1,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
    overflow: "hidden",
    ...Theme.card,
  },
  content: {
    paddingHorizontal: Theme.spacing.lg,
    paddingTop: Theme.spacing.lg,
    paddingBottom: 100,
  },
  activeContent: {
    flex: 1,
    paddingHorizontal: Theme.spacing.lg,
    paddingTop: Theme.spacing.lg,
    paddingBottom: Theme.spacing.lg,
    gap: Theme.spacing.md,
  },
  compactActiveContent: {
    flex: 0,
    paddingHorizontal: Theme.spacing.md,
    paddingTop: Theme.spacing.md,
    paddingBottom: Theme.spacing.md,
    gap: Theme.spacing.sm,
  },
  activeHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Theme.spacing.md,
  },
  activeHeadingCopy: { flex: 1, gap: Theme.spacing.xxs },
  activeSubtitle: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "500",
  },
  heading: {
    color: themeColors.text,
    fontSize: Theme.typography.section.fontSize,
    lineHeight: Theme.typography.section.lineHeight,
    fontWeight: "700",
    marginBottom: Theme.spacing.xs,
  },
  locationButton: {
    alignSelf: "flex-start",
    minHeight: Theme.touchTarget,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  locationButtonText: {
    color: themeColors.blue,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "500",
  },
  mapHint: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    marginTop: Theme.spacing.sm,
  },
  quoteStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    marginBottom: Theme.spacing.md,
  },
  statusText: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
  },
  quoteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: Theme.spacing.md,
    borderTopWidth: 1,
    borderColor: themeColors.border,
  },
  quoteService: {
    color: themeColors.text,
    fontSize: Theme.typography.body.fontSize,
    fontWeight: "700",
  },
  quoteDetails: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    marginTop: 2,
  },
  fare: {
    color: themeColors.text,
    fontSize: Theme.typography.heading.fontSize,
    fontWeight: "700",
  },
  bookingPanel: {
    padding: Theme.spacing.md,
    marginBottom: Theme.spacing.sm,
    borderRadius: Theme.radii.card,
    backgroundColor: themeColors.white,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  searchStatusCard: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  searchCopy: { flex: 1, gap: Theme.spacing.xxs },
  driverCard: {
    minHeight: 80,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.pill,
    backgroundColor: "#DBEAFE",
  },
  driverInitials: {
    color: themeColors.blue,
    fontSize: Theme.typography.body.fontSize,
    fontWeight: "700",
  },
  driverIdentity: { flex: 1, gap: Theme.spacing.xxs },
  driverName: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  plateBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    paddingVertical: Theme.spacing.sm,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.soft,
  },
  plateLabel: {
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    fontWeight: "500",
  },
  plateText: {
    color: themeColors.text,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "700",
    letterSpacing: 1,
  },
  etaCard: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.sm,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blueSoft,
  },
  etaHeadline: { color: themeColors.text, fontSize: Theme.typography.body.fontSize, fontWeight: "600" },
  actionsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: Theme.spacing.xxs,
  },
  actionButton: { alignItems: "center", justifyContent: "center", gap: Theme.spacing.xs, minWidth: Theme.touchTarget, minHeight: Theme.touchTarget },
  actionButtonDisabled: { opacity: 0.55 },
  actionIcon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.pill,
    backgroundColor: themeColors.blueSoft,
  },
  actionLabel: { color: themeColors.text, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600" },
  actionLabelDisabled: { color: themeColors.muted },
  cancelButton: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.soft,
    borderWidth: 1,
    borderColor: themeColors.border,
  },
  cancelButtonText: {
    color: themeColors.danger,
    fontSize: Theme.typography.bodySmall.fontSize,
    fontWeight: "600",
  },
  bookingStatus: {
    color: themeColors.text,
    fontWeight: "700",
  },
  driverDetails: {
    color: themeColors.muted,
    fontSize: Theme.typography.bodySmall.fontSize,
    marginTop: Theme.spacing.xs,
  },
  driverLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Theme.spacing.sm },
  driverRating: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.xxs },
  driverRatingText: { color: themeColors.blue, fontSize: Theme.typography.metadata.fontSize, fontWeight: "600" },
  errorText: {
    color: "#B91C1C",
    fontSize: Theme.typography.bodySmall.fontSize,
    marginBottom: Theme.spacing.sm,
  },
  primaryButton: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Theme.spacing.md,
    marginTop: Theme.spacing.xs,
    borderRadius: Theme.radii.button,
    backgroundColor: themeColors.blue,
  },
  disabledButton: {
    backgroundColor: themeColors.border,
  },
  primaryButtonText: {
    color: Theme.brand.white,
    fontSize: Theme.typography.body.fontSize,
    fontWeight: "600",
    textAlign: "center",
  },
});

export default NavigateCard;
