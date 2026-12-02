import { useRouter } from "expo-router";
import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, {
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Keyboard, Dimensions, KeyboardAvoidingView, Modal, PanResponder, Platform, LayoutAnimation, ScrollView, StyleSheet, TextInput, TouchableOpacity, UIManager, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { DriverStatusCard } from "@/components/DriverStatusCard";
import SearchBar, { type SearchTarget } from "@/components/SearchBar";
import type { ServiceFilter } from "@/components/ServicePicker";
import { serviceTypeForFilter } from "@/components/ServicePicker";
import { RideArcPicker } from "@/components/RideArcPicker";
import { VehicleOptionCard } from "@/components/VehicleOptionCard";
import { RideOptionsSheet } from "@/components/RideOptionsSheet";
import { RouteStopsSheet } from "@/components/RouteStopsSheet";
import { TripRatingSheet } from "@/components/TripRatingSheet";
import { RideMap } from "@/components/RideMap";
import { CenterPin } from "@/components/map/CenterPin";
import { PinpointPanel } from "@/components/PinpointPanel";
import { PlaceCard, type PlaceCardCandidate, type PlaceCardTarget } from "@/components/PlaceCard";
import { rememberRecentPlace } from "@/services/recentPlaces";
import { recordPlaceVisit } from "@/services/habits";
import { SectionIntroTransition } from "@/components/SectionIntroTransition";
import { sectionArtwork } from "@/constants/sectionArtwork";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import { useMapPinpoint } from "@/hooks/useMapPinpoint";
import { useOrderLiveActivity } from "@/hooks/useOrderLiveActivity";
import { useRouteEstimate } from "@/hooks/useRouteEstimate";
import { isValidBookingPlace } from "@/services/bookingValidation";
import {
  requestAvailableVehicles,
  requestRouteQuote,
  type AvailableVehicleOption,
  type DeliveryBookingDetails,
  type RideFareClass,
} from "@/services/vonixApi";
import { API_BASE_URL } from "@/config";
import { useTokens } from "@/components/ui/useTokens";
import { ModalAtmosphere } from "@/components/ModalAtmosphere";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  selectBooking,
  selectDestination,
  selectOrigin,
  selectQuote,
  selectQuoteError,
  selectQuoteStatus,
  selectRouteStops,
  selectService,
  addRouteStop,
  dismissCompletedRideRating,
  moveRouteStop,
  removeRouteStop,
  setRouteStop,
  setDestination,
  setOrigin,
  swapRouteEndpoints,
  setService,
} from "@/store/vonixSlices";
import type { Coordinate, RideOptions, RouteQuote, ServiceType, VonixPlace } from "@/type";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { ServiceLoadingState } from "@/components/ServiceLoadingState";
import { reverseGeocode } from "@/services/locationSearch";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import { TapScale } from "@/components/ui/VonixMotion";
import {
  getStoredPaymentMethod,
  setStoredPaymentMethod,
  type PaymentMethodChoice,
} from "@/services/paymentMethod";

type Props = {
  service: ServiceType;
  title: string;
  isRide?: boolean;
  hero?: ReactNode;
  deliveryOptions?:
    | ReactNode
    | ((fareAmd: number | undefined, etaMinutes: number | undefined) => ReactNode);
  deliveryDetails?: DeliveryBookingDetails;
  deliveryValid?: boolean;
  deliverySurchargeAmd?: number;
  scheduledPickupAt?: string;
  initialTarget?: SearchTarget;
};

const paymentMethodIcons: Record<
  PaymentMethodChoice,
  keyof typeof Ionicons.glyphMap
> = {
  cash: "cash-outline",
  card: "card-outline",
  business: "business-outline",
};

const formatAmd = (amount: number) =>
  new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount);

const RIDE_FILTERS = [
  "start",
  "comfort",
  "comfort_plus",
  "select",
  "multi_place",
  "business",
] as const;

const rideFareClassForFilter = (filter: ServiceFilter): RideFareClass =>
  filter === "select"
    ? "electro"
    : filter === "comfort_plus" ||
        filter === "multi_place" ||
        filter === "business" ||
        filter === "comfort"
      ? filter
      : "start";

