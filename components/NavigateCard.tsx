import { AppText as Text } from "@/components/ui";
import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { ActivityIndicator, Animated, Easing, Keyboard, Linking, Platform, ScrollView, Share, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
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
    locating?: boolean;
    onUseCurrentLocation?: () => void;
    onConfirm: () => void;
    onCancel: () => void;
  } | null;
  onPinpointRequest?: (target: "origin" | "destination") => void;
}) => {
  const { t, language } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  const quote = useSelector(selectQuote);
  const quoteError = useSelector(selectQuoteError);
  const quoteStatus = useSelector(selectQuoteStatus);
  const bookingState = useSelector(selectBooking);
  const activeBooking = Boolean(bookingState.requestId);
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
    undefined,
    undefined,
    undefined,
    !activeBooking,
  );
  const { getCurrentLocation, loading: locationLoading, error: locationError } =
    useCurrentLocation();
  const booking = useBookingFlow();
  const isMatching = activeBooking && !bookingState.driver;
  const searchProgress = React.useRef(new Animated.Value(0)).current;
  const [searchTrackWidth, setSearchTrackWidth] = React.useState(0);
  React.useEffect(() => {
    if (!isMatching) {
      searchProgress.stopAnimation();
      searchProgress.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(searchProgress, {
          toValue: 1,
          duration: 1_600,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(searchProgress, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [isMatching, searchProgress]);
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
  const fareAmd = activeBooking
    ? bookingState.lockedFareAmd
    : quote?.fareAmd ?? null;
  const fareText = fareAmd !== null
    ? new Intl.NumberFormat("hy-AM", {
        style: "currency",
        currency: "AMD",
        maximumFractionDigits: 0,
      }).format(fareAmd)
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
  const lockedFilter =
    bookingState.lockedFareTier === "electro"
      ? "select"
      : bookingState.lockedFareTier;
  const selectedTierName =
    service === "taxi"
      ? tierNames[activeBooking && lockedFilter ? lockedFilter : selectedFilter]
      : t(serviceKeys[service]);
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
          locating={pinpoint.locating}
          onUseCurrentLocation={pinpoint.onUseCurrentLocation}
          onConfirm={pinpoint.onConfirm}
          onCancel={pinpoint.onCancel}
        />
      ) : activeBooking ? (
        <ScrollView
          contentContainerStyle={[
            styles.activeContent,
            compact && styles.compactActiveContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.activeHeadingRow}>
            {isMatching ? (
              <View style={styles.matchingHeadingCopy}>
                <Text
                  numberOfLines={1}
                  style={[styles.heading, styles.matchingTitle, { color: tokens.colors.text }]}
                >
                  {bookingState.rematchGeneration > 0
                    ? t("booking.searchingAgain")
                    : t("status.matching")}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.activeSubtitle, { color: tokens.colors.muted }]}
                >
                  {fareText
                    ? `${selectedTierName} · ${fareText}`
                    : selectedTierName}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.activeHeadingCopy}>
                  <Text style={[styles.heading, { color: tokens.colors.text }]}>
                    {bookingState.requestStatus === "in_progress"
                      ? t("status.progress")
                      : t("status.arriving")}
                  </Text>
                  <Text style={[styles.activeSubtitle, { color: tokens.colors.muted }]}>{selectedTierName}</Text>
                </View>
                {fareText ? <Text style={[styles.fare, { color: tokens.colors.text }]}>{fareText}</Text> : null}
              </>
            )}
          </View>
          {isMatching ? (
            <View
              accessibilityLabel={t("status.matching")}
              accessibilityRole="progressbar"
              onLayout={({ nativeEvent }) =>
                setSearchTrackWidth(nativeEvent.layout.width)
              }
              style={[styles.searchProgressTrack, { backgroundColor: tokens.colors.border }]}
            >
              <Animated.View
                style={[
                  styles.searchProgressFill,
                  {
                    backgroundColor: tokens.colors.blue,
                    transform: [
                      {
                        translateX: searchProgress.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-48, searchTrackWidth],
                        }),
                      },
                    ],
                  },
                ]}
              />
            </View>
          ) : bookingState.driver ? (
            <>
              <View style={styles.driverRow}>
                <View style={[styles.driverAvatar, { backgroundColor: tokens.colors.primarySoft }]}>
                  <Text style={[styles.driverInitials, { color: tokens.colors.monochrome }]}>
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
                {bookingState.driver.rating !== null &&
                Number.isFinite(bookingState.driver.rating) &&
                bookingState.driver.rating > 0 ? (
                  <View style={styles.driverRating}>
                    <Ionicons name="star" size={14} color={tokens.colors.monochrome} />
                    <Text style={[styles.driverRatingText, { color: tokens.colors.monochrome }]}>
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
                <View style={styles.etaRow}>
                  <Ionicons
                    name="navigate-circle-outline"
                    size={22}
                    color={tokens.colors.muted}
                  />
                  <Text style={[styles.etaHeadline, { color: tokens.colors.text }]}>
                    {t("booking.arrivingIn")} {Math.ceil(arrivalSeconds / 60)} min
                  </Text>
                </View>
              ) : null}
              <View style={styles.actionsRow}>
                <DriverAction
                  icon="call-outline"
                  label={t("booking.callDriver")}
                  darkMode={darkMode}
                  disabled={!bookingState.driver.phone}
                  hint={
                    bookingState.driver.phone
                      ? undefined
                      : t("booking.contactUnavailable")
                  }
                  onPress={
                    bookingState.driver.phone
                      ? () =>
                          void Linking.openURL(
                            `tel:${bookingState.driver!.phone}`,
                          ).catch(() => undefined)
                      : undefined
                  }
                />
                <DriverAction
                  icon="chatbubble-ellipses-outline"
                  label={t("booking.chat")}
                  darkMode={darkMode}
                  disabled={!bookingState.requestId}
                  hint={
                    bookingState.requestId
                      ? undefined
                      : t("booking.contactUnavailable")
                  }
                  onPress={
                    bookingState.requestId
                      ? () =>
                          router.push(
                            `/trip-chat?orderId=${encodeURIComponent(bookingState.requestId!)}&actor=customer` as never,
                          )
                      : undefined
                  }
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
            <View style={styles.searchStatusRow}>
              <ActivityIndicator size="small" color={tokens.colors.monochrome} />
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
        </ScrollView>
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
              {quoteError === "OUT_OF_SERVICE_AREA"
                ? t("serviceArea.unavailable")
                : t("booking.routeRetryError")}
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
              void booking.book(
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                selectedFilter === "comfort" ? "comfort" : "start",
              );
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
              : tokens.colors.monochrome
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
    borderRadius: 0,
    borderTopWidth: 0,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: "transparent",
    overflow: "visible",
  },
  content: {
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.lg,
    paddingBottom: 100,
  },
  activeContent: {
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.lg,
    gap: tokens.spacing.md,
  },
  compactActiveContent: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.sm,
    gap: tokens.spacing.sm,
  },
  activeHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.md,
  },
  activeHeadingCopy: { flex: 1, gap: tokens.spacing.xxs },
  matchingHeadingCopy: { flex: 1, gap: tokens.spacing.xxs },
  matchingTitle: { marginBottom: 0 },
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
    color: tokens.colors.monochrome,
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
  searchProgressTrack: {
    height: 4,
    overflow: "hidden",
    borderRadius: tokens.radii.pill,
  },
  searchStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
  },
  searchProgressFill: {
    width: 48,
    height: "100%",
    borderRadius: tokens.radii.pill,
  },
  driverRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
  },
  driverAvatar: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.primarySoft,
  },
  driverInitials: {
    color: tokens.colors.monochrome,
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
  etaRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingTop: tokens.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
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
    minHeight: 46,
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
  driverRatingText: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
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
