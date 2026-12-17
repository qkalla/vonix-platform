import { RideMap } from "@/components/RideMap";
import { AppText, Divider, ShimmerBar, Timeline } from "@/components/ui/primitives";
import { Button } from "@/components/ui/buttons";
import { TextField, Switch } from "@/components/ui/inputs";
import { PlateBadge, Section, ScreenState } from "@/components/ui/kit";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { PhoneNumberInput } from "@/components/PhoneNumberInput";
import { TapScale } from "@/components/ui/VonixMotion";
import { useRouter } from "expo-router";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { createBooking } from "@/services/vonixApi";
import {
  requestRouteQuote,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import type { RouteQuote, VonixPlace } from "@/type";
import { getStoredPaymentMethod } from "@/services/paymentMethod";
import {
  selectOrigin,
  selectDestination,
  selectRouteStops,
  selectBooking,
  selectQuote,
  addRouteStop,
  removeRouteStop,
  quoteSucceeded,
  quoteFailed,
} from "@/store/vonixSlices";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  buildMopedDeliveryDetails,
  isMopedDeliveryComplete,
  MOPED_PACKAGE_OPTIONS,
  type MopedPackageType,
} from "@/services/deliveryPricing";
import { formatAmd } from "@/services/orderTotals";
import { isValidE164Phone, normalizePhoneInput } from "@/services/phoneNumber";
import { Ionicons } from "@expo/vector-icons";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
  ScrollView,
  Dimensions,
} from "react-native";
import { useBookingFlow } from "@/hooks/useBookingFlow";

type DeliveryMode = "send" | "receive";

const DIRECTION_MODES: readonly DeliveryMode[] = ["send", "receive"];

const SHEET_FRAC = 0.66;
const FOOTER_HEIGHT = 110;

function formatDistanceMeters(meters: number): string {
  return meters >= 1_000
    ? `${(meters / 1_000).toFixed(1)} km`
    : `${Math.round(meters)} m`;
}

/** Strip a leading "lat, lng" coordinate pair (and surrounding whitespace) from a
 * reverse-geocoded description so address cards never show raw coordinates. */
function cleanDescription(description?: string | null): string {
  if (!description) return "";
  const cleaned = description
    .replace(/^[-+]?\d{1,2}(?:\.\d+)?\s*,\s*[-+]?\d{1,3}(?:\.\d+)?\s*,?\s*/, "")
    .trim();
  return cleaned || description.trim();
}