export function ServiceBookingScreen({
  service: requestedService,
  title,
  isRide = false,
  hero,
  deliveryOptions,
  deliveryDetails,
  deliveryValid = true,
  deliverySurchargeAmd = 0,
  scheduledPickupAt,
  initialTarget,
}: Props) {
  const { getCurrentLocation } = useCurrentLocation();
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const { state: connectionState } = useConnectivity();
  const uiDark = darkMode;
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const [windowHeight] = useState(() => Dimensions.get("window").height);
  const [windowWidth] = useState(() => Dimensions.get("window").width);
  const [rideContentHeight, setRideContentHeight] = useState(0);
  const [confirmFooterHeight, setConfirmFooterHeight] = useState(0);
  const [deliverySheetExpanded, setDeliverySheetExpanded] = useState(true);
  const maxRideSheetHeight = Math.round(windowHeight * 0.68);
  const measuredRideSheetHeight =
    rideContentHeight + confirmFooterHeight + insets.bottom + 1;
  const isDeliveryBooking =
    !isRide && (requestedService === "moped" || requestedService === "cargo");
  const collapsedDeliverySheetHeight = Math.round(windowHeight * 0.5);
  const expandedDeliverySheetHeight = Math.round(windowHeight * 0.82);
  // True half-circle arch: radius equals half the floating sheet width so the
  // dome reads as a semicircle and the map shows cleanly at both bottom edges.
  const rideDomeRadius = Math.round((windowWidth - 20) / 2);
  const sheetHeight = isRide
    ? Math.min(
        maxRideSheetHeight,
        Math.max(measuredRideSheetHeight, insets.bottom + 96),
      )
    : isDeliveryBooking
      ? deliverySheetExpanded
        ? expandedDeliverySheetHeight
        : collapsedDeliverySheetHeight
      : Math.round(windowHeight * 0.4);
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const activeService = useSelector(selectService);
  const quote = useSelector(selectQuote);
  const quoteError = useSelector(selectQuoteError);
  const quoteStatus = useSelector(selectQuoteStatus);
  const bookingState = useSelector(selectBooking);
  const booking = useBookingFlow();
  const [placeCard, setPlaceCard] = useState<{
    target: PlaceCardTarget;
    coordinate: Coordinate;
    description: string | null;
    resolving: boolean;
  } | null>(null);
  const [entranceNote, setEntranceNote] = useState("");
  const [target, setTarget] = useState<SearchTarget>(
    initialTarget ?? (origin ? "destination" : "origin"),
  );
  const destinationInputRef = useRef<TextInput>(null);
  const focusDestinationAfterPickup = useRef(false);
  const [searchStopIndex, setSearchStopIndex] = useState<number | null>(null);
  const [rideIntroVisible, setRideIntroVisible] = useState(isRide);
  const [searchFocused, setSearchFocused] = useState(
    Boolean(initialTarget) && !isRide,
  );
  const [rideOptionsVisible, setRideOptionsVisible] = useState(false);
  const [rideDetailsOpen, setRideDetailsOpen] = useState<"note" | "fare" | "prefs" | false>(false);
  const maxRouteStops = isRide ? 3 : 6;
  const [stopsSheetVisible, setStopsSheetVisible] = useState(false);
  const [cargoUpgradeVisible, setCargoUpgradeVisible] = useState(false);
  const [parcelAcknowledgementKey, setParcelAcknowledgementKey] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodChoice>("cash");
  const [paymentSheetVisible, setPaymentSheetVisible] = useState(false);
  useEffect(() => {
    let active = true;
    void getStoredPaymentMethod().then((method) => {
      if (active) setPaymentMethod(method);
    });
    return () => {
      active = false;
    };
  }, []);
  const selectPaymentMethod = (method: PaymentMethodChoice) => {
    setPaymentMethod(method);
    setPaymentSheetVisible(false);
    selectionHaptic();
    void setStoredPaymentMethod(method);
  };
  const setDeliverySheetSnap = (expanded: boolean) => {
    if (Platform.OS === "android") {
      UIManager.setLayoutAnimationEnabledExperimental?.(true);
    }
    LayoutAnimation.configureNext(LayoutAnimation.Presets.spring);
    setDeliverySheetExpanded((current) =>
      current === expanded ? current : expanded,
    );
  };
  const [sheetHandlePanHandlers] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        Math.abs(gestureState.dy) > 5 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onPanResponderRelease: (_event, gestureState) => {
        if (gestureState.dy < -18 || gestureState.vy < -0.5) {
          setDeliverySheetSnap(true);
        } else if (gestureState.dy > 18 || gestureState.vy > 0.5) {
          setDeliverySheetSnap(false);
        }
      },
    }).panHandlers,
  );
  const [rideOptions, setRideOptions] = useState<RideOptions>({
    childSeat: false,
    petTransport: false,
    driverInstructions: "",
    bookForSomeoneElse: false,
    passengerName: "",
    passengerPhone: "",
    accessibilityOptions: [],
  });
  const [quoteRetryCount, setQuoteRetryCount] = useState(0);
  const previousConnectionState = useRef(connectionState);
  useEffect(() => {
    const restored =
      previousConnectionState.current === "offline" &&
      connectionState === "online";
    previousConnectionState.current = connectionState;
    if (restored) setQuoteRetryCount((count) => count + 1);
  }, [connectionState]);
  const [selectedFilter, setSelectedFilter] = useState<ServiceFilter>(
    requestedService === "moped"
      ? "moped"
      : requestedService === "cargo"
        ? "cargo"
        : "start",
  );
  const [lastTappedFilter, setLastTappedFilter] =
    useState<ServiceFilter | null>(null);
  const [rideCategoryQuoteResult, setRideCategoryQuoteResult] = useState<{
    key: string;
    quotes: Partial<Record<RideFareClass, RouteQuote>>;
  }>({ key: "", quotes: {} });
  const [offerResult, setOfferResult] = useState<{
    quoteId: string;
    status: "ready" | "failed";
    offers: AvailableVehicleOption[];
  } | null>(null);
  const [selectedOffer, setSelectedOffer] = useState<{
    quoteId: string;
    id: string;
  } | null>(null);
  const mapSelectionSequence = useRef(0);
  const placeCardSequence = useRef(0);
  const pinpoint = useMapPinpoint();
  const pinpointSheetHeight = Math.round(windowHeight * 0.34);
  const activeSheetHeight = pinpoint.active ? pinpointSheetHeight : sheetHeight;
  const [cameraFocus, setCameraFocus] = useState<{
    location: Coordinate;
    key: string;
  } | null>(null);
  const cameraFocusNonce = useRef(0);
  const quoteId = quote?.id;
  const requiresCargoUpgrade =
    requestedService === "moped" && quote?.dispatchCapacity === "cargo";
  const parcelConsentKey =
    requestedService === "moped" && quoteId && origin && destination
      ? JSON.stringify([
          quoteId,
          origin.location,
          destination.location,
          deliveryDetails,
        ])
      : "";
  const prohibitedGoodsConfirmed =
    requestedService !== "moped" ||
    (parcelConsentKey !== "" && parcelAcknowledgementKey === parcelConsentKey);
  const currentOfferResult =
    quoteId && offerResult?.quoteId === quoteId ? offerResult : null;
  const offers = currentOfferResult?.offers ?? [];
  const offersStatus =
    isRide || !origin || !destination || !quoteId
      ? "idle"
      : requiresCargoUpgrade
        ? "idle"
      : !API_BASE_URL
        ? "failed"
        : currentOfferResult?.status ?? "loading";
  const selectedOfferId =
    selectedOffer && selectedOffer.quoteId === quoteId
      ? selectedOffer.id
      : null;
  const categoryQuoteKey =
    isRide && origin && destination && stops.every((stop) => stop !== null)
      ? JSON.stringify([
          origin.location,
          destination.location,
          stops.map((stop) => stop?.location),
          scheduledPickupAt ?? "",
        ])
      : "";
  const rideCategoryQuotes =
    rideCategoryQuoteResult.key === categoryQuoteKey
      ? rideCategoryQuoteResult.quotes
      : {};
  useRouteEstimate(
    scheduledPickupAt,
    quoteRetryCount,
    rideFareClassForFilter(selectedFilter),
    deliveryDetails?.service === "moped"
      ? {
          packageType: deliveryDetails.packageType,
          ...(deliveryDetails.packageWeightKg === undefined
            ? {}
            : { packageWeightKg: deliveryDetails.packageWeightKg }),
          ...(deliveryDetails.packageDimensionsCm
            ? { packageDimensionsCm: deliveryDetails.packageDimensionsCm }
            : {}),
        }
      : undefined,
  );

  useEffect(() => {
    if (
      !isRide ||
      !API_BASE_URL ||
      !origin ||
      !destination ||
      stops.some((stop) => stop === null)
    ) {
      return;
    }
    const controller = new AbortController();
    const rideClasses: readonly RideFareClass[] = [
      "start",
      "comfort",
      "comfort_plus",
      "electro",
      "multi_place",
      "business",
    ];
    const completeStops = stops.filter(
      (stop): stop is NonNullable<typeof stop> => stop !== null,
    );
    void Promise.all(
      rideClasses.map((rideClass) =>
        requestRouteQuote(
          "taxi",
          origin,
          destination,
          controller.signal,
          scheduledPickupAt,
          rideClass,
          completeStops,
        ).then((result) => [rideClass, result] as const),
      ),
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        setRideCategoryQuoteResult({
          key: categoryQuoteKey,
          quotes: Object.fromEntries(results),
        });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Ride category fare estimates could not be loaded.", cause);
      });
    return () => controller.abort();
  }, [categoryQuoteKey, destination, isRide, origin, scheduledPickupAt, stops]);

  useOrderLiveActivity({
    orderId: isRide ? null : bookingState.requestId,
    serviceLabel: title,
    serviceKind:
      requestedService === "moped"
        ? "moped"
        : requestedService === "cargo"
          ? "cargo"
          : undefined,
    active: !isRide && Boolean(bookingState.requestId),
  });

  useEffect(() => {
    if (activeService !== requestedService) {
      dispatch(setService(requestedService));
    }
  }, [activeService, dispatch, requestedService]);

  useEffect(() => {
    if (
      isRide ||
      !API_BASE_URL ||
      !origin ||
      !destination ||
      !quoteId ||
      quoteStatus !== "ready" ||
      requiresCargoUpgrade ||
      bookingState.requestId
    ) {
      return;
    }
    const controller = new AbortController();
    void requestAvailableVehicles({
      service: requestedService,
      origin,
      destination,
      quoteId,
      scheduledPickupAt,
      signal: controller.signal,
    })
      .then((available) => {
        if (controller.signal.aborted) return;
        setOfferResult({ quoteId, status: "ready", offers: available });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Service vehicle search failed.", cause);
        setOfferResult({ quoteId, status: "failed", offers: [] });
      });
    return () => controller.abort();
  }, [
    bookingState.requestId,
    destination,
    origin,
    stops,
    quoteId,
    quoteStatus,
    requestedService,
    scheduledPickupAt,
    requiresCargoUpgrade,
    isRide,
  ]);

  const focusCameraOnPlace = (place: VonixPlace | null | undefined, scope: string) => {
    if (!place) return;
    cameraFocusNonce.current += 1;
    setCameraFocus({
      location: place.location,
      key: `${scope}:${place.location.lat.toFixed(5)},${place.location.lng.toFixed(5)}:${cameraFocusNonce.current}`,
    });
  };

  const placeScopeKey = (stopIndex: number | null) =>
    stopIndex === null ? target : `stop:${stopIndex}`;

  const selectMapPoint = async (coordinate: Coordinate) => {
    if (booking.isSubmitting) return;
    const sequence = ++mapSelectionSequence.current;
    setSearchFocused(false);
    Keyboard.dismiss();
    let description: string;
    try {
      description = (await reverseGeocode(coordinate, language)).description;
    } catch (cause) {
      console.warn("Could not resolve a street address for the selected map point.", cause);
      description = t("search.mapPoint");
    }
    if (sequence !== mapSelectionSequence.current) return;
    const place = {
      location: coordinate,
      description,
    };
    if (searchStopIndex !== null) {
      dispatch(setRouteStop({ index: searchStopIndex, place }));
    } else {
      dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
    }
    focusCameraOnPlace(place, String(placeScopeKey(searchStopIndex)));
    setSearchStopIndex(null);
  };

  /** Resolve a pressed pin's address, then show the real place card. */
  const openPlaceCardAt = async (target: PlaceCardTarget, coordinate: Coordinate) => {
    selectionHaptic();
    const sequence = ++placeCardSequence.current;
    setPlaceCard({ target, coordinate, description: null, resolving: true });
    try {
      const description = (await reverseGeocode(coordinate, language)).description;
      if (sequence === placeCardSequence.current) {
        setPlaceCard({ target, coordinate, description, resolving: false });
      }
    } catch (cause) {
      console.warn("Could not resolve the address for the pinned point.", cause);
      if (sequence === placeCardSequence.current) {
        setPlaceCard({ target, coordinate, description: null, resolving: false });
      }
    }
  };

  const confirmPlaceCard = (chosen: PlaceCardTarget, note: string) => {
    if (!placeCard) return;
    const place: VonixPlace = {
      location: placeCard.coordinate,
      description:
        placeCard.description ?? t("search.mapPoint"),
    };
    if (chosen === "stop") {
      dispatch(addRouteStop());
      dispatch(setRouteStop({ index: stops.length, place }));
    } else if (chosen === "origin") {
      dispatch(setOrigin(place));
      setEntranceNote(note);
    } else {
      dispatch(setDestination(place));
      setEntranceNote(note);
    }
    void rememberRecentPlace(place.description, place).catch(() => undefined);
    void recordPlaceVisit(place.description, place).catch(() => undefined);
    focusCameraOnPlace(place, chosen);
    setPlaceCard(null);
  };

  const applyDeviceLocationToSearch = async () => {
    const coordinate = await getCurrentLocation();
    if (!coordinate) return;
    let description = t("home.currentLocationLabel");
    try {
      description = (await reverseGeocode(coordinate, language)).description;
    } catch {
      // Keep the coordinate even if reverse geocoding is unavailable.
    }
    const place = { location: coordinate, description };
    if (searchStopIndex !== null) {
      dispatch(setRouteStop({ index: searchStopIndex, place }));
    } else {
      dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
    }
    focusCameraOnPlace(place, String(placeScopeKey(searchStopIndex)));
    setSearchStopIndex(null);
    setSearchFocused(false);
    Keyboard.dismiss();
  };

  const pinpointTargetLabel = (() => {
    if (!pinpoint.target) return "";
    if (pinpoint.target.kind === "stop") {
      return `${t("booking.stop")} ${pinpoint.target.index + 1}`;
    }
    return pinpoint.target.kind === "destination"
      ? t("booking.dropoff")
      : t("booking.pickup");
  })();

  const confirmPinpoint = () => {
    const pinpointTarget = pinpoint.target;
    const scope = pinpointTarget
      ? pinpointTarget.kind === "stop"
        ? `stop:${pinpointTarget.index}`
        : pinpointTarget.kind
      : target;
    const wasOrigin = pinpointTarget?.kind === "origin";
    const place = pinpoint.confirm();
    if (!place) return;
    focusCameraOnPlace(place, `pin:${scope}`);
    if (wasOrigin && !destination) {
      setTarget("destination");
    }
  };

  const setRideFilter = (filter: ServiceFilter) => {
    if (filter === selectedFilter && lastTappedFilter === filter) {
      setRideOptionsVisible(true);
      return;
    }
    if (filter !== selectedFilter) {
      setSelectedFilter(filter);
      dispatch(setService(serviceTypeForFilter(filter)));
    }
    setLastTappedFilter(filter);
  };
  const removeStop = (index: number) => {
    dispatch(removeRouteStop(index));
    setSearchStopIndex((current) =>
      current === index ? null : current !== null && current > index
        ? current - 1
        : current,
    );
  };
  const reorderStops = (from: number, to: number) => {
    if (
      from < 0 ||
      from >= stops.length ||
      to < 0 ||
      to >= stops.length ||
      from === to
    ) {
      return;
    }
    const direction: -1 | 1 = from < to ? 1 : -1;
    for (let index = from; index !== to; index += direction) {
      dispatch(moveRouteStop({ index, direction }));
    }
    setSearchStopIndex((current) => {
      if (current === null) return null;
      if (current === from) return to;
      if (from < to && current > from && current <= to) return current - 1;
      if (to < from && current >= to && current < from) return current + 1;
      return current;
    });
  };
  const focusRouteTarget = (
    nextTarget: SearchTarget,
    stopIndex: number | null = null,
  ) => {
    setTarget(nextTarget);
    setSearchStopIndex(stopIndex);
    setSearchFocused(true);
  };
  const swapEndpoints = () => {
    if (!origin && !destination) return;
    selectionHaptic();
    dispatch(swapRouteEndpoints());
  };

  const addStopAndSearch = () => {
    if (stops.length >= maxRouteStops || booking.isSubmitting) return;
    const index = stops.length;
    dispatch(addRouteStop());
    focusRouteTarget("destination", index);
  };

  useEffect(() => {
    if (
      !focusDestinationAfterPickup.current ||
      target !== "destination" ||
      !searchFocused
    ) {
      return;
    }
    focusDestinationAfterPickup.current = false;
    requestAnimationFrame(() => destinationInputRef.current?.focus());
  }, [searchFocused, target]);

  useEffect(() => {
    if (!rideIntroVisible) return;
    Keyboard.dismiss();
  }, [rideIntroVisible]);

  const selectedOfferOption =
    offers.find((offer) => offer.id === selectedOfferId) ?? null;
  const estimatedEtaMinutes =
    selectedOfferOption?.etaMinutes ??
    offers[0]?.etaMinutes ??
    quote?.etaMinutes ??
    (quote ? Math.max(1, Math.ceil(quote.durationSeconds / 60)) : undefined);
  const deliveryFareAmd = quote
    ? (selectedOfferOption?.fareAmd ?? quote.fareAmd) + deliverySurchargeAmd
    : undefined;
  const deliveryOptionsContent =
    typeof deliveryOptions === "function"
      ? deliveryOptions(deliveryFareAmd, estimatedEtaMinutes)
      : deliveryOptions;
  const selectedCategoryLabel = t(
    isRide
      ? `service.${selectedFilter === "select" ? "electro" : selectedFilter}`
      : deliveryDetails?.service === "cargo"
        ? `delivery.vehicle.${deliveryDetails.vehicleClass}`
        : deliveryDetails?.service === "moped"
          ? `delivery.package.${deliveryDetails.packageType}`
          : `service.${requestedService}`,
  );
  const canBook =
    deliveryValid &&
    prohibitedGoodsConfirmed &&
    !requiresCargoUpgrade &&
    isValidBookingPlace(origin) &&
    isValidBookingPlace(destination) &&
    stops.every((stop) => isValidBookingPlace(stop)) &&
    Boolean(quote) &&
    quoteStatus === "ready" &&
    !booking.isSubmitting;
  const confirmDisabled = !canBook;
  const actionDisabled = confirmDisabled && !requiresCargoUpgrade;
  const disabledReason = booking.isSubmitting
    ? null
    : !isValidBookingPlace(origin)
      ? t("booking.reasonPickup")
      : !isValidBookingPlace(destination)
        ? t("booking.reasonDropoff")
        : stops.some((stop) => !isValidBookingPlace(stop))
          ? t("booking.reasonStops")
          : !quote || quoteStatus !== "ready"
            ? t("booking.reasonQuote")
            : requestedService === "moped" && !prohibitedGoodsConfirmed
              ? t("booking.reasonProhibited")
              : null;
  const beginBooking = () => {
    if (requiresCargoUpgrade) {
      setCargoUpgradeVisible(true);
      return;
    }
    const confirmedDeliveryDetails =
      deliveryDetails?.service === "moped"
        ? { ...deliveryDetails, prohibitedGoodsConfirmed: true }
        : deliveryDetails;
    void booking.book(
      selectedOfferOption?.id,
      confirmedDeliveryDetails,
      scheduledPickupAt,
      isRide ? rideOptions : undefined,
    );
  };
  const navigateBack = () => {
    selectionHaptic();
    router.dismissTo("/(tabs)");
  };
  const bookingHeading = (
    <View style={styles.bookingHeading}>
      <TouchableOpacity
        accessibilityLabel="Go back"
        accessibilityRole="button"
        hitSlop={8}
        onPress={navigateBack}
        style={[
          styles.backButton,
          uiDark && {
            backgroundColor: tokens.colors.surface,
            borderWidth: 0,
            borderColor: "transparent",
          },
        ]}
      >
        <Ionicons
          name="arrow-back"
          size={20}
          color={uiDark ? tokens.colors.text : tokens.colors.blue}
        />
      </TouchableOpacity>
      {isDeliveryBooking ? (
        <TouchableOpacity
          accessibilityLabel={
            deliverySheetExpanded
              ? t("booking.collapseDeliveryOptions")
              : t("booking.expandDeliveryOptions")
          }
          accessibilityRole="button"
          accessibilityState={{ expanded: deliverySheetExpanded }}
          hitSlop={8}
          onPress={() => setDeliverySheetSnap(!deliverySheetExpanded)}
          style={[styles.sheetSnapButton, uiDark && styles.sheetSnapButtonDark]}
        >
          <Ionicons
            name={deliverySheetExpanded ? "chevron-down" : "chevron-up"}
            size={18}
            color={uiDark ? tokens.colors.onPrimary : tokens.colors.blue}
          />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <SectionIntroTransition
      onIntroVisibilityChange={(visible) => {
        setRideIntroVisible(visible);
      }}
      section={
        requestedService === "taxi"
          ? "rides"
          : requestedService === "cargo"
            ? "cargo"
            : "moped"
      }
      title={title}
      artwork={
        requestedService === "taxi"
          ? sectionArtwork.rides
          : requestedService === "cargo"
            ? sectionArtwork.cargo
            : sectionArtwork.moped
      }
    >
    <View style={styles.screen}>
      <View pointerEvents={searchFocused ? "none" : "auto"} style={StyleSheet.absoluteFill}>
        <RideMap
          onMapPress={selectMapPoint}
          onPinPress={(pin) => {
            const point = pin === "A" ? origin?.location : destination?.location;
            if (!point) return;
            void openPlaceCardAt(pin === "A" ? "origin" : "destination", point);
          }}
          pickupEtaMinutes={estimatedEtaMinutes}
          deliveryPins={requestedService !== "taxi"}
          showMetrics={!pinpoint.active}
          bottomPadding={activeSheetHeight}
          forceDarkMap={darkMode}
          pinpoint={pinpoint.active ? { focus: pinpoint.focus } : null}
          onMapCenterChange={pinpoint.handleCenterChange}
          cameraFocus={cameraFocus}
        />
      </View>
      <View pointerEvents="box-none" style={styles.overlay}>
      <StatusBar style={uiDark ? "light" : "dark"} />
      {!searchFocused ? (
        <View
          style={[
            styles.topHeader,
            { paddingTop: insets.top + 6 },
          ]}
        >
          <TouchableOpacity
            accessibilityLabel="Go back"
            accessibilityRole="button"
            hitSlop={8}
            onPress={navigateBack}
            style={[
              styles.backButton,
              uiDark && {
                backgroundColor: tokens.colors.surface,
                borderWidth: 0,
                borderColor: "transparent",
              },
            ]}
          >
            <Ionicons
              name="arrow-back"
              size={20}
              color={uiDark ? tokens.colors.onPrimary : tokens.colors.blue}
            />
          </TouchableOpacity>
          <Text
            numberOfLines={1}
            style={[styles.topHeaderTitle, uiDark && styles.topHeaderTitleDark]}
          >
            {t(
              `service.${
                requestedService === "taxi"
                  ? "ride"
                  : requestedService === "cargo"
                    ? "cargo"
                    : "moped"
              }`,
            )}
          </Text>
          {isDeliveryBooking ? (
            <TouchableOpacity
              accessibilityLabel={
                deliverySheetExpanded
                  ? t("booking.collapseDeliveryOptions")
                  : t("booking.expandDeliveryOptions")
              }
              accessibilityRole="button"
              accessibilityState={{ expanded: deliverySheetExpanded }}
              hitSlop={8}
              onPress={() => setDeliverySheetSnap(!deliverySheetExpanded)}
              style={[styles.sheetSnapButton, uiDark && styles.sheetSnapButtonDark]}
            >
              <Ionicons
                name={deliverySheetExpanded ? "chevron-down" : "chevron-up"}
                size={18}
                color={uiDark ? tokens.colors.onPrimary : tokens.colors.blue}
              />
            </TouchableOpacity>
          ) : (
            <View style={styles.topHeaderSpacer} />
          )}
        </View>
      ) : null}
      {pinpoint.active ? (
        <CenterPin top={Math.round(windowHeight / 2)} />
      ) : null}
      {isRide && !searchFocused && !pinpoint.active && quote ? (
        <View
          pointerEvents="none"
          style={[styles.rideMetricsPill, { top: insets.top + 10 }]}
        >
          <Text style={styles.rideMetricsDistance} numberOfLines={1}>
            {quote.distanceMeters >= 1000
              ? `${(quote.distanceMeters / 1000).toFixed(1)} km`
              : `${Math.round(quote.distanceMeters)} m`}
          </Text>
          <View style={styles.rideMetricsDivider} />
          <Text style={styles.rideMetricsEta} numberOfLines={1}>
            {estimatedEtaMinutes !== undefined ? `~${estimatedEtaMinutes} min` : "—"}
          </Text>
          <View style={styles.rideMetricsDivider} />
          <Text style={styles.rideMetricsFare} numberOfLines={1}>
            {formatAmd(quote.fareAmd)}
          </Text>
        </View>
      ) : null}
      <KeyboardAvoidingView
        pointerEvents="box-none"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardContainer}
      >
        <View
          pointerEvents="auto"
          style={[
            styles.sheet,
            searchFocused && styles.expandedSearchSheet,
            {
              height: searchFocused ? undefined : activeSheetHeight,
              paddingTop: searchFocused ? insets.top + 6 : 0,
              paddingBottom: insets.bottom,
              backgroundColor: tokens.colors.surface,
            },
            uiDark && styles.darkSheet,
            isRide &&
              !searchFocused &&
              !pinpoint.active && [
                styles.rideDomeSheet,
                {
                  borderTopLeftRadius: rideDomeRadius,
                  borderTopRightRadius: rideDomeRadius,
                },
              ],
          ]}
        >
          {isDeliveryBooking && !searchFocused && !pinpoint.active ? (
            <View
              accessibilityLabel={t("booking.deliveryOptionsHandle")}
              accessibilityActions={[
                {
                  name: "increment",
                  label: t("booking.expandDeliveryOptions"),
                },
                {
                  name: "decrement",
                  label: t("booking.collapseDeliveryOptions"),
                },
              ]}
              accessibilityRole="adjustable"
              {...sheetHandlePanHandlers}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === "increment") {
                  setDeliverySheetSnap(true);
                } else if (event.nativeEvent.actionName === "decrement") {
                  setDeliverySheetSnap(false);
                }
              }}
              accessibilityValue={{
                min: 0,
                max: 1,
                now: deliverySheetExpanded ? 1 : 0,
              }}
              style={styles.sheetGrabberArea}
            >
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: deliverySheetExpanded }}
                onPress={() => setDeliverySheetSnap(!deliverySheetExpanded)}
                style={styles.sheetGrabberButton}
              >
                <View style={[styles.sheetGrabber, uiDark && styles.sheetGrabberDark]} />
              </TouchableOpacity>
            </View>
          ) : null}
          {searchFocused ? (
            <View style={styles.searchHeading}>{bookingHeading}</View>
          ) : null}
          {searchFocused ? (
            <SearchBar
              target={target}
              stopIndex={searchStopIndex ?? undefined}
              placeholderOverride={
                searchStopIndex === null
                  ? undefined
                  : `${t("booking.stop")} ${searchStopIndex + 1}`
              }
              disabled={booking.isSubmitting}
              forceDark={uiDark}
              autoFocus={searchFocused && !rideIntroVisible}
              inputRef={
                target === "destination" && searchStopIndex === null
                  ? destinationInputRef
                  : undefined
              }
              style={styles.activeSearch}
              onFocusChange={setSearchFocused}
              onUseCurrentLocation={() => void applyDeviceLocationToSearch()}
              onLocationSelected={(selectedTarget, place) => {
                focusCameraOnPlace(place, String(placeScopeKey(searchStopIndex)));
                if (searchStopIndex !== null) {
                  setSearchStopIndex(null);
                } else if (selectedTarget === "origin" && !destination) {
                  focusDestinationAfterPickup.current = true;
                  setTarget("destination");
                }
              }}
              onChooseOnMap={() => {
                const editedPlace =
                  searchStopIndex !== null
                    ? stops[searchStopIndex]
                    : target === "origin"
                      ? origin
                      : destination;
                pinpoint.start(
                  searchStopIndex !== null
                    ? { kind: "stop", index: searchStopIndex }
                    : { kind: target },
                  editedPlace?.location,
                );
              }}
            />
          ) : null}
        {pinpoint.active ? (
          <PinpointPanel
            targetLabel={pinpointTargetLabel}
            address={pinpoint.description}
            resolving={pinpoint.resolving}
            onConfirm={confirmPinpoint}
            onCancel={pinpoint.cancel}
          />
        ) : null}
        {!searchFocused && !pinpoint.active ? (
          <ScrollView
            style={[
              styles.bookingScroll,
              isRide && [
                styles.rideDomeScroll,
                {
                  borderTopLeftRadius: rideDomeRadius,
                  borderTopRightRadius: rideDomeRadius,
                },
              ],
              uiDark && styles.darkBookingScroll,
            ]}
            contentContainerStyle={[
              styles.content,
              isRide && styles.compactRideContent,
            ]}
            scrollEnabled={
              !isRide || measuredRideSheetHeight > maxRideSheetHeight
            }
            keyboardShouldPersistTaps="always"
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={() => Keyboard.dismiss()}
            onContentSizeChange={(_, height) => {
              if (isRide) setRideContentHeight(height);
            }}
            showsVerticalScrollIndicator={false}
          >
        <View style={[styles.routeCard, uiDark && styles.darkRouteCard]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("booking.pickup")}
            disabled={booking.isSubmitting}
            onPress={() => focusRouteTarget("origin")}
            style={[styles.routePoint, isRide && styles.routePointSlim]}
          >
            <View style={styles.routeRail}>
              <View style={styles.pickupDot} />
              <View style={styles.routeLine} />
            </View>
            <View style={styles.routePointCopy}>
              <Text style={styles.routePointLabel}>{t("booking.pickup")}</Text>
              <Text numberOfLines={1} style={styles.routePointValue}>
                {origin?.description ?? t("booking.chooseStop")}
              </Text>
            </View>
            <Ionicons name="search-outline" size={17} color={tokens.colors.muted} />
          </TouchableOpacity>
          <View style={styles.routePointRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.dropoff")}
              disabled={booking.isSubmitting}
              onPress={() => focusRouteTarget("destination")}
              style={[styles.routePoint, styles.routePointFlex, isRide && styles.routePointSlim]}
            >
              <View style={styles.routeRail}>
                <View style={styles.destinationDot} />
              </View>
              <View style={styles.routePointCopy}>
                <Text style={styles.routePointLabel}>{t("booking.dropoff")}</Text>
                <Text numberOfLines={1} style={styles.routePointValue}>
                  {destination?.description ?? t("booking.chooseStop")}
                </Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityLabel={t("booking.addStop")}
              accessibilityRole="button"
              disabled={Boolean(bookingState.requestId) || stops.length >= maxRouteStops}
              onPress={addStopAndSearch}
              style={styles.addStopIconButton}
              hitSlop={6}
            >
              <Ionicons name="add" size={20} color={tokens.colors.blue} />
            </TouchableOpacity>
          </View>
          {origin || destination ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.swap")}
              disabled={booking.isSubmitting || Boolean(bookingState.requestId)}
              onPress={swapEndpoints}
              style={[styles.swapButton, uiDark && styles.swapButtonDark]}
              hitSlop={6}
            >
              <Ionicons name="swap-vertical" size={15} color={tokens.colors.blue} />
            </TouchableOpacity>
          ) : null}
          {stops.length ? (
            <View style={styles.routeActions}>
              <TouchableOpacity
                accessibilityLabel={t("booking.manageStops")}
                accessibilityRole="button"
                disabled={booking.isSubmitting}
                onPress={() => setStopsSheetVisible(true)}
                style={styles.manageStopsButton}
              >
                <Text style={styles.manageStopsText}>
                  {stops.length} · {t("booking.manageStops")}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
        {entranceNote ? (
          <View style={styles.entranceNoteRow}>
            <Ionicons name="key-outline" size={15} color={tokens.colors.textMuted} />
            <Text numberOfLines={2} style={styles.entranceNoteText}>
              {entranceNote}
            </Text>
          </View>
        ) : null}
        {scheduledPickupAt ? (
          <View style={[styles.scheduledNotice, uiDark && { borderColor: "transparent" }]}>
            <Ionicons name="calendar-outline" size={17} color={tokens.colors.blue} />
            <Text style={styles.scheduledNoticeText}>
              {t("booking.scheduledFor")}{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(scheduledPickupAt))}
            </Text>
          </View>
        ) : null}
        {hero}
        {deliveryOptionsContent}
        {requestedService === "moped" ? (
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked: prohibitedGoodsConfirmed }}
            onPress={() =>
              setParcelAcknowledgementKey(
                prohibitedGoodsConfirmed ? "" : parcelConsentKey,
              )
            }
            style={[styles.prohibitedGoodsCard, uiDark && styles.prohibitedGoodsCardDark]}
          >
            <Ionicons
              name={prohibitedGoodsConfirmed ? "checkbox" : "square-outline"}
              size={22}
              color={prohibitedGoodsConfirmed ? tokens.colors.blue : tokens.colors.muted}
            />
            <View style={styles.prohibitedGoodsCopy}>
              <Text style={[styles.prohibitedGoodsTitle, uiDark && styles.prohibitedGoodsTextDark]}>
                {t("booking.prohibitedGoodsTitle")}
              </Text>
              <Text style={[styles.prohibitedGoodsDescription, uiDark && styles.prohibitedGoodsTextDark]}>
                {t("booking.prohibitedGoodsDescription")}
              </Text>
            </View>
          </TouchableOpacity>
        ) : null}
        {!isRide && !deliveryOptionsContent ? (
          <View style={[styles.cargoType, uiDark && { borderColor: "transparent" }]}>
            <Ionicons name="cube-outline" size={19} color={tokens.colors.blue} />
            <View style={styles.cargoCopy}>
              <Text style={styles.cargoTitle}>
                {requestedService === "moped"
                  ? "Moped courier dispatch"
                  : "Cargo vehicle dispatch"}
              </Text>
              <Text style={styles.cargoSubtitle}>
                {requestedService === "moped"
                  ? "Your route will be matched with an available courier."
                  : "Your route will be matched with an available cargo operator."}
              </Text>
            </View>
          </View>
        ) : null}
        {quoteStatus === "loading" && connectionState !== "offline" ? (
          <ServiceLoadingState compact />
        ) : null}
        {connectionState === "offline" ? (
          <Text style={styles.offlineNote} numberOfLines={1}>
            {t("connectivity.offline")} · cached estimates
          </Text>
        ) : null}
        {quoteStatus === "failed" &&
        quoteError &&
        connectionState !== "offline" ? (
          <View accessibilityRole="alert" style={[styles.routeError, uiDark && { borderColor: "transparent" }]}>
            <Text style={styles.errorText}>
              {!API_BASE_URL
                ? t("booking.routeServiceUnconfigured")
                : t("booking.routeRetryError")}
            </Text>
            {API_BASE_URL ? (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setQuoteRetryCount((count) => count + 1)}
                style={styles.retryButton}
              >
                <Ionicons
                  name="refresh-outline"
                  size={14}
                  color={tokens.colors.blue}
                />
                <Text style={styles.retryText}>{t("booking.retry")}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {!isRide && offersStatus === "loading" ? (
          <ServiceLoadingState compact />
        ) : null}
        {!isRide && offersStatus === "ready" && offers.length ? (
          <ScrollView
            horizontal
            contentContainerStyle={styles.offerRow}
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
          >
            {offers.map((offer) => (
              <VehicleOptionCard
                key={offer.id}
                option={offer}
                service={requestedService}
                rideFilter={isRide ? selectedFilter : undefined}
                compact={isRide}
                selected={offer.id === selectedOfferId}
                disabled={booking.isSubmitting}
                forceDark={uiDark}
                onSelect={() =>
                  quoteId
                    ? setSelectedOffer({ quoteId, id: offer.id })
                    : null
                }
              />
            ))}
          </ScrollView>
        ) : null}
        {!isRide && offersStatus === "failed" ? (
          <Text accessibilityRole="alert" style={styles.infoText}>
            {t(API_BASE_URL
              ? "booking.loadingOffers"
              : "booking.dispatchUnavailable")}
          </Text>
        ) : null}
        {bookingState.bookingError ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {bookingState.bookingError}
          </Text>
        ) : null}
        {bookingState.requestStatus === "matching" ||
        bookingState.requestStatus === "driver_assigned" ||
        bookingState.requestStatus === "en_route" ||
        bookingState.requestStatus === "in_progress" ? (
          <DriverStatusCard
            driver={bookingState.driver}
            rematching={bookingState.rematchGeneration > 0}
          />
        ) : null}
        {isRide ? (
          <>
            <RideArcPicker
              selected={selectedFilter}
              onSelect={setRideFilter}
              disabled={booking.isSubmitting}
              fareByFilter={Object.fromEntries(
                RIDE_FILTERS.map((filter) => {
                  const categoryQuote =
                    rideCategoryQuotes[rideFareClassForFilter(filter)];
                  return [
                    filter,
                    selectedFilter === filter
                      ? (quote?.fareAmd ?? categoryQuote?.fareAmd)
                      : categoryQuote?.fareAmd,
                  ];
                }),
              )}
              fareDiscountByFilter={Object.fromEntries(
                RIDE_FILTERS.map((filter) => {
                  const categoryQuote =
                    rideCategoryQuotes[rideFareClassForFilter(filter)];
                  return [
                    filter,
                    selectedFilter === filter
                      ? (quote?.welcomeDiscountAmd ??
                        categoryQuote?.welcomeDiscountAmd)
                      : categoryQuote?.welcomeDiscountAmd,
                  ];
                }),
              )}
              etaMinutes={estimatedEtaMinutes}
            />
            <View style={styles.detailsPillRow}>
              {(["note", "fare", "prefs"] as const).map((pill) => (
                <TouchableOpacity
                  key={pill}
                  accessibilityRole="button"
                  onPress={() => {
                    selectionHaptic();
                    setRideDetailsOpen((open) =>
                      open === pill ? false : pill,
                    );
                  }}
                  style={[
                    styles.detailsPill,
                    {
                      backgroundColor:
                        rideDetailsOpen === pill
                          ? tokens.colors.blueSoft
                          : uiDark
                            ? tokens.colors.surface
                            : "#F3F4F6",
                      borderColor:
                        rideDetailsOpen === pill
                          ? tokens.colors.blue
                          : "transparent",
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      pill === "note"
                        ? "chatbox-outline"
                        : pill === "fare"
                          ? "receipt-outline"
                          : "options-outline"
                    }
                    size={13}
                    color={
                      rideDetailsOpen === pill
                        ? tokens.colors.blue
                        : tokens.colors.muted
                    }
                  />
                  <Text
                    style={[
                      styles.detailsPillText,
                      {
                        color:
                          rideDetailsOpen === pill
                            ? tokens.colors.blue
                            : tokens.colors.text,
                      },
                    ]}
                  >
                    {pill === "note"
                      ? t("booking.noteForDriver")
                      : pill === "fare"
                        ? t("booking.fareBreakdown")
                        : t("booking.preferences")}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            {rideDetailsOpen ? (
              <View
                style={[
                  styles.detailsPanel,
                  {
                    backgroundColor: uiDark
                      ? tokens.colors.surface
                      : "#F9FAFB",
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                {rideDetailsOpen === "note" ? (
                  <>
                    <Text style={styles.detailsLabel}>
                      {t("rideOptions.instructions")}
                    </Text>
                    <View style={styles.tagRow}>
                      {(
                        [
                          ["booking.mainEntrance", "Main entrance"],
                          ["booking.atTheCorner", "At the corner"],
                          ["booking.callOnArrival", "Call on arrival"],
                        ] as const
                      ).map(([key, fallback]) => (
                        <TouchableOpacity
                          key={key}
                          accessibilityRole="button"
                          onPress={() => {
                            selectionHaptic();
                            const tag = t(key) || fallback;
                            setRideOptions((current) => ({
                              ...current,
                              driverInstructions: current.driverInstructions
                                ? `${current.driverInstructions}, ${tag}`
                                : tag,
                            }));
                          }}
                          style={[
                            styles.detailsTag,
                            { backgroundColor: tokens.colors.surface },
                          ]}
                        >
                          <Text style={styles.detailsTagText}>{t(key)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <TextInput
                      style={[
                        styles.detailsInput,
                        {
                          color: tokens.colors.text,
                          backgroundColor: tokens.colors.surface,
                          borderColor: tokens.colors.border,
                        },
                      ]}
                      placeholder={t("rideOptions.instructionsHint")}
                      placeholderTextColor={tokens.colors.muted}
                      value={rideOptions.driverInstructions}
                      onChangeText={(driverInstructions) =>
                        setRideOptions((current) => ({
                          ...current,
                          driverInstructions,
                        }))
                      }
                      maxLength={280}
                      multiline
                    />
                  </>
                ) : null}
                {rideDetailsOpen === "prefs" ? (
                  <>
                    {(
                      [
                        ["childSeat", t("rideOptions.childSeat")],
                        ["petTransport", t("rideOptions.pet")],
                      ] as const
                    ).map(([key, label]) => (
                      <TouchableOpacity
                        key={key}
                        accessibilityRole="checkbox"
                        accessibilityState={{
                          checked: rideOptions[key],
                        }}
                        onPress={() => {
                          selectionHaptic();
                          setRideOptions((current) => ({
                            ...current,
                            [key]: !current[key],
                          }));
                        }}
                        style={styles.detailsToggleRow}
                      >
                        <Ionicons
                          name={
                            rideOptions[key]
                              ? "checkbox"
                              : "square-outline"
                          }
                          size={20}
                          color={
                            rideOptions[key]
                              ? tokens.colors.blue
                              : tokens.colors.muted
                          }
                        />
                        <Text style={styles.detailsToggleText}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </>
                ) : null}
                {rideDetailsOpen === "fare" ? (
                  <View style={styles.fareRows}>
                    {quote ? (
                      <>
                        <View style={styles.fareRow}>
                          <Text style={styles.fareRowLabel}>
                            {t("booking.routeFare")}
                          </Text>
                          <Text style={styles.fareRowValue}>
                            {formatAmd(
                              quote.fareAmd -
                                (quote.welcomeDiscountAmd ?? 0),
                            )}
                          </Text>
                        </View>
                        <View style={styles.fareRow}>
                          <Text style={styles.fareRowLabel}>
                            {t("booking.distanceTime")}
                          </Text>
                          <Text style={styles.fareRowValue}>
                            {quote.distanceMeters >= 1000
                              ? `${(quote.distanceMeters / 1000).toFixed(1)} km`
                              : `${Math.round(quote.distanceMeters)} m`}
                            {" · "}
                            {Math.max(
                              1,
                              Math.round(quote.durationSeconds / 60),
                            )}{" "}
                            min
                          </Text>
                        </View>
                        {(quote.welcomeDiscountAmd ?? 0) > 0 ? (
                          <View style={styles.fareRow}>
                            <Text style={styles.fareRowLabel}>
                              {t("booking.welcomeDiscount").replace(/\s*−?\{amount\}/g, "").trim()}
                            </Text>
                            <Text
                              style={[
                                styles.fareRowValue,
                                { color: "#2563EB" },
                              ]}
                            >
                              −{formatAmd(quote.welcomeDiscountAmd ?? 0)}
                            </Text>
                          </View>
                        ) : null}
                        <View
                          style={[styles.fareRow, styles.fareTotalRow]}
                        >
                          <Text style={styles.fareTotalLabel}>
                            {t("booking.estimatedTotal")}
                          </Text>
                          <Text style={styles.fareTotalValue}>
                            {formatAmd(quote.fareAmd)}
                          </Text>
                        </View>
                      </>
                    ) : (
                      <Text style={styles.fareRowLabel}>
                        {t("booking.reasonQuote")}
                      </Text>
                    )}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
          </ScrollView>
        ) : null}
        {!searchFocused && !pinpoint.active ? (
          <View
            style={[
              styles.confirmFooter,
              {
                backgroundColor: uiDark
                  ? tokens.colors.background
                  : tokens.colors.onPrimary,
              },
              uiDark && styles.darkConfirmFooter,
            ]}
            onLayout={(event) => {
              if (isRide) setConfirmFooterHeight(event.nativeEvent.layout.height);
            }}
          >
            {actionDisabled && disabledReason && !booking.isSubmitting ? (
              <Text
                accessibilityRole="text"
                style={[styles.disabledReason, uiDark && styles.disabledReasonDark]}
              >
                {disabledReason}
              </Text>
            ) : null}
            <View style={styles.confirmRow}>
            <TapScale
              accessibilityLabel={t("booking.confirm")}
              disabled={actionDisabled}
              onPress={() => {
                selectionHaptic();
                beginBooking();
              }}
              style={styles.confirmTouch}
            >
              <View
                style={[
                  styles.confirm,
                  styles.confirmMain,
                  actionDisabled && styles.confirmDisabled,
                ]}
              >
              {booking.isSubmitting ? (
                <ActivityIndicator color={tokens.colors.text} />
              ) : (
                <>
                  <View style={styles.confirmCopy}>
                    <Text
                      style={[
                        styles.confirmText,
                        actionDisabled && styles.confirmTextDisabled,
                      ]}
                      numberOfLines={1}
                    >
                      {requiresCargoUpgrade
                          ? t("booking.upgradeToCargo")
                        : requestedService === "cargo"
                          ? t("booking.confirmCargo")
                          : requestedService === "moped"
                            ? t("booking.confirmMoped")
                            : t("booking.confirm")}
                    </Text>
                    {!booking.isSubmitting ? (
                      <Text
                        style={[
                          styles.confirmCategory,
                          actionDisabled && styles.confirmTextDisabled,
                        ]}
                      >
                        {selectedCategoryLabel}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.confirmFare,
                      actionDisabled && styles.confirmTextDisabled,
                    ]}
                  >
                    {quote
                      ? formatAmd(
                          (selectedOfferOption?.fareAmd ?? quote.fareAmd) +
                            deliverySurchargeAmd,
                        )
                      : ""}
                  </Text>
                </>
              )}
              </View>
            </TapScale>
            <TouchableOpacity
              accessibilityLabel={t("payment.selectMethod")}
              accessibilityRole="button"
              onPress={() => setPaymentSheetVisible(true)}
              style={[
                styles.paymentButton,
                uiDark && styles.paymentButtonDark,
              ]}
            >
              <Ionicons
                name={paymentMethodIcons[paymentMethod]}
                size={18}
                color={uiDark ? tokens.colors.onPrimary : tokens.colors.blue}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.paymentButtonText,
                  uiDark && { color: tokens.colors.onPrimary },
                ]}
              >
                {t(`payment.${paymentMethod}`)}
              </Text>
            </TouchableOpacity>
            {isRide ? (
              <TouchableOpacity
                accessibilityLabel={t("booking.preferences")}
                accessibilityRole="button"
                onPress={() => {
                  selectionHaptic();
                  setRideDetailsOpen((open) =>
                    open === "prefs" ? false : "prefs",
                  );
                }}
                style={[
                  styles.paymentButton,
                  styles.ridePrefsButton,
                  uiDark && styles.paymentButtonDark,
                ]}
              >
                <Ionicons
                  name="options-outline"
                  size={18}
                  color={uiDark ? tokens.colors.onPrimary : tokens.colors.blue}
                />
              </TouchableOpacity>
            ) : null}
            </View>
          </View>
        ) : null}
        </View>
      </KeyboardAvoidingView>
      <PlaceCard
        allowStop={stops.length < maxRouteStops}
        onClose={() => setPlaceCard(null)}
        onConfirm={confirmPlaceCard}
        place={
          placeCard
            ? ({
                coordinate: placeCard.coordinate,
                description: placeCard.description,
                resolving: placeCard.resolving,
              } satisfies PlaceCardCandidate)
            : null
        }
        target={placeCard?.target ?? "origin"}
        visible={placeCard !== null}
      />
      <RideOptionsSheet
        visible={isRide && rideOptionsVisible}
        value={rideOptions}
        onChange={setRideOptions}
        onClose={() => setRideOptionsVisible(false)}
      />
      <Modal
        animationType="fade"
        transparent
        visible={cargoUpgradeVisible}
        onRequestClose={() => setCargoUpgradeVisible(false)}
      >
        <View style={styles.upgradeOverlay}>
          <ModalAtmosphere />
          <View style={styles.upgradeCard}>
            <View style={styles.upgradeIcon}>
              <Ionicons name="cube" size={25} color={tokens.colors.onPrimary} />
            </View>
            <Text style={[styles.upgradeTitle, uiDark && styles.prohibitedGoodsTextDark]}>
              {t("booking.cargoUpgradeTitle")}
            </Text>
            <Text style={[styles.upgradeDescription, uiDark && styles.prohibitedGoodsTextDark]}>
              {t("booking.cargoUpgradeDescription")}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                setCargoUpgradeVisible(false);
                router.push("/services/cargo");
              }}
              style={styles.upgradePrimary}
            >
              <Text style={styles.upgradePrimaryText}>{t("booking.cargoUpgradeConfirm")}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setCargoUpgradeVisible(false)}
              style={styles.upgradeSecondary}
            >
              <Text style={[styles.upgradeSecondaryText, uiDark && styles.prohibitedGoodsTextDark]}>
                {t("booking.cancel")}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <RouteStopsSheet
        visible={stopsSheetVisible}
        stops={stops}
        disabled={booking.isSubmitting}
        onClose={() => setStopsSheetVisible(false)}
        onEdit={(index) => {
          setSearchStopIndex(index);
          setTarget("destination");
          setStopsSheetVisible(false);
          setSearchFocused(true);
        }}
        onAdd={() => {
          setStopsSheetVisible(false);
          addStopAndSearch();
        }}
        onRemove={removeStop}
        onReorder={reorderStops}
      />
      <TripRatingSheet
        key={bookingState.completedRequestId ?? "no-completed-ride"}
        requestId={bookingState.completedRequestId}
        visible={false}
        onDismiss={() => dispatch(dismissCompletedRideRating())}
      />
      <Modal
        animationType="slide"
        transparent
        visible={paymentSheetVisible}
        onRequestClose={() => setPaymentSheetVisible(false)}
      >
        <TouchableOpacity
          accessibilityLabel={t("booking.cancel")}
          accessibilityRole="button"
          activeOpacity={1}
          onPress={() => setPaymentSheetVisible(false)}
          style={styles.paymentOverlay}
        >
          <ModalAtmosphere />
          <View
            style={[
              styles.paymentSheet,
              uiDark && styles.paymentSheetDark,
            ]}
          >
            <View style={styles.paymentSheetHandle} />
            <Text
              style={[styles.paymentSheetTitle, uiDark && { color: tokens.colors.onPrimary }]}
            >
              {t("payment.selectMethod")}
            </Text>
            {(["cash", "card", "business"] as const).map((method) => (
              <TouchableOpacity
                key={method}
                accessibilityRole="button"
                accessibilityState={{ selected: paymentMethod === method }}
                onPress={() => selectPaymentMethod(method)}
                style={[
                  styles.paymentOption,
                  paymentMethod === method && styles.paymentOptionActive,
                  uiDark && styles.paymentOptionDark,
                ]}
              >
                <View
                  style={[
                    styles.paymentOptionIcon,
                    paymentMethod === method && styles.paymentOptionIconActive,
                  ]}
                >
                  <Ionicons
                    name={paymentMethodIcons[method]}
                    size={20}
                    color={
                      paymentMethod === method ? tokens.colors.onPrimary : tokens.colors.blue
                    }
                  />
                </View>
                <Text
                  style={[
                    styles.paymentOptionTitle,
                    uiDark && { color: tokens.colors.onPrimary },
                  ]}
                >
                  {t(`payment.${method}`)}
                </Text>
                {paymentMethod === method ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={tokens.colors.blue}
                  />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
      </View>
    </View>
    </SectionIntroTransition>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  confirmTouch: { flex: 1 },
  entranceNoteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xxs,
  },
  entranceNoteText: {
    flex: 1,
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  offlineNote: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xxs,
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "transparent",
  },
  keyboardContainer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  bookingScroll: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: tokens.colors.border,
  },
  darkBookingScroll: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    minHeight: 0,
    overflow: "hidden",
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: tokens.colors.border,
  },
  darkSheet: {
    borderWidth: 0,
    borderColor: "transparent",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: -12 },
    shadowOpacity: 0.55,
    shadowRadius: 28,
    elevation: 18,
  },
  expandedSearchSheet: {
    top: 0,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  activeSearch: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.sm,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.xs,
    gap: tokens.spacing.sm,
    backgroundColor: "transparent",
  },
  compactRideContent: { flexGrow: 0 },
  confirmFooter: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
    borderBottomLeftRadius: tokens.radii.sheet,
    borderBottomRightRadius: tokens.radii.sheet,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: tokens.colors.border,
    backgroundColor: "transparent",
  },
  darkConfirmFooter: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  confirmMain: { flex: 1 },
  paymentButton: {
    flex: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    minHeight: 56,
    minWidth: 96,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.soft,
  },
  paymentButtonDark: {
    backgroundColor: tokens.colors.background,
  },
  paymentButtonText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  paymentOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  paymentSheet: {
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.onPrimary,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.sm,
  },
  paymentSheetDark: {
    backgroundColor: tokens.colors.background,
  },
  paymentSheetHandle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#CBD5E1",
    marginBottom: 6,
  },
  paymentSheetTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    lineHeight: tokens.typography.cardTitle.lineHeight,
    fontWeight: "700",
    marginBottom: 4,
  },
  paymentOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.soft,
  },
  paymentOptionDark: {
    backgroundColor: tokens.colors.background,
  },
  paymentOptionActive: {
    backgroundColor: "rgba(37,99,235,0.12)",
    borderWidth: 1.5,
    borderColor: tokens.colors.blue,
  },
  paymentOptionIcon: {
    width: 44,
    height: 44,
    borderRadius: tokens.radii.inner,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(37,99,235,0.12)",
  },
  paymentOptionIconActive: {
    backgroundColor: tokens.colors.blue,
  },
  paymentOptionCopy: { flex: 1 },
  paymentOptionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  topHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingBottom: tokens.spacing.xs,
  },
  topHeaderTitle: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  topHeaderTitleDark: {
    color: tokens.colors.onPrimary,
  },
  topHeaderSpacer: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
  },
  disabledReason: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.label.fontSize,
    textAlign: "center",
    marginBottom: tokens.spacing.xs,
  },
  disabledReasonDark: {
    color: tokens.colors.onPrimary,
    opacity: 0.7,
  },
  bookingHeading: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  searchHeading: { paddingHorizontal: 12, paddingTop: 4 },
  backButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  bookingTitle: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  sheetSnapButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.soft,
  },
  sheetSnapButtonDark: {
    backgroundColor: tokens.colors.background,
    borderWidth: 0,
  },
  sheetGrabberArea: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 18,
  },
  sheetGrabberButton: {
    width: 52,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetGrabber: {
    width: 34,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#94A3B8",
  },
  sheetGrabberDark: {
    backgroundColor: "#52525B",
  },
  routeCard: {
    paddingHorizontal: 9,
    paddingTop: 2,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  darkRouteCard: {
    backgroundColor: tokens.colors.background,
    borderWidth: 0,
    borderColor: "transparent",
    shadowColor: "#000000",
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 4,
  },
  routePointRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  swapButton: {
    position: "absolute",
    right: -13,
    top: tokens.sizes.touchTarget - 15,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.blue,
    zIndex: 2,
    ...tokens.shadows.floating,
  },
  swapButtonDark: {
    backgroundColor: tokens.colors.background,
    borderColor: tokens.colors.blue,
  },
  routePointFlex: { flex: 1, minWidth: 0 },
  addStopIconButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    backgroundColor: "rgba(37, 99, 235, 0.08)",
  },
  routePointSlim: {
    minHeight: 38,
    paddingVertical: 2,
  },
  routePoint: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  routeRail: {
    width: 22,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.blue,
    borderWidth: 2,
    borderColor: tokens.colors.surface,
  },
  destinationDot: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: tokens.colors.surface,
    borderWidth: 2,
    borderColor: tokens.colors.blue,
  },
  routeLine: {
    position: "absolute",
    top: 26,
    height: 18,
    width: 1,
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderColor: tokens.colors.muted,
    opacity: 0.65,
  },
  stopNumber: {
    width: 17,
    height: 17,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: tokens.colors.blue,
  },
  stopNumberText: { color: tokens.colors.onPrimary, fontSize: 9, fontWeight: "700" },
  routePointCopy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 1 },
  routePointLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  routePointValue: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  removeStopButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  routeActions: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginTop: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  addStopButton: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 1,
  },
  addStopText: { color: tokens.colors.blue, fontSize: 10, fontWeight: "700" },
  manageStopsButton: {
    minHeight: tokens.sizes.touchTarget,
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  manageStopsText: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  cargoType: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  cargoCopy: { flex: 1, gap: 3 },
  cargoTitle: { color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  cargoSubtitle: { color: tokens.colors.muted, fontSize: tokens.typography.captionSmall.fontSize, lineHeight: tokens.typography.captionSmall.lineHeight },
  statusRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, minHeight: tokens.sizes.touchTarget },
  statusText: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize },
  offerRow: { gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs },
  infoText: { color: tokens.colors.muted, fontSize: tokens.typography.label.fontSize, lineHeight: tokens.typography.label.lineHeight },
  scheduledNotice: {
    minHeight: tokens.sizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  scheduledNoticeText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  errorText: { color: tokens.colors.danger, fontSize: tokens.typography.label.fontSize },
  routeError: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xxs,
    minHeight: tokens.sizes.touchTarget,
  },
  retryText: {
    color: tokens.colors.blue,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  confirm: {
    position: "relative",
    overflow: "hidden",
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: tokens.colors.blue,
  },
  confirmCopy: { flex: 1, gap: 2, minWidth: 0 },
  confirmCategory: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  confirmDisabled: {
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surfaceMuted,
    opacity: 0.6,
  },
  confirmText: { color: tokens.colors.onPrimary, fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  confirmFare: { color: tokens.colors.onPrimary, fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  confirmTextDisabled: { color: tokens.colors.textMuted },
  prohibitedGoodsCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  prohibitedGoodsCardDark: {
    backgroundColor: tokens.colors.background,
    borderColor: "transparent",
  },
  prohibitedGoodsCopy: { flex: 1, gap: 4 },
  prohibitedGoodsTitle: {
    color: tokens.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  prohibitedGoodsDescription: {
    color: tokens.colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  prohibitedGoodsTextDark: { color: "#F8FAFC" },
  upgradeOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "transparent",
  },
  upgradeCard: {
    width: "100%",
    maxWidth: 420,
    alignItems: "center",
    gap: 12,
    padding: 24,
    borderRadius: 24,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: "rgba(59,130,246,0.3)",
    shadowColor: "#020617",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.32,
    shadowRadius: 24,
    elevation: 18,
  },
  upgradeIcon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: tokens.colors.blue,
  },
  upgradeTitle: {
    color: tokens.colors.text,
    fontSize: 19,
    fontWeight: "700",
    textAlign: "center",
  },
  upgradeDescription: {
    color: tokens.colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  upgradePrimary: {
    width: "100%",
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: tokens.colors.blue,
  },
  upgradePrimaryText: { color: tokens.colors.onPrimary, fontSize: 14, fontWeight: "700" },
  upgradeSecondary: { paddingVertical: 8, paddingHorizontal: 14 },
  upgradeSecondaryText: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },

  rideDomeSheet: {
    left: 10,
    right: 10,
  },
  rideDomeScroll: {},
  rideMetricsPill: {
    position: "absolute",
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.94)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.08)",
    shadowColor: "#000",
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
    zIndex: 9,
  },
  rideMetricsDistance: { color: "#111827", fontSize: 12, fontWeight: "700" },
  rideMetricsEta: { color: "#2563EB", fontSize: 12, fontWeight: "700" },
  rideMetricsFare: { color: "#111827", fontSize: 12, fontWeight: "800" },
  rideMetricsDivider: {
    width: 1,
    height: 12,
    backgroundColor: "rgba(0,0,0,0.12)",
  },
  detailsPillRow: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 4,
  },
  detailsPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  detailsPillText: { fontSize: 12, fontWeight: "600" },
  detailsPanel: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  detailsLabel: { color: tokens.colors.text, fontSize: 13, fontWeight: "700" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  detailsTag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  detailsTagText: { color: tokens.colors.text, fontSize: 11, fontWeight: "600" },
  detailsInput: {
    minHeight: 56,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    textAlignVertical: "top",
  },
  detailsToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  detailsToggleText: { color: tokens.colors.text, fontSize: 13, fontWeight: "600", flex: 1 },
  fareRows: { gap: 8 },
  fareRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  fareRowLabel: { color: tokens.colors.muted, fontSize: 12, fontWeight: "600" },
  fareRowValue: { color: tokens.colors.text, fontSize: 12, fontWeight: "700" },
  fareTotalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
    paddingTop: 8,
    marginTop: 2,
  },
  fareTotalLabel: { color: tokens.colors.text, fontSize: 13, fontWeight: "800" },
  fareTotalValue: { color: "#2563EB", fontSize: 15, fontWeight: "800" },
  ridePrefsButton: { paddingHorizontal: 12 },
});