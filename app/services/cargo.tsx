import { RideMap } from "@/components/RideMap";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { TapScale } from "@/components/ui/VonixMotion";
import { AppText, Divider, ShimmerBar, Timeline } from "@/components/ui/primitives";
import { Button } from "@/components/ui/buttons";
import { TextField, Switch } from "@/components/ui/inputs";
import { PlateBadge, Section, InfoRow, ScreenState } from "@/components/ui/kit";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import {
  requestRouteQuote,
  getBookingStatus,
  type DeliveryBookingDetails,
} from "@/services/vonixApi";
import { loadActiveTripSnapshot } from "@/services/activeTripStorage";
import { RouteQuote, VonixPlace, CargoVehicleClass } from "@/type";
import {
  buildCargoDeliveryDetails,
  CARGO_LOADER_SURCHARGE_AMD,
  CARGO_PACKING_SURCHARGE_AMD,
  CARGO_SIZE_ORDER,
  CARGO_VEHICLE_SPECS,
  cargoAddOnFareAmd,
  type CargoSpecLocale,
} from "@/services/deliveryPricing";
import { getStoredPaymentMethod } from "@/services/paymentMethod";
import {
  selectOrigin,
  selectDestination,
  selectRouteStops,
  selectBooking,
  setService,
  restoreActiveTrip,
  selectQuote,
  addRouteStop,
  removeRouteStop,
  quoteSucceeded,
  quoteFailed,
  clearTripSession,
} from "@/store/vonixSlices";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import { formatAmd } from "@/services/orderTotals";
import { Ionicons } from "@expo/vector-icons";
import { loadPassengerProfile } from "@/components/account/accountStorage";
import { removeActiveRide } from "@/services/activeRides";
import { finishTrackingActivity } from "@/services/liveActivity";
import { validatePhone, PHONE_COUNTRIES, formatPhoneInput, type PhoneCountry } from "@/services/phoneValidation";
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
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  Dimensions,
} from "react-native";

type VehicleClass = CargoVehicleClass;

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
  const isDark = colors.background === "#111113";
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    navBar: {
      position: "absolute",
      left: 0,
      right: 0,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      zIndex: 20,
    },
    navTitle: {
      fontSize: 20,
      fontWeight: "600",
      color: colors.text,
      flex: 1,
      textAlign: "center",
    },
    navSpacer: {
      width: 44,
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
    backButton: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    collapsibleSection: {
      marginHorizontal: 16,
      marginTop: 8,
    },
    collapsibleHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 10,
    },
    collapsibleTitle: {
      color: colors.text,
      fontSize: tokens.typography.label.fontSize,
      fontWeight: "600",
    },
    collapsibleContent: {
      gap: 8,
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
    scopeRow: {
      flexDirection: "row",
      gap: 8,
      flexWrap: "wrap",
    },
    scopePill: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      minHeight: 36,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      flexShrink: 1,
      flexGrow: 0,
    },
    scopePillActive: {
      borderColor: colors.text,
      borderWidth: 1.5,
    },
    vehicleTierRow: {
      gap: 10,
      paddingVertical: 4,
    },
    packageTier: {
      width: 156,
      minHeight: 210,
      padding: 14,
      paddingBottom: 32,
      borderRadius: 18,
      gap: 8,
      borderWidth: 1,
      alignItems: "center",
      position: "relative",
    },
    packageTierSelected: {
      borderWidth: 1.5,
    },
    tierArtwork: {
      height: 64,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
    },
    tierArtworkImage: {
      width: 112,
      height: 64,
    },
    tierFooter: {
      marginTop: 6,
    },
    tierCheck: {
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    loadersRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: 8,
    },
    loadersLabel: {
      flex: 1,
      gap: 4,
    },
    counter: {
      flexDirection: "row",
      gap: 6,
    },
    counterOption: {
      minWidth: 44,
      height: 36,
      borderRadius: 10,
      borderWidth: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 10,
    },
    counterOptionActive: {
      transform: [{ scale: 1.02 }],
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
    stopReorder: {
      marginLeft: 8,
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
    loadersPillsRow: {
      flexDirection: "row",
      gap: 8,
      flexWrap: "wrap",
    },
    loadersPill: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      flexShrink: 1,
    },
    loadersPillActive: {
      borderColor: colors.text,
      borderWidth: 1.5,
    },
    tierBadge: {
      position: "absolute",
      top: 8,
      right: 8,
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: colors.surfaceMuted,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
  });
}

