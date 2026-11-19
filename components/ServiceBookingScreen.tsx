import { Ionicons } from "@expo/vector-icons";
import React, {
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  LayoutAnimation,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { DriverStatusCard } from "@/components/DriverStatusCard";
import SearchBar, { type SearchTarget } from "@/components/SearchBar";
import { ServicePicker, type ServiceFilter, serviceTypeForFilter } from "@/components/ServicePicker";
import { VehicleOptionCard } from "@/components/VehicleOptionCard";
import { RideOptionsSheet } from "@/components/RideOptionsSheet";
import { RouteStopsSheet } from "@/components/RouteStopsSheet";
import { TripRatingSheet } from "@/components/TripRatingSheet";
import { RideMap } from "@/components/RideMap";
import { CenterPin } from "@/components/map/CenterPin";
import { PinpointPanel } from "@/components/PinpointPanel";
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
import { Theme } from "@/constants/Theme";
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
  setService,
} from "@/store/vonixSlices";
import type { Coordinate, RideOptions, RouteQuote, ServiceType, VonixPlace } from "@/type";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { reverseGeocode } from "@/services/locationSearch";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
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
  const uiDark = darkMode && !isRide;
  const insets = useSafeAreaInsets();
  const [windowHeight] = useState(() => Dimensions.get("window").height);
  const [rideContentHeight, setRideContentHeight] = useState(0);
  const [confirmFooterHeight, setConfirmFooterHeight] = useState(0);
  const [deliverySheetExpanded, setDeliverySheetExpanded] = useState(false);
  const maxRideSheetHeight = Math.round(windowHeight * 0.55);
  const measuredRideSheetHeight =
    rideContentHeight + confirmFooterHeight + insets.bottom + 1;
  const isDeliveryBooking =
    !isRide && (requestedService === "moped" || requestedService === "cargo");
  const collapsedDeliverySheetHeight = Math.round(windowHeight * 0.5);
  const expandedDeliverySheetHeight = Math.round(windowHeight * 0.82);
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
  const [target, setTarget] = useState<SearchTarget>(
    initialTarget ?? (origin ? "destination" : "origin"),
  );
  const destinationInputRef = useRef<TextInput>(null);
  const focusDestinationAfterPickup = useRef(false);
  const [searchStopIndex, setSearchStopIndex] = useState<number | null>(null);
  const [searchFocused, setSearchFocused] = useState(Boolean(initialTarget));
  const [rideOptionsVisible, setRideOptionsVisible] = useState(false);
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
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setDeliverySheetExpanded((current) =>
      current === expanded ? current : expanded,
    );
  };
  const [sheetHandlePanHandlers] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        Math.abs(gestureState.dy) > 5,
      onPanResponderRelease: (_event, gestureState) => {
        if (gestureState.dy < -18) setDeliverySheetSnap(true);
        else if (gestureState.dy > 18) setDeliverySheetSnap(false);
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
      description = t("search.pinnedLocation");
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
  const addStopAndSearch = () => {
    if (stops.length >= 6 || booking.isSubmitting) return;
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
            backgroundColor: Theme.search.surface,
            borderWidth: 0,
            borderColor: "transparent",
          },
        ]}
      >
        <Ionicons
          name="arrow-back"
          size={20}
          color={uiDark ? Theme.search.text : Theme.colors.blue}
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
            color={uiDark ? "#FFFFFF" : Theme.colors.blue}
          />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <View pointerEvents={searchFocused ? "none" : "auto"} style={StyleSheet.absoluteFill}>
        <RideMap
          onMapPress={selectMapPoint}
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
      {pinpoint.active ? (
        <CenterPin top={Math.round(windowHeight / 2)} />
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
              backgroundColor: uiDark
                ? "rgba(10,10,10,0.96)"
                : "#FFFFFF",
            },
            uiDark && styles.darkSheet,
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
              autoFocus={searchFocused}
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
              uiDark && styles.darkBookingScroll,
            ]}
            contentContainerStyle={[
              styles.content,
              isRide && styles.compactRideContent,
            ]}
            scrollEnabled={
              !isRide || measuredRideSheetHeight > maxRideSheetHeight
            }
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={() => Keyboard.dismiss()}
            onContentSizeChange={(_, height) => {
              if (isRide) setRideContentHeight(height);
            }}
            showsVerticalScrollIndicator={false}
          >
        {bookingHeading}
        <View style={[styles.routeCard, uiDark && styles.darkRouteCard]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("booking.pickup")}
            disabled={booking.isSubmitting}
            onPress={() => focusRouteTarget("origin")}
            style={styles.routePoint}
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
            <Ionicons name="search-outline" size={17} color={Theme.search.muted} />
          </TouchableOpacity>
          <View style={styles.routePointRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("booking.dropoff")}
              disabled={booking.isSubmitting}
              onPress={() => focusRouteTarget("destination")}
              style={[styles.routePoint, styles.routePointFlex]}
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
              disabled={Boolean(bookingState.requestId) || stops.length >= 6}
              onPress={addStopAndSearch}
              style={styles.addStopIconButton}
              hitSlop={6}
            >
              <Ionicons name="add" size={20} color={Theme.search.accent} />
            </TouchableOpacity>
          </View>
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
        {scheduledPickupAt ? (
          <View style={[styles.scheduledNotice, uiDark && { borderColor: "transparent" }]}>
            <Ionicons name="calendar-outline" size={17} color={Theme.colors.amber} />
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
              color={prohibitedGoodsConfirmed ? Theme.colors.blue : Theme.colors.muted}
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
            <Ionicons name="cube-outline" size={19} color={Theme.colors.blue} />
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
        {quoteStatus === "loading" ? (
          <View style={styles.statusRow}>
            <ActivityIndicator color={Theme.colors.amber} size="small" />
            <Text style={styles.statusText}>{t("booking.calculating")}</Text>
          </View>
        ) : null}
        {quoteStatus === "failed" && quoteError ? (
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
                  color={Theme.search.accent}
                />
                <Text style={styles.retryText}>{t("booking.retry")}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        {!isRide && offersStatus === "loading" ? (
          <View style={styles.statusRow}>
            <ActivityIndicator color={Theme.colors.amber} size="small" />
            <Text style={styles.statusText}>{t("booking.checkingVehicles")}</Text>
          </View>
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
          <ServicePicker
            category="ride"
            selected={selectedFilter}
            availableFilters={RIDE_FILTERS}
            disabled={booking.isSubmitting}
            onSelect={setRideFilter}
            forceDark={uiDark}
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
        ) : null}
          </ScrollView>
        ) : null}
        {!searchFocused && !pinpoint.active ? (
          <View
            style={[
              styles.confirmFooter,
              {
                backgroundColor: uiDark
                  ? "rgba(10,10,10,0.96)"
                  : "#FFFFFF",
              },
              uiDark && styles.darkConfirmFooter,
            ]}
            onLayout={(event) => {
              if (isRide) setConfirmFooterHeight(event.nativeEvent.layout.height);
            }}
          >
            <View style={styles.confirmRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{
                disabled: actionDisabled,
                busy: booking.isSubmitting,
              }}
              disabled={actionDisabled}
              onPress={() => {
                selectionHaptic();
                beginBooking();
              }}
              style={[
                styles.confirm,
                styles.confirmMain,
                actionDisabled && styles.confirmDisabled,
              ]}
            >
              {booking.isSubmitting ? (
                <ActivityIndicator color={Theme.colors.text} />
              ) : (
                <>
                  <View style={styles.confirmCopy}>
                    <Text
                      style={[
                        styles.confirmText,
                        actionDisabled && styles.confirmTextDisabled,
                      ]}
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
            </TouchableOpacity>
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
                color={uiDark ? "#FFFFFF" : Theme.colors.blue}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.paymentButtonText,
                  uiDark && { color: "#FFFFFF" },
                ]}
              >
                {t(`payment.${paymentMethod}`)}
              </Text>
            </TouchableOpacity>
            </View>
          </View>
        ) : null}
        </View>
      </KeyboardAvoidingView>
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
              <Ionicons name="cube" size={25} color="#FFFFFF" />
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
              style={[styles.paymentSheetTitle, uiDark && { color: "#FFFFFF" }]}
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
                      paymentMethod === method ? "#FFFFFF" : Theme.colors.blue
                    }
                  />
                </View>
                <Text
                  style={[
                    styles.paymentOptionTitle,
                    uiDark && { color: "#FFFFFF" },
                  ]}
                >
                  {t(`payment.${method}`)}
                </Text>
                {paymentMethod === method ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={Theme.colors.blue}
                  />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.search.background },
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
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Theme.search.border,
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
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: Theme.search.border,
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
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 4,
    gap: 6,
    backgroundColor: "transparent",
  },
  compactRideContent: { flexGrow: 0 },
  confirmFooter: {
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 6,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    borderWidth: 1,
    borderTopWidth: 0,
    borderColor: Theme.search.border,
    backgroundColor: "transparent",
  },
  darkConfirmFooter: {
    borderWidth: 0,
    borderColor: "transparent",
  },
  confirmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  confirmMain: { flex: 7 },
  paymentButton: {
    flex: 3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 52,
    paddingHorizontal: 8,
    borderRadius: 18,
    backgroundColor: Theme.colors.soft,
  },
  paymentButtonDark: {
    backgroundColor: "#171717",
  },
  paymentButtonText: {
    color: Theme.colors.blue,
    fontSize: 12,
    fontWeight: "800",
  },
  paymentOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  paymentSheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 10,
  },
  paymentSheetDark: {
    backgroundColor: "#0A0A0A",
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
    color: Theme.search.text,
    fontSize: 17,
    fontWeight: "900",
    marginBottom: 4,
  },
  paymentOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 18,
    backgroundColor: Theme.colors.soft,
  },
  paymentOptionDark: {
    backgroundColor: "#171717",
  },
  paymentOptionActive: {
    backgroundColor: "rgba(37,99,235,0.12)",
    borderWidth: 1.5,
    borderColor: Theme.colors.blue,
  },
  paymentOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(37,99,235,0.12)",
  },
  paymentOptionIconActive: {
    backgroundColor: Theme.colors.blue,
  },
  paymentOptionCopy: { flex: 1 },
  paymentOptionTitle: {
    color: Theme.search.text,
    fontSize: 14,
    fontWeight: "800",
  },
  bookingHeading: {
    minHeight: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchHeading: { paddingHorizontal: 12, paddingTop: 4 },
  backButton: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    borderWidth: 1,
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
    ...Theme.card,
  },
  bookingTitle: {
    flex: 1,
    color: Theme.search.text,
    fontSize: 15,
    fontWeight: "900",
  },
  sheetSnapButton: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: Theme.colors.soft,
  },
  sheetSnapButtonDark: {
    backgroundColor: "#171717",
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
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
    ...Theme.card,
  },
  darkRouteCard: {
    backgroundColor: "#121212",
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
  routePointFlex: { flex: 1, minWidth: 0 },
  addStopIconButton: {
    width: 34,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "rgba(37, 99, 235, 0.08)",
  },
  routePoint: {
    minHeight: 34,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  routeRail: {
    width: 18,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Theme.search.accent,
    borderWidth: 2,
    borderColor: Theme.search.surface,
  },
  destinationDot: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: Theme.search.surface,
    borderWidth: 2,
    borderColor: Theme.colors.amber,
  },
  routeLine: {
    position: "absolute",
    top: 21,
    height: 13,
    width: 1,
    borderLeftWidth: 1,
    borderStyle: "dashed",
    borderColor: Theme.search.muted,
    opacity: 0.65,
  },
  stopNumber: {
    width: 17,
    height: 17,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: Theme.search.accent,
  },
  stopNumberText: { color: "#FFFFFF", fontSize: 9, fontWeight: "900" },
  routePointCopy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 1 },
  routePointLabel: {
    color: Theme.search.muted,
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  routePointValue: { color: Theme.search.text, fontSize: 11, fontWeight: "700" },
  removeStopButton: {
    width: 32,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  routeActions: {
    minHeight: 23,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    marginTop: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.search.border,
  },
  addStopButton: {
    minHeight: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 1,
  },
  addStopText: { color: Theme.search.accent, fontSize: 10, fontWeight: "800" },
  manageStopsButton: {
    minHeight: 22,
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  manageStopsText: {
    color: Theme.search.muted,
    fontSize: 9,
    fontWeight: "700",
  },
  cargoType: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: Theme.search.surface,
    borderWidth: 1,
    borderColor: Theme.search.border,
    ...Theme.card,
  },
  cargoCopy: { flex: 1, gap: 3 },
  cargoTitle: { color: Theme.search.text, fontSize: 12, fontWeight: "800" },
  cargoSubtitle: { color: Theme.search.muted, fontSize: 10, lineHeight: 14 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 9, minHeight: 36 },
  statusText: { color: Theme.search.muted, fontSize: 11 },
  offerRow: { gap: 10, paddingVertical: 4 },
  infoText: { color: Theme.search.muted, fontSize: 11, lineHeight: 16 },
  scheduledNotice: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
  },
  scheduledNoticeText: { flex: 1, color: Theme.search.text, fontSize: 12, fontWeight: "700" },
  errorText: { color: Theme.search.danger, fontSize: 11 },
  routeError: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: Theme.search.surface,
    borderWidth: 1,
    borderColor: Theme.search.border,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 5,
  },
  retryText: {
    color: Theme.search.accent,
    fontSize: 11,
    fontWeight: "800",
  },
  confirm: {
    position: "relative",
    overflow: "hidden",
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor: Theme.search.accent,
  },
  confirmCopy: { flex: 1, gap: 2 },
  confirmCategory: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 9,
    fontWeight: "700",
  },
  confirmDisabled: {
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
  },
  confirmText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  confirmFare: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  confirmTextDisabled: { color: Theme.search.muted },
  prohibitedGoodsCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Theme.search.border,
    backgroundColor: Theme.search.surface,
  },
  prohibitedGoodsCardDark: {
    backgroundColor: "#121212",
    borderColor: "transparent",
  },
  prohibitedGoodsCopy: { flex: 1, gap: 4 },
  prohibitedGoodsTitle: {
    color: Theme.search.text,
    fontSize: 12,
    fontWeight: "800",
  },
  prohibitedGoodsDescription: {
    color: Theme.search.muted,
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
    backgroundColor: Theme.search.surface,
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
    backgroundColor: Theme.colors.blue,
  },
  upgradeTitle: {
    color: Theme.search.text,
    fontSize: 19,
    fontWeight: "900",
    textAlign: "center",
  },
  upgradeDescription: {
    color: Theme.search.muted,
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
    backgroundColor: Theme.colors.blue,
  },
  upgradePrimaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  upgradeSecondary: { paddingVertical: 8, paddingHorizontal: 14 },
  upgradeSecondaryText: {
    color: Theme.search.text,
    fontSize: 13,
    fontWeight: "700",
  },
});