function createStyles(tokens: ReturnType<typeof useTokens>) {
  const { colors, radii, spacing } = tokens;
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    floatingHeader: {
      position: "absolute",
      left: 0,
      right: 0,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingTop: Math.max(spacing.xs, 8),
      zIndex: 20,
    },
    routeEtaPill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 20,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    headerTitle: {
      fontSize: 20,
      fontWeight: "600",
      color: colors.text,
      flex: 1,
      textAlign: "center",
    },
    trackingOverlay: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      paddingBottom: 24,
    },
    trackingCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 16,
      marginHorizontal: 16,
    },
    trackingHeader: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 12,
    },
    trackingShimmer: {
      gap: 8,
      marginBottom: 16,
    },
    shimmerSecond: {
      marginTop: 4,
    },
    shimmerThird: {
      marginTop: 4,
    },
    driverCard: {
      flexDirection: "column",
      alignItems: "flex-start",
      gap: 8,
      paddingVertical: 10,
      width: "100%",
    },
    driverAvatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surfaceMuted,
      alignItems: "center",
      justifyContent: "center",
    },
    driverCopy: {
      flex: 1,
      gap: 4,
      minWidth: 0,
    },
    driverMeta: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      flexWrap: "wrap",
    },
    driverActionsRow: {
      flexDirection: "row",
      gap: 8,
      marginTop: 4,
    },
    contactPill: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    textButton: {
      flex: 1,
    },
    bottomSheet: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: 700,
    },
    sheetSurface: {
      backgroundColor: colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      overflow: "hidden",
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.divider,
      alignSelf: "center",
      marginVertical: 8,
    },
    sheetContent: {
      paddingHorizontal: 16,
      paddingBottom: FOOTER_HEIGHT + 24,
      gap: 16,
    },
    formSection: {
      gap: 8,
    },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.divider,
      marginVertical: 4,
    },
    addressCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 16,
      marginBottom: 12,
    },
    addressRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 12,
    },
    addStopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-start",
      paddingVertical: 12,
      gap: 8,
    },
    addressCopy: {
      gap: 2,
      flexShrink: 1,
    },
    addressText: {
      color: colors.text,
    },
    stopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 10,
    },
    stopText: {
      color: colors.text,
      flexShrink: 1,
    },
    stopRemove: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    stopRemoveText: {
      color: colors.text,
    },
    addStopIcon: {
      marginRight: 8,
    },
    addStopText: {
      color: colors.text,
    },
    mapRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 12,
    },
    mapIcon: {
      marginRight: 10,
    },
    mapText: {
      color: colors.text,
    },
    directionRow: {
      flexDirection: "row",
      gap: 10,
    },
    directionCard: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 14,
      borderWidth: 1,
    },
    directionCardActive: {
      borderWidth: 1.5,
    },
    directionCopy: {
      gap: 2,
    },
    packageTierRow: {
      gap: 10,
      paddingVertical: 4,
    },
    packageTier: {
      width: 176,
      padding: 14,
      borderRadius: 16,
      gap: 6,
      borderWidth: 1,
      alignItems: "center",
    },
    packageTierSelected: {
      borderWidth: 1.5,
    },
    tierFooter: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      marginTop: 6,
    },
    phoneInput: {
      height: 50,
      borderRadius: 12,
      borderWidth: 1,
      paddingHorizontal: 14,
      fontSize: 15,
    },
    receiveHintSection: {
      paddingVertical: 8,
    },
    windowRow: {
      flexDirection: "row",
      gap: 8,
    },
    windowPill: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    windowPillActive: {
      borderColor: colors.text,
      borderWidth: 1.5,
    },
    stickyFooter: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.divider,
      paddingHorizontal: 16,
      paddingVertical: 12,
      paddingBottom: 24,
    },
    footerRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 10,
    },
    paymentPillRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    totalRow: {
      flexDirection: "row",
      alignItems: "baseline",
      gap: 6,
    },
    backPill: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    gpsPill: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    pill: {
      borderWidth: StyleSheet.hairlineWidth,
    },
  });
}