export default function CargoScreen() {
  const { t, language } = useLanguage();
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const { height: windowHeight } = Dimensions.get("window");
  const sheetHeight = Math.round(windowHeight * SHEET_FRAC);
  const [footerHeight, setFooterHeight] = useState(110);

  const footerLayout = useCallback((event: any) => {
    setFooterHeight(event.nativeEvent.layout.height);
  }, []);

  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const quote = useSelector(selectQuote);
  const booking = useSelector(selectBooking);
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "card" | "business">("cash");
  const { book, isSubmitting } = useBookingFlow("cargo", paymentMethod);

  const auth = useAuthState();
  const signedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();

  // Cold-start safety net: hydrate the active cargo order from activeTripStorage when
  // Redux booking state is empty (app restarted) so the tracking screen shows instead
  // of an empty booking form.
  useEffect(() => {
    if (booking.requestId || !orderId) return;
    let active = true;
    void loadActiveTripSnapshot().then((snapshot) => {
      if (!active || !snapshot || snapshot.requestId !== orderId) return;
      dispatch(restoreActiveTrip(snapshot));
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [dispatch, orderId, booking.requestId]);

  const [accountPhone, setAccountPhone] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);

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

  const [vehicleClass, setVehicleClass] = useState<VehicleClass>("small_van");
  const [movers, setMovers] = useState<0 | 1 | 2>(0);
  const [packingMaterials, setPackingMaterials] = useState(false);
  const [recipientType, setRecipientType] = useState<"for-me" | "another">("for-me");
  const [recipientPhoneCountry, setRecipientPhoneCountry] = useState<PhoneCountry>("AM");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [isPhoneFocused, setIsPhoneFocused] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [formTouched, setFormTouched] = useState(false);
  const [cargoNote, setCargoNote] = useState("");
  const [scope, setScope] = useState<"inCity" | "intercity" | "pickupPoints">("inCity");
  const [expressVsScheduled, setExpressVsScheduled] = useState<"express" | "scheduled">("express");
  const [scheduledPickupAt, setScheduledPickupAt] = useState<string | undefined>(undefined);
  const [floor, setFloor] = useState("");
  const [entrance, setEntrance] = useState("");
  const [freightElevator, setFreightElevator] = useState(false);

  const contactName = recipientType === "for-me" ? (accountName ?? "") : recipientName;
  const contactPhone = recipientType === "for-me" ? (accountPhone ?? "") : recipientPhone;

  const markTouched = useCallback(() => setFormTouched(true), []);

  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [cameraFocusKey, setCameraFocusKey] = useState(0);
  const [sheetExpanded, setSheetExpanded] = useState(false);

  const quoteRef = useRef<AbortController | null>(null);

  const locale = language as CargoSpecLocale;

  const styles = useMemo(() => createStyles(tokens, footerHeight), [tokens, footerHeight]);

  const deliveryDetails = useMemo<DeliveryBookingDetails>(() =>
    buildCargoDeliveryDetails({
      vehicleClass,
      movers,
      packingMaterials,
      contactName,
      contactPhone,
      scope,
      floor,
      entrance,
      freightElevator,
    }),
  [vehicleClass, movers, packingMaterials, contactName, contactPhone, scope, floor, entrance, freightElevator]);

  const addOnFareAmd = cargoAddOnFareAmd(movers, packingMaterials);

  const isValid = useMemo(() => {
    if (!origin || !destination) return false;
    if (!contactName.trim()) return false;
    return validatePhone(recipientPhoneCountry, contactPhone);
  }, [recipientType, accountName, accountPhone, recipientName, recipientPhone, recipientPhoneCountry, origin, destination]);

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

  // Normalize the service context so an accepted cargo booking switches this
  // screen into live tracking (isTracking gates on booking.service === "cargo").
  // Opening Cargo must NEVER wipe an active non-cargo order in Redux.
  useEffect(() => {
    if (!booking.requestId && booking.service !== "cargo") {
      dispatch(setService("cargo"));
    }
  }, [dispatch, booking.requestId, booking.service]);

  useEffect(() => {
    if (!origin || !destination || booking.requestId) return;
    if (stops.some((stop) => stop === null)) return;

    quoteRef.current = new AbortController();
    const signal = quoteRef.current.signal;
    setQuoteLoading(true);
    setQuoteError(null);

    const cargoDetails = {
      vehicleClass,
      movers,
      packingMaterials,
    };

    void requestRouteQuote(
      "cargo",
      origin,
      destination,
      signal,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      "start",
      stops.filter((stop): stop is NonNullable<typeof stop> => stop !== null),
      undefined,
      undefined,
      cargoDetails,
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
    vehicleClass,
    movers,
    packingMaterials,
  ]);

  const fareAmd = quote?.fareAmd;
  const etaMinutes =
    quote?.etaMinutes ??
    (quote ? Math.max(1, Math.ceil(quote.durationSeconds / 60)) : undefined);
  const distanceMeters = quote?.distanceMeters;

  const totalFareAmd = fareAmd != null ? fareAmd + addOnFareAmd : null;

  const canBook =
    deliveryValid &&
    Boolean(quote) &&
    fareAmd != null &&
    !quoteLoading &&
    !(signedIn && booking.requestId);

  const disableReason = useMemo(() => {
    if (signedIn && booking.requestId) return t("cargo.orderActive");
    if (!origin || !destination) {
      return !origin ? t("booking.reasonPickup") : t("booking.reasonDropoff");
    }
    if (!contactName.trim()) return t("cargo.recipientRequired");
    if (!validatePhone(recipientPhoneCountry, contactPhone)) return t("cargo.reasonPhone");
    if (!quote || fareAmd == null) return t("cargo.reasonQuote");
    return null;
  }, [booking.requestId, origin, destination, contactName, contactPhone, recipientPhoneCountry, quote, fareAmd, t]);

  const handleBook = useCallback(() => {
    setFormTouched(true);
    if (!canBook || !origin || !destination || !quote) return;
    setQuoteError(null);
    void book(
      undefined,
      deliveryDetails,
      expressVsScheduled === "scheduled" ? scheduledPickupAt : undefined,
      undefined,
      { pickupNote: cargoNote },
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
    cargoNote,
    book,
  ]);

  const isTracking = Boolean(
    booking.requestId && String(booking.service ?? "").toLowerCase() === "cargo",
  );
  const isFindingDriver =
    isTracking && booking.requestStatus === "matching" && !booking.driver;
  const driver = booking.driver;

  const trackingSteps = useMemo(() => {
    if (isFindingDriver) {
      return [
        { title: t("tracking.assigningVehicle"), current: true },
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
      { title: t("tracking.assigningVehicle"), current: true },
      { title: t("tracking.step.pickup") },
      { title: t("tracking.step.inTransit") },
      { title: t("tracking.step.delivered") },
    ];
  }, [isFindingDriver, driver, t]);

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

  const spec = vehicleClass ? CARGO_VEHICLE_SPECS[vehicleClass][locale] : null;

  return (
    <View style={styles.container}>
      <RideMap
        showsUserLocation={true}
        deliveryPins
        showMetrics={false}
        bottomPadding={Math.min(
          sheetHeight + footerHeight + insets.bottom + 24,
          Math.max(windowHeight - (insets.top + 130) - 180, 180),
        )}
        forceDarkMap={darkMode}
        hideEtaPill
        service="cargo"
        cameraFocus={{
          location: origin?.location ?? { lat: 40.1792, lng: 44.4991 },
          key: String(cameraFocusKey),
        }}
      />
      <View
        style={[
          styles.navBar,
          {
            top: insets.top + 8,
            paddingTop: insets.top + 8,
            backgroundColor: tokens.colors.surface,
            ...tokens.shadows.floating,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: tokens.colors.border,
          },
        ]}
      >
        <TouchableOpacity
          accessibilityLabel="Go back"
          accessibilityRole="button"
          onPress={handleBack}
          style={[
            styles.backPill,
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
        <AppText variant="screenTitle" weight="semibold" style={styles.navTitle}>
          {t("delivery.cargoTitle")}
        </AppText>
        <View style={styles.navSpacer} />
      </View>
      {quote &&
        fareAmd != null &&
        distanceMeters != null &&
        !isTracking && (
          <View style={[styles.routeEtaPill, { marginHorizontal: 16, marginTop: 8 }]}>
            <Ionicons name="time-outline" size={14} color={tokens.colors.textMuted} />
            <AppText
              variant="captionSmall"
              weight="semibold"
              style={{ color: tokens.colors.textMuted, marginLeft: 6 }}
            >
              {etaMinutes ?? 0} min · {(distanceMeters / 1000).toFixed(1)} km
            </AppText>
          </View>
        )}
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
                    {t("tracking.assigningVehicle")}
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
                          onPress={() => {}}
                          style={styles.contactPill}
                          hitSlop={8}
                        >
                          <Ionicons name="call-outline" size={18} color={tokens.colors.text} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={t("booking.chat")}
                          onPress={() => {}}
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
            <KeyboardAvoidingView behavior="padding">
              <ScrollView
                contentContainerStyle={[styles.sheetContent, { paddingBottom: footerHeight + insets.bottom + 24 }]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
              <View style={styles.formSection}>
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
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={tokens.colors.textMuted}
                    />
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
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={tokens.colors.textMuted}
                    />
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
                            <AppText
                              variant="captionSmall"
                              weight="bold"
                              style={styles.stopRemoveText}
                            >
                              ×
                            </AppText>
                          </TouchableOpacity>
                          <Ionicons
                            name="reorder-four"
                            size={18}
                            color={tokens.colors.textMuted}
                            style={styles.stopReorder}
                          />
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
                    <Ionicons
                      name="add"
                      size={20}
                      color={tokens.colors.text}
                      style={styles.addStopIcon}
                    />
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
                    <Ionicons
                      name="map"
                      size={20}
                      color={tokens.colors.textMuted}
                      style={styles.mapIcon}
                    />
                    <AppText variant="bodyCompact" weight="semibold" style={styles.mapText}>
                      {t("locationPicker.tapMap")}
                    </AppText>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={tokens.colors.textMuted}
                    />
                  </TouchableOpacity>
                </View>

                <Section>
                  <AppText variant="captionSmall" tone="muted" style={{ marginBottom: 6 }}>
                    Scope
                  </AppText>
                  <View style={styles.scopeRow}>
                    {[
                      { id: "inCity", label: t("delivery.scope.inCity") },
                      { id: "intercity", label: t("delivery.scope.intercity") },
                      { id: "pickupPoints", label: t("delivery.scope.pickupPoints") },
                    ].map((item) => (
                      <TapScale
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected: scope === item.id }}
                        onPress={() => setScope(item.id as "inCity" | "intercity" | "pickupPoints")}
                        style={[styles.scopePill, scope === item.id && styles.scopePillActive]}
                      >
                        <AppText
                          variant="label"
                          weight="semibold"
                          numberOfLines={1}
                          style={{
                            color: scope === item.id ? tokens.colors.text : tokens.colors.textMuted,
                            flexShrink: 1,
                          }}
                        >
                          {item.label}
                        </AppText>
                      </TapScale>
                    ))}
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Section title={t("delivery.vehicleSize")}>
                  <ScrollView horizontal contentContainerStyle={styles.vehicleTierRow} showsHorizontalScrollIndicator={false}>
                    {CARGO_SIZE_ORDER.map((tier) => {
                      const selected = vehicleClass === tier;
                      const specData = CARGO_VEHICLE_SPECS[tier][locale];
                      return (
                        <TapScale
                          key={tier}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          onPress={() => setVehicleClass(tier)}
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
                          <View style={styles.tierArtwork}>
                            <DeliveryVehicleArtwork
                              type={tier === "heavy_mover" ? "xl_sprinter" : tier}
                              photorealistic
                              transparent
                              style={styles.tierArtworkImage}
                            />
                          </View>
                          <AppText variant="label" weight="semibold" numberOfLines={1} style={{ color: tokens.colors.text, textAlign: "center" }}>
                            {t(`delivery.vehicle.${tier}`)}
                          </AppText>
                          <AppText variant="captionSmall" numberOfLines={2} style={{ color: tokens.colors.textMuted, textAlign: "center" }}>
                            {specData.dimensions}
                          </AppText>
                          <View style={styles.tierFooter}>
                            <AppText variant="bodyCompact" weight="bold" tabular style={{ color: tokens.colors.text, textAlign: "center" }}>
                              {specData.payload}
                            </AppText>
                          </View>
                          {selected && (
                            <View style={styles.tierBadge}>
                              <Ionicons name="checkmark" size={16} color={tokens.colors.text} />
                            </View>
                          )}
                        </TapScale>
                      );
                    })}
                  </ScrollView>
                </Section>

                <Divider style={styles.divider} />

                <Section
                  title={t("delivery.loaders")}
                  subtitle={
                    movers === 0
                      ? t("delivery.noLoadersHelp")
                      : `+${formatAmd(CARGO_LOADER_SURCHARGE_AMD[movers])}`
                  }
                >
                  <View style={styles.loadersPillsRow}>
                    {([0, 1, 2] as const).map((count) => {
                      const active = movers === count;
                      return (
                        <TapScale
                          key={count}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => setMovers(count)}
                          style={[styles.loadersPill, active && styles.loadersPillActive]}
                        >
                          <AppText
                            variant="label"
                            weight="semibold"
                            tabular
                            style={{ color: active ? tokens.colors.text : tokens.colors.textMuted }}
                          >
                            {count === 0 ? t("delivery.none") : `+${count}`}
                          </AppText>
                        </TapScale>
                      );
                    })}
                  </View>
                </Section>

                <Divider style={styles.divider} />

                <Switch
                  label={t("delivery.packing")}
                  subtitle={t("delivery.packingFare")}
                  value={packingMaterials}
                  onValueChange={setPackingMaterials}
                  trackColor={{ false: tokens.colors.surfaceMuted, true: tokens.colors.text }}
                  thumbColor={tokens.colors.text}
                />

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
                      <AppText variant="label" weight="semibold" numberOfLines={1} ellipsizeMode="tail" style={{ color: recipientType === "another" ? tokens.colors.text : tokens.colors.textMuted }}>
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
                            accessibilityLabel={t("cargo.recipientPhone")}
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
                            accessibilityLabel={t("cargo.recipientPhone")}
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
                      {!deliveryValid && recipientType === "another" && formTouched ? (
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
                    value={cargoNote}
                    onChangeText={setCargoNote}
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

                <Divider style={styles.divider} />

                <View style={styles.collapsibleSection}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setSheetExpanded((v) => !v)}
                    style={styles.collapsibleHeader}
                    hitSlop={8}
                  >
                    <AppText variant="captionSmall" weight="semibold" style={styles.collapsibleTitle}>
                      Access details
                    </AppText>
                    <Ionicons
                      name={sheetExpanded ? "chevron-up" : "chevron-down"}
                      size={18}
                      color={tokens.colors.textMuted}
                    />
                  </TouchableOpacity>
                  {sheetExpanded && (
                    <View style={styles.collapsibleContent}>
                      <TextField
                        label={t("delivery.noteLabel")}
                        value={cargoNote}
                        onChangeText={setCargoNote}
                        placeholder={t("delivery.notePlaceholder")}
                        leftIcon="chatbubble-outline"
                      />
                      <Divider style={styles.divider} />
                      <TextField
                        label={t("food.entrance")}
                        value={entrance}
                        onChangeText={setEntrance}
                        placeholder={t("booking.entrancePlaceholder")}
                        leftIcon="enter-outline"
                      />
                      <TextField
                        label={t("food.floor")}
                        value={floor}
                        onChangeText={setFloor}
                        placeholder="Floor"
                        leftIcon="location-outline"
                      />
                      <Switch
                        label="Freight elevator"
                        value={freightElevator}
                        onValueChange={setFreightElevator}
                        trackColor={{ false: tokens.colors.surfaceMuted, true: tokens.colors.text }}
                        thumbColor={tokens.colors.surface}
                      />
                    </View>
                  )}
                </View>

                <Divider style={styles.divider} />

                <Section title={t("delivery.window.express") === t("delivery.window.express") ? "Pickup timing" : "Pickup timing"}>
                  <View style={styles.windowRow}>
                    <TapScale
                      accessibilityRole="button"
                      accessibilityState={{ selected: expressVsScheduled === "express" }}
                      onPress={() => setExpressVsScheduled("express")}
                      style={[styles.windowPill, expressVsScheduled === "express" && styles.windowPillActive]}
                    >
                      <AppText variant="label" weight="semibold" style={{ color: expressVsScheduled === "express" ? tokens.colors.text : tokens.colors.textMuted }}>
                        In 5–30 min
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
              </View>
            </ScrollView>
            </KeyboardAvoidingView>
            <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 10) }]} onLayout={footerLayout}>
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
                      {totalFareAmd != null ? formatAmd(totalFareAmd) : "—"}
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
                label={t("cargo.orderCargo")}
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

