import { RideMap } from "@/components/RideMap";
import { AppText, Divider, ShimmerBar, Timeline } from "@/components/ui/primitives";
import { Button } from "@/components/ui/buttons";
import { TextField, Switch } from "@/components/ui/inputs";
import { PlateBadge, Section, ScreenState } from "@/components/ui/kit";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { TapScale } from "@/components/ui/VonixMotion";
import { useRouter } from "expo-router";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  requestRouteQuote,
  fetchOrderStatus,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import type { RouteQuote, VonixPlace, RequestStatus } from "@/type";
import { removeActiveRide } from "@/services/activeRides";
import { finishTrackingActivity } from "@/services/liveActivity";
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
  requestStatusChanged,
  clearTripSession,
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
import { loadPassengerProfile } from "@/components/account/accountStorage";
import { validatePhone, formatPhoneInput, type PhoneCountry } from "@/services/phoneValidation";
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
  Alert,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  Dimensions,
} from "react-native";
import { useBookingFlow } from "@/hooks/useBookingFlow";

type DeliveryMode = "send" | "receive";

const DIRECTION_MODES: readonly DeliveryMode[] = ["send", "receive"];

const SHEET_FRAC = 0.66;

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

function createStyles(tokens: ReturnType<typeof useTokens>, footerHeight: number) {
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
      zIndex: 25,
      justifyContent: "flex-end",
      pointerEvents: "box-none",
    },
    trackingCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 16,
      width: "100%",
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
    trackingActions: {
      gap: 8,
    },
    trackingAwaiting: {
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      paddingVertical: 24,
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
    cancelButton: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    textButton: {
      flex: 1,
    },
    bottomSheet: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
    },
    sheetSurface: {
      backgroundColor: colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      overflow: "hidden",
      flex: 1,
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
      paddingBottom: footerHeight + 24,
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
    recipientPhoneInputContainer: {
      flex: 1,
      minWidth: 0,
      height: 50,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      overflow: "hidden",
    },
    recipientPhoneInputInner: {
      flex: 1,
      minWidth: 0,
      height: 50,
      color: tokens.colors.text,
      fontSize: 15,
      paddingHorizontal: 14,
    },
    recipientPhoneInputFocused: {
      borderColor: colors.brandGreen,
    },
    recipientTypeRow: {
      flexDirection: "row",
      gap: 8,
      marginBottom: 4,
    },
    recipientPill: {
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
    recipientPillActive: {
      borderColor: colors.text,
      borderWidth: 1.5,
      backgroundColor: colors.surface,
    },
    recipientPhoneRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      width: "100%",
    },
    countryPill: {
      flexShrink: 0,
      paddingHorizontal: 10,
      paddingVertical: 13,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    countryPillActive: {
      borderColor: colors.text,
      borderWidth: 1.5,
      backgroundColor: colors.surface,
    },
    countryPillInactive: {
      borderColor: colors.border,
      borderWidth: 1,
      backgroundColor: colors.surfaceMuted,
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
    helperNotice: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.xs,
      paddingHorizontal: 0,
      paddingVertical: tokens.spacing.xs,
      borderRadius: 0,
      borderWidth: 0,
      marginBottom: 2,
      alignSelf: "center",
    },
    helperIcon: {
      flexShrink: 0,
      pointerEvents: "none",
    },
    helperText: {
      fontSize: 12,
      fontWeight: "500",
      letterSpacing: -0.1,
      lineHeight: 15,
      color: colors.textMuted,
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
  const trackingSheetHeight = Math.min(Math.round(windowHeight * 0.5), 560);
  const [footerHeight, setFooterHeight] = useState(110);

  const footerLayout = useCallback((event: any) => {
    setFooterHeight(event.nativeEvent.layout.height);
  }, []);

  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const quote = useSelector(selectQuote);
  const booking = useSelector(selectBooking);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "business">("cash");
  const { book, cancel, isSubmitting } = useBookingFlow("moped", paymentMethod);

  const auth = useAuthState();
  const signedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();

  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("send");
  const [packageType, setPackageType] = useState<MopedPackageType>("envelope");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("+374");
  const [recipientType, setRecipientType] = useState<"for-me" | "another">("for-me");
  const [recipientPhoneCountry, setRecipientPhoneCountry] = useState<PhoneCountry>("AM");
  const [isPhoneFocused, setIsPhoneFocused] = useState(false);
  const [accountPhone, setAccountPhone] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [doorToDoor, setDoorToDoor] = useState(true);
  const [thermalBag, setThermalBag] = useState(false);
  const [expressVsScheduled, setExpressVsScheduled] = useState<"express" | "scheduled">("express");
  const [restrictedGoodsConfirmed, setRestrictedGoodsConfirmed] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [scheduledPickupAt, setScheduledPickupAt] = useState<string | undefined>(undefined);
  const [formTouched, setFormTouched] = useState(false);
  const [cameraFocusKey, setCameraFocusKey] = useState(0);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingRetryKey, setTrackingRetryKey] = useState(0);

  const styles = useMemo(() => createStyles(tokens, footerHeight), [tokens, footerHeight]);

  const quoteRef = useRef<AbortController | null>(null);

  const contactName = recipientType === "for-me" ? (accountName ?? "") : recipientName;
  const contactPhone = recipientType === "for-me" ? (accountPhone ?? "") : recipientPhone;

  const markTouched = useCallback(() => setFormTouched(true), []);

  const deliveryDetails = useMemo<Extract<DeliveryBookingDetails, { service: "moped" }>>(() => {
    const base = buildMopedDeliveryDetails({
      packageType,
      recipientName: contactName.trim(),
      recipientPhone: formatPhoneInput(recipientPhoneCountry, contactPhone),
      note,
    });
    return {
      ...base,
      doorToDoor,
      ...(thermalBag ? { packageType: "thermal_bag" as MopedPackageType } : {}),
    };
  }, [doorToDoor, note, packageType, recipientType, accountName, accountPhone, recipientName, recipientPhone, recipientPhoneCountry, thermalBag]);

  const isValid = useMemo(() => {
    if (!origin || !destination) return false;
    if (deliveryMode === "send") {
      return (
        isMopedDeliveryComplete("send", contactName, contactPhone) &&
        validatePhone(recipientPhoneCountry, contactPhone) &&
        restrictedGoodsConfirmed
      );
    }
    return restrictedGoodsConfirmed;
  }, [deliveryMode, contactName, contactPhone, recipientPhoneCountry, restrictedGoodsConfirmed, origin, destination]);

  const deliveryValid = isValid;

  useEffect(() => {
    let active = true;
    void getStoredPaymentMethod().then((method) => {
      if (active) setPaymentMethod(method);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Load the logged-in account's phone/name for the default "For me" recipient.
  // Never pre-fill recipient data when no account is authenticated: a persisted
  // local profile must never leak into a guest / logged-out session.
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void loadPassengerProfile().then((profile) => {
      if (!active || !profile) return;
      setAccountPhone(profile.phone || null);
      setAccountName(profile.name || null);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [signedIn]);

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
    !(signedIn && booking.requestId);

  const disableReason = useMemo(() => {
    if (signedIn && booking.requestId) return t("cargo.orderActive");
    if (!origin) return t("booking.reasonPickupMissing");
    if (!destination) return t("booking.reasonDropoffMissing");
    if (!contactName.trim()) return t("delivery.recipientRequired");
    if (!validatePhone(recipientPhoneCountry, contactPhone)) return t("cargo.reasonPhone");
    if (!deliveryValid) {
      if (deliveryMode === "send") {
        if (!restrictedGoodsConfirmed) return t("booking.prohibitedGoodsTitle");
      }
      return t("delivery.recipientRequired");
    }
    if (!quote || fareAmd == null) return t("cargo.reasonQuote");
    return null;
  }, [booking.requestId, origin, destination, contactName, contactPhone, recipientPhoneCountry, deliveryValid, deliveryMode, restrictedGoodsConfirmed, quote, fareAmd, t]);

  const handleBook = useCallback(() => {
    setFormTouched(true);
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

  const isTracking = Boolean(
    booking.requestId && String(booking.service ?? "").toLowerCase() === "moped",
  );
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
    const requestId = booking.requestId;
    if (!requestId) return;
    Alert.alert(
      t("booking.cancelConfirmTitle"),
      t("booking.cancelConfirmMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("booking.cancelConfirm"),
          style: "destructive",
          onPress: async () => {
            try {
              await cancel();
              dispatch(clearTripSession());
              void removeActiveRide(requestId).catch((cause: unknown) => {
                console.error("Could not remove the cancelled moped order from the active list.", cause);
              });
              void finishTrackingActivity(requestId, "cancelled").catch((cause: unknown) => {
                console.error("Could not dismiss the cancelled moped Live Activity.", cause);
              });
              router.replace("/(tabs)");
            } catch (cause) {
              Alert.alert(
                t("booking.cancelFailedTitle"),
                t("booking.cancelFailedMessage"),
                [{ text: t("common.close"), style: "cancel" }],
              );
            }
          },
        },
      ],
    );
  }, [cancel, dispatch, router, booking.requestId, t]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)");
    }
  }, [router]);

  // Re-fetch the active order/dispatch status when the user retries after a
  // tracking timeout, so the sheet reflects the latest server state instead of
  // staying stuck on skeleton bars.
  const refetchOrderStatus = useCallback(async () => {
    if (!booking.requestId) return;
    try {
      const status = await fetchOrderStatus(booking.requestId);
      if (status) {
        dispatch(
          requestStatusChanged({
            requestId: booking.requestId,
            status: status as RequestStatus,
            occurredAt: new Date().toISOString(),
          }),
        );
      }
    } catch {
      // Swallow: the error UI already communicates the problem to the user.
    }
  }, [booking.requestId, dispatch]);

  // When an order is active but no driver has been assigned for too long, stop
  // showing permanent skeleton bars and surface an actionable error fallback.
  useEffect(() => {
    if (!isTracking || driver) return;
    const timer = setTimeout(() => {
      setTrackingError("The courier is taking longer than expected to assign.");
    }, 30000);
    return () => clearTimeout(timer);
  }, [isTracking, driver, trackingRetryKey]);

  const viewActiveOrder = useCallback(() => {
    // Already on the live tracking screen: re-anchor the camera on the order.
    setCameraFocusKey((key) => key + 1);
  }, []);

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
        bottomPadding={
          isTracking
            ? trackingSheetHeight + insets.bottom
            : Math.min(
                sheetHeight + footerHeight + insets.bottom + 24,
                Math.max(windowHeight - (insets.top + 130) - 180, 180),
              )
        }
        forceDarkMap={darkMode}
        hideEtaPill
        service="moped"
        cameraFocus={
          origin?.location
            ? { location: origin.location, key: String(cameraFocusKey) }
            : null
        }
      />
      <View
        style={[
          styles.floatingHeader,
          {
            top: insets.top + 8,
            paddingTop: insets.top + 8,
            zIndex: 20,
            backgroundColor: tokens.colors.surface,
            ...tokens.shadows.floating,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: tokens.colors.border,
          },
        ]}
      >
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
          {t("delivery.deliveryTitle")}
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
        <View
          style={[
            styles.trackingOverlay,
            { height: trackingSheetHeight + insets.bottom, paddingHorizontal: 16, paddingBottom: 16 },
          ]}
        >
          {trackingError ? (
            <View style={styles.trackingCard}>
              <AppText variant="sectionTitle" weight="semibold">
                {t("error.title")}
              </AppText>
              <AppText variant="bodyCompact" numberOfLines={2} style={{ color: tokens.colors.text, marginBottom: 12 }}>
                {trackingError}
              </AppText>
              <View style={styles.trackingActions}>
                <Button
                  label={t("error.retry")}
                  onPress={() => {
                    setTrackingError(null);
                    setTrackingRetryKey((key) => key + 1);
                    void refetchOrderStatus();
                  }}
                  fullWidth
                />
                <Button label={t("ride.viewOrder")} onPress={viewActiveOrder} fullWidth />
              </View>
              <TouchableOpacity
                accessibilityLabel={t("common.back")}
                accessibilityRole="button"
                onPress={handleBack}
                style={[styles.textButton, { marginTop: 8 }]}
                hitSlop={8}
              >
                <AppText variant="captionSmall" weight="semibold" style={{ color: tokens.colors.textMuted, textAlign: "center" }}>
                  {t("common.back")}
                </AppText>
              </TouchableOpacity>
            </View>
          ) : (
            <ScreenState
              loading={isFindingDriver && !driver}
              loadingRows={2}
              error={booking.bookingError ? { title: t("error.title"), description: booking.bookingError, onRetry: booking.requestId ? refetchOrderStatus : handleBook, retryLabel: t("error.retry") } : null}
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
                            {(driver.name || "?").charAt(0).toUpperCase()}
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
                              const phone = driver.phone ?? driver.vehicleRegistration;
                              if (phone) void Linking.openURL(`tel:${phone}`);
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
                              const phone = driver.phone ?? driver.vehicleRegistration;
                              if (phone) {
                                void Linking.openURL(
                                  `https://wa.me/${phone}?text=${encodeURIComponent(t("booking.chatMessage"))}`,
                                );
                              }
                            }}
                            style={styles.contactPill}
                            hitSlop={8}
                          >
                            <Ionicons name="chatbubble-outline" size={18} color={tokens.colors.text} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={t("booking.cancel")}
                            onPress={handleCancel}
                            style={[styles.contactPill, styles.cancelButton]}
                            hitSlop={8}
                          >
                            <Ionicons name="close-circle-outline" size={18} color={tokens.colors.danger} />
                          </TouchableOpacity>
                        </View>
                      </View>
                      <Timeline items={trackingSteps} />
                    </>
                  ) : (
                    // Placed / accepted / awaiting courier: no driver yet — never an empty card.
                    <View style={styles.trackingAwaiting}>
                      <ActivityIndicator size="small" color={tokens.colors.textMuted} />
                      <AppText variant="bodyCompact" tone="muted" style={{ textAlign: "center" }}>
                        {t("tracking.findingCourier")}
                      </AppText>
                    </View>
                  )}
                </View>
              }
            />
          )}
        </View>
      ) : (
        <View style={[styles.bottomSheet, { height: sheetHeight }]}>
          <View style={styles.sheetSurface}>
            <View style={styles.sheetHandle} />
            <KeyboardAvoidingView behavior="padding">
              <ScrollView
                contentContainerStyle={[styles.sheetContent, { paddingBottom: footerHeight + insets.bottom + 24 }]}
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
                      <View style={styles.recipientTypeRow}>
                        <TapScale
                          accessibilityRole="button"
                          accessibilityState={{ selected: recipientType === "for-me" }}
                          onPress={() => setRecipientType("for-me")}
                          style={[styles.recipientPill, recipientType === "for-me" && styles.recipientPillActive]}
                        >
                          <AppText variant="label" weight="semibold" numberOfLines={1} ellipsizeMode="tail" style={{ color: recipientType === "for-me" ? tokens.colors.text : tokens.colors.textMuted }}>
                            {t("delivery.recipientForMe")}
                          </AppText>
                        </TapScale>
                        <TapScale
                          accessibilityRole="button"
                          accessibilityState={{ selected: recipientType === "another" }}
                          onPress={() => setRecipientType("another")}
                          style={[styles.recipientPill, recipientType === "another" && styles.recipientPillActive]}
                        >
                          <AppText variant="label" weight="semibold" style={{ color: recipientType === "another" ? tokens.colors.text : tokens.colors.textMuted }}>
                            {t("delivery.recipientAnotherPerson")}
                          </AppText>
                        </TapScale>
                      </View>
                      {recipientType === "for-me" ? (
                        <>
                          <TextField
                            label={t("delivery.recipientName")}
                            value={accountName ?? ""}
                            editable={false}
                            placeholder={t("delivery.recipientNamePlaceholder")}
                            leftIcon="person-outline"
                          />
                          <View style={styles.recipientPhoneRow}>
                            <View style={styles.countryPill}>
                              <AppText variant="captionSmall" weight="semibold" style={{ color: tokens.colors.textMuted }}>
                                {recipientPhoneCountry === "AM" ? "🇦🇲 +374" : "🇷🇺 +7"}
                              </AppText>
                            </View>
                            <View
                              style={[
                                styles.recipientPhoneInputContainer,
                                isPhoneFocused ? styles.recipientPhoneInputFocused : {},
                              ]}
                            >
<TextInput
                                accessibilityLabel={t("delivery.recipientPhone")}
                                autoComplete="tel"
                                editable={false}
                                keyboardType="phone-pad"
                                onFocus={() => setIsPhoneFocused(true)}
                                onBlur={() => setIsPhoneFocused(false)}
                                placeholder={t("delivery.recipientPhonePlaceholder")}
                                value={accountPhone ?? ""}
                                style={styles.recipientPhoneInputInner}
                            />
                            </View>
                          </View>
                        </>
                      ) : (
                        <>
                          <TextField
                            label={t("delivery.recipientName")}
                            value={recipientName}
                            onChangeText={setRecipientName}
                            placeholder={t("delivery.recipientNamePlaceholder")}
                            leftIcon="person-outline"
                          />
                          <View style={styles.recipientPhoneRow}>
                            <TouchableOpacity
                              accessibilityRole="button"
                              onPress={() => setRecipientPhoneCountry(recipientPhoneCountry === "AM" ? "RU" : "AM")}
                              style={[
                                styles.countryPill,
                                recipientPhoneCountry === "AM" ? styles.countryPillActive : styles.countryPillInactive,
                              ]}
                              hitSlop={8}
                            >
                              <AppText variant="captionSmall" weight="semibold" style={{ color: tokens.colors.text }}>
                                {recipientPhoneCountry === "AM" ? "🇦🇲 +374" : "🇷🇺 +7"}
                              </AppText>
                            </TouchableOpacity>
                            <View
                              style={[
                                styles.recipientPhoneInputContainer,
                                isPhoneFocused ? styles.recipientPhoneInputFocused : {},
                              ]}
                            >
<TextInput
                                accessibilityLabel={t("delivery.recipientPhone")}
                                autoComplete="tel"
                                keyboardType="phone-pad"
                                onFocus={() => setIsPhoneFocused(true)}
                                onBlur={() => setIsPhoneFocused(false)}
                                onChangeText={setRecipientPhone}
                                placeholder={t("delivery.recipientPhonePlaceholder")}
                                value={recipientPhone}
                                style={styles.recipientPhoneInputInner}
                            />
                            </View>
                          </View>
                          {!deliveryValid && deliveryMode === "send" && formTouched ? (
                            <View
                              style={styles.helperNotice}
                              pointerEvents="none"
                            >
                              <Ionicons
                                name="information-circle-outline"
                                size={16}
                                color="#6B7280"
                                style={styles.helperIcon}
                              />
                              <AppText
                                variant="captionSmall"
                                style={[
                                  styles.helperText,
                                  { color: "#4B5563" },
                                ]}
                                numberOfLines={2}
                              >
                                {t("delivery.recipientValidationError")}
                              </AppText>
                            </View>
                          ) : null}
                        </>
                      )}
                      <TextField
                        label={t("delivery.noteLabel")}
                        value={note}
                        onChangeText={setNote}
                        placeholder={t("delivery.notePlaceholder")}
                        leftIcon="chatbubble-outline"
                      />
                        {!deliveryValid && recipientType === "for-me" && formTouched ? (
                          <View
                            style={styles.helperNotice}
                            pointerEvents="none"
                          >
                          <Ionicons
                            name="information-circle-outline"
                            size={16}
                            color="#6B7280"
                            style={styles.helperIcon}
                          />
                          <AppText
                            variant="captionSmall"
                            style={[
                              styles.helperText,
                              { color: "#4B5563" },
                            ]}
                            numberOfLines={2}
                          >
                            {t("delivery.recipientRequired")}
                          </AppText>
                        </View>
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
                    trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
                    thumbColor={doorToDoor ? tokens.colors.onMonochrome : tokens.colors.surface}
                  />
                  <Switch
                    label={t("delivery.thermalBagOption")}
                    value={thermalBag}
                    onValueChange={(v) => setThermalBag(v)}
                    trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
                    thumbColor={thermalBag ? tokens.colors.onMonochrome : tokens.colors.surface}
                  />
                  <Switch
                    label={t("booking.prohibitedGoodsTitle")}
                    subtitle={t("booking.prohibitedGoodsDescription")}
                    value={restrictedGoodsConfirmed}
                    onValueChange={setRestrictedGoodsConfirmed}
                    trackColor={{ false: tokens.colors.border, true: tokens.colors.monochrome }}
                    thumbColor={restrictedGoodsConfirmed ? tokens.colors.onMonochrome : tokens.colors.surface}
                  />
                </Section>
              </View>
            </ScrollView>
            </KeyboardAvoidingView>
            <View style={[styles.stickyFooter, { paddingBottom: insets.bottom + 24 }]} onLayout={footerLayout}>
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
              {!canBook && disableReason && (
                <View
                  style={styles.helperNotice}
                  pointerEvents="none"
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color="#6B7280"
                    style={styles.helperIcon}
                  />
                  <AppText
                    variant="captionSmall"
                    style={[
                      styles.helperText,
                      { color: "#4B5563" },
                    ]}
                    numberOfLines={2}
                  >
                    {disableReason}
                  </AppText>
                </View>
              )}
              <Button
                label={t("delivery.orderDelivery")}
                onPress={handleBook}
                fullWidth
                disabled={!canBook}
                loading={isSubmitting}
                style={{ borderRadius: tokens.radii.pill, minHeight: 54 }}
              />
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