export default function MopedScreen() {
  const { t } = useLanguage();
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { height: windowHeight } = Dimensions.get("window");
  const sheetHeight = Math.round(windowHeight * SHEET_FRAC);

  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const quote = useSelector(selectQuote);
  const booking = useSelector(selectBooking);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "business">("cash");
  const { book, isSubmitting } = useBookingFlow("moped", paymentMethod);

  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<MopedPackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [note, setNote] = useState("");
  const [doorToDoor, setDoorToDoor] = useState(true);
  const [thermalBag, setThermalBag] = useState(false);
  const [expressVsScheduled, setExpressVsScheduled] = useState<"express" | "scheduled">("express");
  const [restrictedGoodsConfirmed, setRestrictedGoodsConfirmed] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [scheduledPickupAt, setScheduledPickupAt] = useState<string | undefined>(undefined);
  const [cameraFocusKey, setCameraFocusKey] = useState(0);

  const styles = useMemo(() => createStyles(tokens), [tokens]);

  const quoteRef = useRef<AbortController | null>(null);

  const deliveryDetails = useMemo<Extract<DeliveryBookingDetails, { service: "moped" }>>(() => {
    const base = buildMopedDeliveryDetails({
      packageType,
      recipientName: recipientName.trim(),
      recipientPhone: normalizePhoneInput(recipientPhone),
      note,
    });
    return {
      ...base,
      doorToDoor,
      ...(thermalBag ? { packageType: "thermal_bag" as MopedPackageType } : {}),
    };
  }, [doorToDoor, note, packageType, recipientName, recipientPhone, thermalBag]);

  const isValid = useMemo(() => {
    if (!origin || !destination) return false;
    if (deliveryMode === "send") {
      return (
        isMopedDeliveryComplete("send", recipientName, recipientPhone) &&
        isValidE164Phone(recipientPhone) &&
        restrictedGoodsConfirmed
      );
    }
    return restrictedGoodsConfirmed;
  }, [deliveryMode, recipientName, recipientPhone, restrictedGoodsConfirmed, origin, destination]);

  const deliveryValid = isValid;

  useEffect(() => {
    let active = true;
    void getStoredPaymentMethod().then((method) => {
      if (active) setPaymentMethod(method);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!origin || !destination || booking.requestId) return;
    if (stops.some((stop) => stop === null)) return;

    quoteRef.current = new AbortController();
    const signal = quoteRef.current.signal;
    setQuoteLoading(true);
    setQuoteError(null);

    const deliveryCapacity =
      deliveryDetails.service === "moped"
        ? {
            packageType: deliveryDetails.packageType,
          }
        : undefined;

    void requestRouteQuote(
      "moped",
      origin,
      destination,
      signal,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      "start",
      stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
      deliveryCapacity,
    )
      .then((result: RouteQuote) => {
        if (signal.aborted) return;
        setQuoteLoading(false);
        dispatch(quoteSucceeded(result));
      })
      .catch((cause: unknown) => {
        if (signal.aborted) return;
        setQuoteLoading(false);
        const message = cause instanceof Error ? cause.message : "Quote failed.";
        setQuoteError(message);
        dispatch(quoteFailed(message));
      });

    return () => {
      quoteRef.current?.abort();
    };
  }, [
    origin,
    destination,
    stops,
    booking.requestId,
    expressVsScheduled,
    scheduledPickupAt,
    deliveryDetails.packageType,
  ]);

  const fareAmd = quote?.fareAmd;
  const etaMinutes =
    quote?.etaMinutes ??
    (quote ? Math.max(1, Math.ceil(quote.durationSeconds / 60)) : undefined);
  const distanceMeters = quote?.distanceMeters;

  const canBook =
    deliveryValid &&
    Boolean(quote) &&
    fareAmd != null &&
    !quoteLoading &&
    !isSubmitting &&
    !booking.requestId;

  const handleBook = useCallback(() => {
    if (!canBook || !origin || !destination || !quote) return;
    setQuoteError(null);
    void book(
      undefined,
      deliveryDetails,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      undefined,
      { pickupNote: note },
      undefined,
      undefined,
    );
  }, [
    canBook,
    origin,
    destination,
    quote,
    deliveryDetails,
    expressVsScheduled,
    scheduledPickupAt,
    note,
    book,
  ]);

  const isTracking = Boolean(booking.requestId && booking.service === "moped");
  const isFindingDriver =
    isTracking && booking.requestStatus === "matching" && !booking.driver;
  const driver = booking.driver;

  const trackingSteps = useMemo(() => {
    if (isFindingDriver) {
      return [
        { title: t("tracking.findingCourier"), current: true },
        { title: t("tracking.step.pickup") },
        { title: t("tracking.step.inTransit") },
        { title: t("tracking.step.delivered") },
      ];
    }
    if (driver) {
      return [
        { title: t("tracking.step.pickup"), complete: true },
        { title: t("tracking.step.inTransit"), current: true },
        { title: t("tracking.step.delivered") },
      ];
    }
    return [
      { title: t("tracking.findingCourier"), current: true },
      { title: t("tracking.step.pickup") },
      { title: t("tracking.step.inTransit") },
      { title: t("tracking.step.delivered") },
    ];
  }, [isFindingDriver, driver, t]);

  const handleCancel = useCallback(() => {
    if (!booking.requestId) return;
    void createBooking({
      service: "moped",
      origin: origin!,
      destination: destination!,
      stops: stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
      quoteId: quote!.id,
      paymentMethod,
      deliveryDetails,
      scheduledPickupAt: expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      pickupNote: note.trim() || undefined,
    });
  }, [booking.requestId]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)");
    }
  }, [router]);

  const openPlacePicker = useCallback(
    (target: "origin" | "destination") => {
      router.push(`/location-picker?target=${target}`);
    },
    [router],
  );

  const openMapPicker = useCallback(() => {
    router.push(`/location-picker?target=${origin ? "destination" : "origin"}`);
  }, [router, origin]);

  const handleAddStop = useCallback(() => {
    dispatch(addRouteStop());
  }, [dispatch]);

  const handleRemoveStop = useCallback(
    (index: number) => {
      dispatch(removeRouteStop(index));
    },
    [dispatch],
  );

  return (
    <View style={styles.container}>
      <RideMap
        showsUserLocation={true}
        deliveryPins
        showMetrics={false}
        bottomPadding={sheetHeight + FOOTER_HEIGHT + insets.bottom + 24}
        forceDarkMap={darkMode}
        hideEtaPill
        cameraFocus={{
          location: origin?.location ?? { lat: 40.1792, lng: 44.4991 },
          key: String(cameraFocusKey),
        }}
      />
      <View style={[styles.floatingHeader, { top: insets.top + 8, zIndex: 20 }]}>
        <View style={styles.backPill}>
          <TouchableOpacity
            accessibilityLabel="Go back"
            accessibilityRole="button"
            onPress={handleBack}
            style={[
              styles.pill,
              {
                backgroundColor: tokens.colors.surfaceMuted,
                borderColor: tokens.colors.border,
                ...tokens.shadows.floating,
              },
            ]}
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
          </TouchableOpacity>
        </View>
        <AppText
          variant="screenTitle"
          weight="semibold"
          style={styles.headerTitle}
        >
          {t("delivery.mopedTitle")}
        </AppText>
        {quote && fareAmd != null && distanceMeters != null ? (
          <View style={styles.routeEtaPill}>
            <Ionicons name="time-outline" size={14} color={tokens.colors.textMuted} />
            <AppText
              variant="captionSmall"
              weight="semibold"
              style={{ color: tokens.colors.textMuted, marginLeft: 6 }}
            >
              {etaMinutes ?? 0} min · {(distanceMeters / 1000).toFixed(1)} km
            </AppText>
          </View>
        ) : null}
      </View>
      {isTracking ? (
        <View style={styles.trackingOverlay}>
          <ScreenState
            loading={isFindingDriver && !driver}
            loadingRows={2}
            error={booking.bookingError ? { title: t("error.title"), description: booking.bookingError, onRetry: handleBook, retryLabel: t("error.retry") } : null}
            children={
              <View style={styles.trackingCard}>
                <View style={styles.trackingHeader}>
                  <AppText variant="sectionTitle" weight="semibold">
                    {t("tracking.findingCourier")}
                  </AppText>
                </View>
                {isFindingDriver && !driver ? (
                  <View style={styles.trackingShimmer}>
                    <ShimmerBar width="100%" height={10} radius={tokens.radii.pill} />
                    <ShimmerBar width="70%" height={10} radius={tokens.radii.pill} style={styles.shimmerSecond} />
                    <ShimmerBar width="40%" height={10} radius={tokens.radii.pill} style={styles.shimmerThird} />
                  </View>
                ) : driver ? (
                  <>
                    <View style={styles.driverCard}>
                      <View style={styles.driverAvatar}>
                        <AppText weight="semibold" style={{ color: tokens.colors.text }}>
                          {driver.name.charAt(0).toUpperCase()}
                        </AppText>
                      </View>
                      <View style={styles.driverCopy}>
                        <AppText variant="bodyCompact" weight="semibold" numberOfLines={1} ellipsizeMode="tail" style={{ color: tokens.colors.text }}>
                          {driver.name}
                        </AppText>
                        <View style={styles.driverMeta}>
                          <AppText variant="captionSmall" tone="muted" numberOfLines={1} ellipsizeMode="tail" style={{ color: tokens.colors.textMuted }}>
                            {driver.rating != null ? `${driver.rating.toFixed(1)} · ${driver.vehicle}` : driver.vehicle}
                          </AppText>
                          <PlateBadge plateNumber={driver.plateNumber ?? driver.vehicleRegistration ?? "—"} />
                        </View>
                      </View>
                      <View style={styles.driverActionsRow}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={t("booking.callDriver")}
                          onPress={() => {
                            // Call driver
                          }}
                          style={styles.contactPill}
                          hitSlop={8}
                        >
                          <Ionicons name="call-outline" size={18} color={tokens.colors.text} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={t("booking.chat")}
                          onPress={() => {
                            // Chat with driver
                          }}
                          style={styles.contactPill}
                          hitSlop={8}
                        >
                          <Ionicons name="chatbubble-outline" size={18} color={tokens.colors.text} />
                        </TouchableOpacity>
                      </View>
                    </View>
                    <Timeline items={trackingSteps} />
                  </>
                ) : null}
              </View>
            }
          />
        </View>
      ) : (
        <View style={styles.bottomSheet}>
          <View style={styles.sheetSurface}>
            <View style={styles.sheetHandle} />
            <ScrollView
              contentContainerStyle={[styles.sheetContent, { paddingBottom: FOOTER_HEIGHT + insets.bottom + 24 }]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.addressCard}>
                <TouchableOpacity
                  accessibilityLabel={t("booking.pickup")}
                  accessibilityRole="button"
                  onPress={() => openPlacePicker("origin")}
                  style={styles.addressRow}
                  hitSlop={8}
                >
                  <View style={styles.addressCopy}>
                    <AppText variant="captionSmall" tone="muted">
                      {t("booking.pickup")}
                    </AppText>
                    <AppText
                      variant="bodyCompact"
                      weight="semibold"
                      numberOfLines={1}
                      style={styles.addressText}
                    >
                      {cleanDescription(origin?.description) || t("booking.pickup")}
                    </AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
                </TouchableOpacity>
                <Divider style={styles.divider} />

                <TouchableOpacity
                  accessibilityLabel={t("booking.dropoff")}
                  accessibilityRole="button"
                  onPress={() => openPlacePicker("destination")}
                  style={styles.addressRow}
                  hitSlop={8}
                >
                  <View style={styles.addressCopy}>
                    <AppText variant="captionSmall" tone="muted">
                      {t("booking.dropoff")}
                    </AppText>
                    <AppText
                      variant="bodyCompact"
                      weight="semibold"
                      numberOfLines={1}
                      style={styles.addressText}
                    >
                      {cleanDescription(destination?.description) || t("booking.dropoff")}
                    </AppText>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
                </TouchableOpacity>

                {stops.length > 0 ? (
                  <>
                    <Divider style={styles.divider} />
                    {stops.map((stop, index) => (
                      <View style={styles.stopRow} key={index}>
                        <AppText
                          variant="bodyCompact"
                          weight="semibold"
                          numberOfLines={1}
                          style={styles.stopText}
                        >
                          {cleanDescription(stop?.description) || `${t("booking.stop")} ${index + 1}`}
                        </AppText>
                        <TouchableOpacity
                          accessibilityLabel={t("booking.removeStop")}
                          accessibilityRole="button"
                          onPress={() => handleRemoveStop(index)}
                          style={styles.stopRemove}
                          hitSlop={8}
                        >
                          <AppText variant="captionSmall" weight="bold" style={styles.stopRemoveText}>
                            ×
                          </AppText>
                        </TouchableOpacity>
                      </View>
                    ))}
                    <Divider style={styles.divider} />
                  </>
                ) : null}

                <TouchableOpacity
                  accessibilityLabel={t("booking.addStop")}
                  accessibilityRole="button"
                  onPress={handleAddStop}
                  style={styles.addStopRow}
                  hitSlop={8}
                >
                  <Ionicons name="add" size={20} color={tokens.colors.text} style={styles.addStopIcon} />
                  <AppText variant="bodyCompact" weight="semibold" style={styles.addStopText}>
                    {t("booking.addStop")}
                  </AppText>
                </TouchableOpacity>
                <Divider style={styles.divider} />

                <TouchableOpacity
                  accessibilityLabel={t("locationPicker.tapMap")}
                  accessibilityRole="button"
                  onPress={openMapPicker}
                  style={styles.mapRow}
                  hitSlop={8}
                >
                  <Ionicons name="map" size={20} color={tokens.colors.textMuted} style={styles.mapIcon} />
                  <AppText variant="bodyCompact" weight="semibold" style={styles.mapText}>
                    {t("locationPicker.tapMap")}
                  </AppText>
                  <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.formSection}>
                <Section title={t("delivery.direction")}>
                  <View style={styles.directionRow}>
                    {DIRECTION_MODES.map((mode) => {
                      const active = deliveryMode === mode;
                      return (
                        <TapScale
                          key={mode}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => setDeliveryMode(mode)}
                          style={[
                            styles.directionCard,
                            active && styles.directionCardActive,
                            {
                              backgroundColor: active ? tokens.colors.surfaceMuted : tokens.colors.surface,
                              borderColor: tokens.colors.border,
                              borderWidth: active ? 1.5 : 1,
                            },
                          ]}
                        >
                          <Ionicons
                            name={mode === "send" ? "paper-plane-outline" : "arrow-down-circle-outline"}
                            size={22}
                            color={active ? tokens.colors.text : tokens.colors.textMuted}
                          />
                          <View style={styles.directionCopy}>
                            <AppText variant="bodyCompact" weight="semibold" style={{ color: tokens.colors.text }}>
                              {t(mode === "send" ? "delivery.sendPackage" : "delivery.receivePackage")}
                            </AppText>
                            <AppText variant="captionSmall" style={{ color: tokens.colors.textMuted }}>
                              {t(mode === "send" ? "delivery.sendHint" : "delivery.receiveHint")}
                            </AppText>
                          </View>
                        </TapScale>
                      );
                    })}
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.packageSize")}>
                  <ScrollView horizontal contentContainerStyle={styles.packageTierRow} showsHorizontalScrollIndicator={false}>
                    {MOPED_PACKAGE_OPTIONS.map((option) => {
                      const selected = packageType === option.id;
                      const quotedFare = selected && typeof fareAmd === "number" && fareAmd > 0 ? fareAmd : undefined;
                      const quotedEta = selected && typeof etaMinutes === "number" && etaMinutes > 0 ? etaMinutes : undefined;
                      return (
                        <TapScale
                          key={option.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setPackageType(option.id)}
                          style={[
                            styles.packageTier,
                            selected && styles.packageTierSelected,
                            {
                              backgroundColor: tokens.colors.surface,
                              borderColor: tokens.colors.border,
                              borderWidth: selected ? 1.5 : 1,
                            },
                          ]}
                        >
                          <Ionicons name={option.icon} size={22} color={selected ? tokens.colors.text : tokens.colors.textMuted} />
                          <AppText variant="label" weight="semibold" numberOfLines={1} style={{ color: tokens.colors.text }}>
                            {t(option.titleKey)}
                          </AppText>
                          <AppText variant="captionSmall" numberOfLines={2} style={{ color: tokens.colors.textMuted }}>
                            {t(option.detailKey)}
                          </AppText>
                          {quotedFare !== undefined || quotedEta !== undefined ? (
                            <View style={styles.tierFooter}>
                              {quotedFare !== undefined ? (
                                <AppText variant="bodyCompact" weight="bold" tabular style={{ color: tokens.colors.text }}>
                                  {formatAmd(quotedFare)}
                                </AppText>
                              ) : null}
                              {quotedEta !== undefined ? (
                                <AppText variant="captionSmall" tabular style={{ color: tokens.colors.textMuted }}>
                                  {`${quotedEta} min`}
                                </AppText>
                              ) : null}
                            </View>
                          ) : selected ? (
                            <View style={styles.tierFooter}>
                              <ShimmerBar width={64} height={14} />
                            </View>
                          ) : null}
                        </TapScale>
                      );
                    })}
                  </ScrollView>
                </Section>

                {deliveryMode === "send" ? (
                  <>
                    <Divider style={styles.divider} />
                    <Section title={t("delivery.recipient")}>
                      <TextField
                        label={t("delivery.recipientName")}
                        value={recipientName}
                        onChangeText={setRecipientName}
                        placeholder={t("delivery.recipientNamePlaceholder")}
                        leftIcon="person-outline"
                      />
                      <PhoneNumberInput
                        accessibilityLabel={t("delivery.recipientPhone")}
                        autoComplete="tel"
                        onChangeText={setRecipientPhone}
                        placeholder="+374 XX XXX XXX"
                        placeholderTextColor={tokens.colors.textSubtle}
                        value={recipientPhone}
                        style={[
                          styles.phoneInput,
                          { color: tokens.colors.text, backgroundColor: tokens.colors.surfaceMuted, borderColor: tokens.colors.border },
                        ]}
                      />
                      <TextField
                        label={t("delivery.noteLabel")}
                        value={note}
                        onChangeText={setNote}
                        placeholder={t("delivery.notePlaceholder")}
                        leftIcon="chatbubble-outline"
                      />
                      {!deliveryValid && deliveryMode === "send" ? (
                        <AppText variant="captionSmall" tone="danger">
                          {t("delivery.recipientRequired")}
                        </AppText>
                      ) : null}
                    </Section>
                  </>
                ) : (
                  <View style={styles.receiveHintSection}>
                    <AppText variant="bodyCompact" tone="muted">
                      {t("delivery.receiveHint")}
                    </AppText>
                  </View>
                )}

                <Divider style={styles.divider} />

                <Section title={t("delivery.window.express") === t("delivery.window.express") ? "Delivery window" : "Delivery window"}>
                  <View style={styles.windowRow}>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "express" }}
                      onPress={() => setExpressVsScheduled("express")}
                      style={[styles.windowPill, expressVsScheduled === "express" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "express" ? tokens.colors.text : tokens.colors.textMuted }}>
                        {t("delivery.window.express")}
                      </AppText>
                    </TapScale>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "scheduled" }}
                      onPress={() => setExpressVsScheduled("scheduled")}
                      style={[styles.windowPill, expressVsScheduled === "scheduled" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "scheduled" ? tokens.colors.text : tokens.colors.textMuted }}>
                        {t("delivery.window.scheduled")}
                      </AppText>
                    </TapScale>
                  </View>
                  {expressVsScheduled === "scheduled" ? (
                    <TextField
                      label={t("booking.scheduledFor")}
                      value={String(scheduledPickupAt ?? "")}
                      onChangeText={setScheduledPickupAt}
                      placeholder={t("reserve.chooseTime")}
                      leftIcon="time-outline"
                    />
                  ) : null}
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.optionsTitle")}>
                  <Switch
                    label={t("delivery.doorToDoorOption")}
                    value={doorToDoor}
                    onValueChange={setDoorToDoor}
                    trackColor={{ false: tokens.colors.surfaceMuted, true: tokens.colors.text }}
                    thumbColor={tokens.colors.surface}
                  />
                  <Switch
                    label={t("delivery.thermalBagOption")}
                    value={packageType === "thermal_bag"}
                    onValueChange={(v) => setThermalBag(v)}
                    trackColor={{ false: tokens.colors.surfaceMuted, true: tokens.colors.text }}
                    thumbColor={tokens.colors.surface}
                  />
                  <Switch
                    label={t("booking.prohibitedGoodsTitle")}
                    subtitle={t("booking.prohibitedGoodsDescription")}
                    value={restrictedGoodsConfirmed}
                    onValueChange={setRestrictedGoodsConfirmed}
                    trackColor={{ false: tokens.colors.surfaceMuted, true: tokens.colors.text }}
                    thumbColor={tokens.colors.surface}
                  />
                </Section>
              </View>
            </ScrollView>
            <View style={[styles.stickyFooter, { paddingBottom: insets.bottom + 24 }]}>
              <View style={styles.footerRow}>
                <View style={styles.paymentPillRow}>
                  <Ionicons name={paymentMethod === "cash" ? "cash-outline" : paymentMethod === "card" ? "card-outline" : "business-outline"} size={20} color={tokens.colors.textMuted} />
                  <AppText variant="label" weight="semibold" style={{ color: tokens.colors.text, marginLeft: tokens.spacing.xs }}>
                    {t(`payment.${paymentMethod}`)}
                  </AppText>
                </View>
                <View style={styles.totalRow}>
                  <AppText variant="label" weight="semibold" tone="muted">
                    {t("delivery.fareTotal")}
                  </AppText>
                  {quoteLoading ? (
                    <ShimmerBar width={120} height={18} radius={tokens.radii.pill} />
                  ) : (
                    <AppText variant="cardTitleCompact" weight="bold" tabular style={{ color: tokens.colors.text }}>
                      {fareAmd != null ? formatAmd(fareAmd) : "—"}
                    </AppText>
                  )}
                </View>
              </View>
              <Button
                label={t("delivery.orderDelivery")}
                onPress={handleBook}
                fullWidth
                disabled={!canBook}
                loading={isSubmitting}
              />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

