import { useFocusEffect, useRouter } from "expo-router";
import { AppText as Text, ShimmerBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ActivityIndicator, Animated, AppState, Keyboard, Dimensions, KeyboardAvoidingView, Modal, PanResponder, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import {
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { DriverStatusCard } from "@/components/DriverStatusCard";
import { SeasonalAmbientHost } from "@/components/home/SeasonalAmbientHost";
import SearchBar, { type SearchTarget } from "@/components/SearchBar";
import { ServicePicker, type ServiceFilter, serviceTypeForFilter } from "@/components/ServicePicker";
import { VehicleOptionCard } from "@/components/VehicleOptionCard";
import { RideOptionsSheet } from "@/components/RideOptionsSheet";
import {
  RideVehicleArtwork,
  type RideVehicleType,
} from "@/components/RideVehicleArtwork";
import { BottomSheet as UiBottomSheet } from "@/components/ui/overlays";
import { RouteStopsSheet } from "@/components/RouteStopsSheet";
import { TripRatingSheet } from "@/components/TripRatingSheet";
import { RideMap } from "@/components/RideMap";
import { CenterPin, CENTER_PIN_HEIGHT } from "@/components/map/CenterPin";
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
import { CARGO_SIZE_ORDER } from "@/services/deliveryPricing";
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
import type { CargoVehicleClass, Coordinate, RideOptions, RouteQuote, ServiceType, VonixPlace } from "@/type";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { useConnectivity } from "@/services/connectivity";
import { LiveAnnouncementPlacement } from "@/components/commerce/LiveAnnouncementPlacement";
import { reverseGeocode } from "@/services/locationSearch";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import { TapScale } from "@/components/ui/VonixMotion";
import { servicesMatch, normalizeService } from "@/services/serviceNormalization";
import {
  getStoredPaymentMethod,
  setStoredPaymentMethod,
  type PaymentMethodChoice,
} from "@/services/paymentMethod";
import { getClaimedPromo } from "@/services/claimedPromo";

// Module-level constants so inline `[]` / `{}` never appear in useEffect
// dependency arrays (prevents ERR-X7HBL8: "Maximum update depth exceeded").
export const EMPTY_OFFERS: readonly AvailableVehicleOption[] = [];
export const EMPTY_QUOTES: Record<string, RouteQuote> = {};

type Props = {
  service: ServiceType;
  title: string;
  isRide?: boolean;
  hero?: ReactNode;
  deliveryOptions?:
    | ReactNode
    | ((
        fareAmd: number | undefined,
        etaMinutes: number | undefined,
        cargoFares?: Partial<
          Record<CargoVehicleClass, { fareAmd: number; etaMinutes?: number }>
        >,
      ) => ReactNode);
  deliveryDetails?: DeliveryBookingDetails;
  deliveryValid?: boolean;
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

const formatAmd = (amount: number | undefined | null) => {
  if (!Number.isFinite(amount)) return "0֏";
  return new Intl.NumberFormat("hy-AM", {
    style: "currency",
    currency: "AMD",
    maximumFractionDigits: 0,
  }).format(amount as number);
};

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
  scheduledPickupAt,
  initialTarget,
}: Props) {
  const { getCurrentLocation, loading: locationLoading } = useCurrentLocation();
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
  // Initialize with content-estimated heights so the Ride sheet renders at its
  // full unclipped height on Frame 1—no touch-triggered rerender required.
  // These are corrected by layout events after mount (onContentSizeChange /
  // onLayout) and synced via useLayoutEffect below.
  const [rideContentHeight, setRideContentHeight] = useState(
    () => Math.round(windowHeight * 0.14),
  );
  const [confirmFooterHeight, setConfirmFooterHeight] = useState(56);
  const maxRideSheetHeight = Math.round(windowHeight * 0.68);
  const measuredRideSheetHeight =
    rideContentHeight + confirmFooterHeight + insets.bottom + 1;
  const isDeliveryBooking =
    !isRide && (requestedService === "moped" || requestedService === "cargo");
  // COLLAPSED is order-only on every vertical: address box + horizontal tariff
  // strip + sticky CTA. Ride, Cargo and Delivery all start here — never an open
  // parcel/loader form on load. Index 1 is the canonical COLLAPSED height for
  // all three; index 2 is EXPANDED. The height is sized to the ACTUAL order-only
  // content plus the sticky CTA, clamped so it never exceeds ~55% of the screen.
  const measuredCollapsedHeight =
    rideContentHeight + confirmFooterHeight + insets.bottom + 1;
  const collapsedSheetHeight = Math.max(
    Math.round(windowHeight * 0.3),
    Math.min(
      Math.round(windowHeight * 0.55),
      Math.max(measuredCollapsedHeight, insets.bottom + 232),
    ),
  );
  const expandedSheetHeight = isRide
    ? collapsedSheetHeight
    : windowHeight;
  const sheetSnapHeights = [
    collapsedSheetHeight,
    collapsedSheetHeight,
    expandedSheetHeight,
  ] as const;
  // Ride starts in its locked collapsed order bar (snap 1). Cargo/Moped are
  // FORM-FIRST: they start EXPANDED (snap 2) so the full order form is on
  // screen immediately — never a collapsed address-only card over a void.
  const [bookingSheetSnap, setBookingSheetSnapState] = useState<0 | 1 | 2>(
    isRide ? 1 : 2,
  );
  const [mapInteracting, setMapInteracting] = useState(false);
  const isRidePeek = isRide && bookingSheetSnap === 0;
  const deliverySheetExpanded = bookingSheetSnap === 2;
  // Collapsed (snap 0/1) is order-only on every vertical: the hero, parcel form,
  // loader card and prohibited-goods copy render ONLY in the EXPANDED state.
  const sheetDetailVisible = bookingSheetSnap === 2;
  const sheetHeight = sheetSnapHeights[bookingSheetSnap];
  const sheetHeightAnimated = useSharedValue(sheetHeight);
  const [sheetHeightState, setSheetHeightState] = useState(sheetHeight);
  const sheetHeightRef = useRef(sheetHeight);
  const sheetSnapHeightsRef = useRef(sheetSnapHeights);
  sheetSnapHeightsRef.current = sheetSnapHeights;
  const setBookingSheetSnap = (snap: 0 | 1 | 2) => {
    // Ride sheet is locked at its compact height: dragging up or down does
    // nothing. Force every snap request back to the collapsed state so the
    // sheet never expands over the map or collapses below the order bar.
    setBookingSheetSnapState(isRide ? 1 : snap);
  };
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
  const [detailFilter, setDetailFilter] = useState<ServiceFilter | null>(null);
  const [stopsSheetVisible, setStopsSheetVisible] = useState(false);
  const [cargoUpgradeVisible, setCargoUpgradeVisible] = useState(false);
  const [parcelAcknowledgementKey, setParcelAcknowledgementKey] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethodChoice>("cash");
  const [promoExpanded, setPromoExpanded] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromoCode, setAppliedPromoCode] = useState("");
  const [paymentSheetVisible, setPaymentSheetVisible] = useState(false);
  useEffect(() => {
    try {
      let active = true;
      void getStoredPaymentMethod().then((method) => {
        if (active) setPaymentMethod(method);
      }).catch(() => undefined);
      return () => {
        active = false;
      };
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] payment method effect failed.",
        cause,
      );
    }
  }, []);
  const selectPaymentMethod = (method: PaymentMethodChoice) => {
    setPaymentMethod(method);
    setPaymentSheetVisible(false);
    selectionHaptic();
    void setStoredPaymentMethod(method);
  };
  const setDeliverySheetSnap = (expanded: boolean) =>
    setBookingSheetSnap(expanded ? 2 : 1);
  const sheetDragStartHeight = useRef(sheetHeight);

  // handlersRef is refreshed every render so PanResponder callbacks never
  // capture stale closures from mount. Consumers call
  // sheetPanHandlersRef.current.onMove / onRelease instead of raw closures.
  const sheetPanHandlersRef = useRef<{
    onMove?: (gestureState: { dy: number; vy: number }) => void;
    onRelease?: (gestureState: { dy: number; vy: number }, preferCollapsed: boolean) => void;
  }>({});
  sheetPanHandlersRef.current.onMove = (gestureState) => handleSheetMove(gestureState, false);
  sheetPanHandlersRef.current.onRelease = (gestureState, preferCollapsed) =>
    handleSheetRelease(gestureState, preferCollapsed);

  // Shared sheet drag animation driver — single RN Animated.Value for both
  // handle and body gestures, preventing mixed animation implementations.
  const handleSheetMove = useCallback(
    (gestureState: { dy: number; vy: number }, clampToCollapsed: boolean) => {
      const [collapsedHeight, , expandedHeight] = sheetSnapHeightsRef.current;
      const maxHeight = clampToCollapsed ? collapsedHeight : expandedHeight;
      const nextHeight = Math.max(
        collapsedHeight,
        Math.min(maxHeight, sheetDragStartHeight.current - gestureState.dy),
      );
      sheetHeightRef.current = nextHeight;
      sheetHeightAnimated.value = nextHeight;
    },
    [sheetHeightAnimated],
  );

  const handleSheetRelease = useCallback(
    (gestureState: { dy: number; vy: number }, preferCollapsed: boolean) => {
      const heights = sheetSnapHeightsRef.current;
      const collapsedHeight = heights[1];
      const projectedHeight =
        sheetHeightRef.current - gestureState.vy * (preferCollapsed ? 140 : 110);
      const shouldCollapse =
        preferCollapsed &&
        (gestureState.dy > 60 ||
          gestureState.vy > 0.6 ||
          projectedHeight < collapsedHeight + 40);
      if (shouldCollapse) {
        setBookingSheetSnap(1);
        return;
      }
      const startIndex = preferCollapsed ? 1 : 0;
      const target = heights.reduce(
        (nearest, height, index) =>
          Math.abs(height - projectedHeight) <
          Math.abs(heights[nearest] - projectedHeight)
            ? index
            : nearest,
        startIndex,
      );
      setBookingSheetSnap(target as 0 | 1 | 2);
    },
    [sheetHeightAnimated],
  );

  const sheetHandlePanHandlers = useRef(
    PanResponder.create({
      // The handle/pill always claims vertical drags (it is the grab affordance).
      // It drives the same height animation; the body responder below adds the
      // same behaviour for drags started over the card content.
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        !isRide &&
        Math.abs(gestureState.dy) > 5 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
        !isRide &&
        Math.abs(gestureState.dy) > 5 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
      onPanResponderGrant: () => {
        sheetDragStartHeight.current = sheetHeightRef.current;
      },
      onPanResponderMove: (_event, gestureState) => {
        sheetPanHandlersRef.current.onMove?.(gestureState);
      },
      onPanResponderRelease: (_event, gestureState) => {
        sheetPanHandlersRef.current.onRelease?.(gestureState, false);
      },
    }).panHandlers,
  ).current;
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

  // Auto-refresh stale fares on app resume / screen re-entry: when the app
  // returns to foreground or this screen refocuses with a route already set,
  // invalidate the quote lock and refetch a fresh server fare. The price
  // slots shimmer in place meanwhile — no extra banner rows, no layout shift.
  const quoteRefreshEligibleRef = useRef(false);
  quoteRefreshEligibleRef.current =
    Boolean(origin && destination) && !bookingState.requestId;
  useEffect(() => {
    try {
      const subscription = AppState.addEventListener("change", (next) => {
        if (next === "active" && quoteRefreshEligibleRef.current) {
          setQuoteRetryCount((count) => count + 1);
        }
      });
      return () => subscription.remove();
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] app state effect failed.",
        cause,
      );
    }
  }, []);
  // Clear transient Ride destination state on unmount so a draft dropoff
  // never leaks into Home's "Where to?" input when the user exits the screen.
  // Never clear while an active ride is in progress.
  useEffect(() => {
    return () => {
      if (isRide && !bookingState.requestId) {
        dispatch(setDestination(null));
      }
    };
  }, [isRide, bookingState.requestId, dispatch]);
  useFocusEffect(
    useCallback(() => {
      if (quoteRefreshEligibleRef.current) {
        setQuoteRetryCount((count) => count + 1);
      }
    }, []),
  );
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
  const [cargoQuoteResult, setCargoQuoteResult] = useState<{
    key: string;
    quotes: Partial<
      Record<CargoVehicleClass, { fareAmd: number; etaMinutes?: number }>
    >;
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
  const placeCardSequence = useRef(0);
  const pinpoint = useMapPinpoint();
  // PinpointPanel: target 44–52px + drag hint, address row, actions 52px,
  // card gaps/padding/margins, and safe-area bottom clearance. 16px is added
  // above as a visual buffer; the sheet is never clamped to the Ride tariff size.
  const pinpointSheetHeight = Math.round(
    52 + 40 + 52 + 16 * 2 + 16 * 2 + 16 + insets.bottom + 16,
  );
  const activeSheetHeight = pinpoint.active ? pinpointSheetHeight : sheetHeight;
  // The bottom sheet height is driven ONLY by its snap points. Map touches,
  // pans, and zooms NEVER move, shrink, or hide the sheet (zero auto-hide).
  // mapInteracting is still tracked for the pinpoint pill/pin lift and the
  // camera lock, but it has no effect on sheet height.
  useEffect(() => {
    try {
      const target = activeSheetHeight;
      sheetHeightAnimated.value = withSpring(target, {
        damping: 20,
        stiffness: 230,
        mass: 0.8,
      });
      // Sync to React state so the Animated.View re-renders when layout
      // measurements (rideContentHeight / confirmFooterHeight) change after
      // initial mount — fixing the cut-off / overlapping first-render issue.
      setSheetHeightState(target);
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] sheet animation effect failed.",
        cause,
      );
    }
  }, [mapInteracting, activeSheetHeight, sheetHeightAnimated]);

  // Synchronous pre-paint sync: after initial layout measurements land,
  // force the sheet height state to match so Frame 1 never shows a clipped
  // sheet. Runs on mount and whenever measured heights change.
  useLayoutEffect(() => {
    setSheetHeightState(activeSheetHeight);
  }, [activeSheetHeight, rideContentHeight, confirmFooterHeight]);

  // Cargo/Moped start expanded (form-first); once the order is placed the
  // sheet collapses to the locked tracking bar so the live map takes over.
  useEffect(() => {
    if (!isRide && bookingState.requestId) {
      setBookingSheetSnapState(1);
    }
  }, [bookingState.requestId, isRide]);

  // Body-scoped swipe-down: lets the user collapse the sheet by dragging down
  // from ANYWHERE on the card (address box, tariff strip, options). It only
  // claims the gesture when the inner ScrollView is at the top (scrollY<=0) and
  // the finger moves downward, so normal inner scrolling is never hijacked.
  // Height is driven by the reanimated shared value so the drag is UI-thread.
  const bodyScrollY = useRef(0);
  const [bodyScrollLocked, setBodyScrollLocked] = useState(false);
  const sheetBodyPanHandlers = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        !isRide &&
        gestureState.dy > 6 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx) &&
        bodyScrollY.current <= 0,
      onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
        !isRide &&
        gestureState.dy > 6 &&
        Math.abs(gestureState.dy) > Math.abs(gestureState.dx) &&
        bodyScrollY.current <= 0,
      onPanResponderGrant: () => {
        sheetDragStartHeight.current = sheetHeightRef.current;
        setBodyScrollLocked(true);
      },
      onPanResponderMove: (_event, gestureState) => {
        sheetPanHandlersRef.current.onMove?.(gestureState);
      },
      onPanResponderRelease: (_event, gestureState) => {
        setBodyScrollLocked(false);
        sheetPanHandlersRef.current.onRelease?.(gestureState, true);
      },
      onPanResponderTerminate: () => setBodyScrollLocked(false),
    }).panHandlers,
  ).current;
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
  const offers = currentOfferResult?.offers ?? EMPTY_OFFERS;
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

  // Re-measure collapsed height when the vehicle list mounts or its data
  // changes so the sheet height is never stale after async tariff data loads.
  // Gated on a primitive ref key so inline array/object identity changes never
  // re-trigger this effect (prevents ERR-X7HBL8: "Maximum update depth exceeded").
  const rideContentKeyRef = useRef<string | null>(null);
  const nextContentKey = `${quoteId ?? ""}:${offers.length}:${quoteStatus}`;
  useEffect(() => {
    if (rideContentKeyRef.current === nextContentKey) return;
    rideContentKeyRef.current = nextContentKey;
    setRideContentHeight(0);
  }, [nextContentKey]);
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
      : EMPTY_QUOTES;
  const detailVehicleType: RideVehicleType | undefined =
    detailFilter === "select"
      ? "electro"
      : detailFilter === "start" ||
          detailFilter === "comfort" ||
          detailFilter === "comfort_plus" ||
          detailFilter === "multi_place" ||
          detailFilter === "business"
        ? detailFilter
        : undefined;
  const detailFareAmd =
    detailFilter === null
      ? undefined
      : rideCategoryQuotes[rideFareClassForFilter(detailFilter)]?.fareAmd;
  const cargoQuoteDetails =
    requestedService === "cargo" && deliveryDetails?.service === "cargo"
      ? deliveryDetails
      : null;
  const cargoQuoteKey =
    cargoQuoteDetails && origin && destination &&
    stops.every((stop) => stop !== null)
      ? JSON.stringify([
          origin.location,
          destination.location,
          stops.map((stop) => stop?.location),
          scheduledPickupAt ?? "",
          cargoQuoteDetails.movers,
          cargoQuoteDetails.packingMaterials,
        ])
      : "";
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
    appliedPromoCode || undefined,
    deliveryDetails?.service === "cargo"
      ? {
          vehicleClass: deliveryDetails.vehicleClass,
          movers: deliveryDetails.movers,
          packingMaterials: deliveryDetails.packingMaterials,
        }
      : undefined,
  );

  useEffect(() => {
    const vertical =
      requestedService === "taxi"
        ? "ride"
        : requestedService === "moped"
          ? "delivery"
          : "cargo";
    void getClaimedPromo(vertical).then((claimed) => {
      if (claimed?.code) {
        setPromoInput(claimed.code);
        setAppliedPromoCode(claimed.code);
      }
    }).catch(() => undefined);
  }, [requestedService]);

  useEffect(() => {
    try {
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
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] ride category quote effect failed.",
        cause,
      );
    }
  }, [
    categoryQuoteKey,
    destination,
    isRide,
    origin,
    quoteRetryCount,
    scheduledPickupAt,
    stops,
  ]);

  useEffect(() => {
    try {
      if (
        !cargoQuoteKey ||
        !API_BASE_URL ||
        !origin ||
        !destination ||
        !cargoQuoteDetails
      ) {
        return;
      }
      const controller = new AbortController();
      const completeStops = stops.filter(
        (stop): stop is NonNullable<typeof stop> => stop !== null,
      );
      void Promise.all(
        CARGO_SIZE_ORDER.map((vehicleClass) =>
          requestRouteQuote(
            "cargo",
            origin,
            destination,
            controller.signal,
            scheduledPickupAt,
            "start",
            completeStops,
            undefined,
            undefined,
            {
              vehicleClass,
              movers: cargoQuoteDetails.movers,
              packingMaterials: cargoQuoteDetails.packingMaterials,
            },
          ).then((result) => [
            vehicleClass,
            {
              fareAmd: result.fareAmd,
              ...(result.etaMinutes === undefined
                ? {}
                : { etaMinutes: result.etaMinutes }),
            },
          ] as const),
        ),
      )
        .then((results) => {
          if (controller.signal.aborted) return;
          setCargoQuoteResult({
            key: cargoQuoteKey,
            quotes: Object.fromEntries(results),
          });
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.warn("Cargo class fare estimates could not be loaded.", cause);
        });
      return () => controller.abort();
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] cargo quote effect failed.",
        cause,
      );
    }
  }, [
    cargoQuoteDetails?.movers,
    cargoQuoteDetails?.packingMaterials,
    cargoQuoteKey,
    destination,
    origin,
    quoteRetryCount,
    scheduledPickupAt,
    stops,
  ]);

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
    try {
      if (!bookingState.requestId && activeService !== requestedService) {
        dispatch(setService(requestedService));
      }
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] set service effect failed.",
        cause,
      );
    }
  }, [activeService, dispatch, requestedService, bookingState.requestId]);

  useEffect(() => {
    try {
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
    } catch (cause) {
      console.error(
        "[ServiceBookingScreen] available vehicles effect failed.",
        cause,
      );
    }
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

  const centerPinpointOnCurrentLocation = async () => {
    const coordinate = await getCurrentLocation();
    const activeTarget = pinpoint.target;
    if (!coordinate || !activeTarget) return;
    pinpoint.start(activeTarget, coordinate);
    pinpoint.handleCenterChange(coordinate);
    cameraFocusNonce.current += 1;
    setCameraFocus({
      location: coordinate,
      key: `pin-gps:${coordinate.lat.toFixed(5)},${coordinate.lng.toFixed(5)}:${cameraFocusNonce.current}`,
    });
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
    ? (selectedOfferOption?.fareAmd ?? quote.fareAmd)
    : undefined;
  const deliveryOptionsContent =
    typeof deliveryOptions === "function"
      ? deliveryOptions(
          deliveryFareAmd,
          estimatedEtaMinutes,
          requestedService === "cargo" &&
            cargoQuoteResult.key === cargoQuoteKey
            ? cargoQuoteResult.quotes
            : undefined,
        )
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
            ? ""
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
      undefined,
      appliedPromoCode || undefined,
      isRide ? rideFareClassForFilter(selectedFilter) : undefined,
    );
  };
  const navigateBack = () => {
    selectionHaptic();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/(tabs)");
    }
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
          color={uiDark ? tokens.colors.text : tokens.colors.ink}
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
              color={tokens.colors.text}
            />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const handleIntroVisibilityChange = useCallback((visible: boolean) => {
    setRideIntroVisible(visible);
  }, []);

  return (
    <SectionIntroTransition
      onIntroVisibilityChange={handleIntroVisibilityChange}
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
      <SeasonalAmbientHost />
      {isRide || Boolean(bookingState.requestId) || pinpoint.active ? (
        <View pointerEvents={searchFocused ? "none" : "auto"} style={StyleSheet.absoluteFill}>
          <RideMap
            onPinPress={(pin) => {
              const point = pin === "A" ? origin?.location : destination?.location;
              if (!point) return;
              void openPlaceCardAt(pin === "A" ? "origin" : "destination", point);
            }}
            pickupEtaMinutes={estimatedEtaMinutes}
            deliveryPins={requestedService !== "taxi"}
            service={requestedService}
            showMetrics={!pinpoint.active}
            bottomPadding={activeSheetHeight}
            forceDarkMap={darkMode}
            pinpoint={pinpoint.active ? { focus: pinpoint.focus } : null}
            onMapCenterChange={pinpoint.handleCenterChange}
            onMapInteractionChange={setMapInteracting}
            mapInteracting={mapInteracting}
            cameraFocus={cameraFocus}
          />
        </View>
      ) : null}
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
              color={tokens.colors.text}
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
          {isDeliveryBooking && Boolean(bookingState.requestId) ? (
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
                color={tokens.colors.text}
              />
            </TouchableOpacity>
          ) : (
            <View style={styles.topHeaderSpacer} />
          )}
        </View>
      ) : null}
      {pinpoint.active ? (
        <>
          <CenterPin
            top={Math.round(windowHeight / 2)}
            lifted={mapInteracting}
          />
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              alignItems: "center",
              top: Math.round(windowHeight / 2) - CENTER_PIN_HEIGHT - 44,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                maxWidth: "82%",
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xxs + 2,
                borderRadius: tokens.radii.pill,
                borderWidth: 1,
                borderColor: tokens.colors.border,
                backgroundColor: tokens.colors.surface,
              }}
            >
              {pinpoint.resolving && !mapInteracting ? (
                <ActivityIndicator size="small" color={tokens.colors.ink} />
              ) : null}
              <Text
                numberOfLines={1}
                tabular
                style={{
                  color: tokens.colors.text,
                  fontSize: tokens.typography.caption.fontSize,
                  fontWeight: "600",
                }}
              >
                {mapInteracting
                  ? t("locationPicker.swipeToMove")
                  : pinpoint.resolving
                    ? t("locationPicker.resolving")
                    : quote?.fareAmd !== undefined &&
                        estimatedEtaMinutes !== undefined
                      ? `${estimatedEtaMinutes} min · ${formatAmd(quote.fareAmd)}`
                      : (pinpoint.description ?? t("locationPicker.hint"))}
              </Text>
            </View>
          </View>
        </>
      ) : null}
      <KeyboardAvoidingView
        pointerEvents="box-none"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.keyboardContainer}
      >
        <Animated.View
          pointerEvents="auto"
          style={[
            styles.sheet,
            (searchFocused || (!isRide && !bookingState.requestId && !pinpoint.active)) &&
              styles.expandedSearchSheet,
            {
              height:
                searchFocused ? undefined : sheetHeightState,
              paddingTop: pinpoint.active
                ? 16
                : searchFocused
                  ? insets.top + 6
                  : !isRide && !bookingState.requestId
                    ? insets.top + 58
                    : 0,
              paddingBottom: Math.max(insets.bottom, 16) + 4,
              backgroundColor: tokens.colors.background,
              ...(pinpoint.active ? { overflow: "visible" } : null),
            },
            uiDark && styles.darkSheet,
          ]}
        >
          {!searchFocused && !pinpoint.active && (isRide || Boolean(bookingState.requestId)) ? (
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
                  setBookingSheetSnap(Math.min(2, bookingSheetSnap + 1) as 0 | 1 | 2);
                } else if (event.nativeEvent.actionName === "decrement") {
                  setBookingSheetSnap(Math.max(0, bookingSheetSnap - 1) as 0 | 1 | 2);
                }
              }}
              accessibilityValue={{
                min: 0,
                max: 2,
                now: bookingSheetSnap,
              }}
              style={styles.sheetGrabberArea}
            >
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: bookingSheetSnap === 2 }}
                onPress={() =>
                  setBookingSheetSnap(bookingSheetSnap === 2 ? 1 : 2)
                }
                style={styles.sheetGrabberButton}
              >
                <View style={[styles.sheetGrabber, uiDark && styles.sheetGrabberDark]} />
              </TouchableOpacity>
            </View>
          ) : null}
          {!searchFocused && !pinpoint.active ? (
            <LiveAnnouncementPlacement
              placement={
                requestedService === "taxi"
                  ? "RIDE_HEADER"
                  : requestedService === "cargo"
                    ? "CARGO_HEADER"
                    : "MOPED_HEADER"
              }
              service={
                requestedService === "taxi"
                  ? "RIDE"
                  : requestedService === "cargo"
                    ? "CARGO"
                    : "MOPED"
              }
            />
          ) : null}
          {!searchFocused &&
          !pinpoint.active &&
          requestedService === "moped" ? (
            <LiveAnnouncementPlacement
              placement="DELIVERY_HEADER"
              service="DELIVERY"
            />
          ) : null}
          {!searchFocused && isRidePeek && !pinpoint.active ? (
            <View
              {...sheetHandlePanHandlers}
              style={styles.ridePeekSummary}
            >
              <View style={styles.ridePeekCopy}>
                <Text numberOfLines={1} style={styles.ridePeekPickup}>
                  {origin?.description ?? t("booking.pickup")}
                </Text>
                <Text numberOfLines={1} style={styles.ridePeekDestination}>
                  {destination?.description ?? t("booking.dropoff")}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityLabel={t("booking.expandDeliveryOptions")}
                accessibilityRole="button"
                onPress={() => setBookingSheetSnap(1)}
                style={styles.ridePeekExpand}
              >
                <Ionicons
                  name="chevron-up"
                  size={20}
                  color={tokens.colors.ink}
                />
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
            locating={locationLoading}
            onUseCurrentLocation={() =>
              void centerPinpointOnCurrentLocation()
            }
            onConfirm={confirmPinpoint}
            onCancel={pinpoint.cancel}
          />
        ) : null}
        {!searchFocused && !pinpoint.active && !isRidePeek ? (
          <ScrollView
            {...sheetBodyPanHandlers}
            style={[
              styles.bookingScroll,
              uiDark && styles.darkBookingScroll,
            ]}
            contentContainerStyle={[
              styles.content,
              isRide && styles.compactRideContent,
              { paddingBottom: confirmFooterHeight + insets.bottom + 16 },
            ]}
            scrollEnabled={
              !sheetDetailVisible || bodyScrollLocked
                ? false
                : !isRide || measuredRideSheetHeight > maxRideSheetHeight
            }
            scrollEventThrottle={16}
            onScroll={(event) => {
              bodyScrollY.current = event.nativeEvent.contentOffset.y;
            }}
            keyboardShouldPersistTaps="always"
            keyboardDismissMode="on-drag"
            onScrollBeginDrag={() => Keyboard.dismiss()}
            onContentSizeChange={(_, height) => {
              if (Math.abs(height - rideContentHeight) > 1) {
                setRideContentHeight(height);
              }
            }}
            showsVerticalScrollIndicator={false}
          >
        <View
          {...sheetHandlePanHandlers}
          style={[styles.routeCard, uiDark && styles.darkRouteCard]}
        >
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
              <Text
                style={styles.routePointLabel}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {t("booking.pickup")}
              </Text>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={styles.routePointValue}
              >
                {origin?.description ?? t("booking.chooseStop")}
              </Text>
            </View>
            <Ionicons name="search-outline" size={17} color={tokens.colors.muted} />
          </TouchableOpacity>
            {origin || destination ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("booking.swap")}
                disabled={booking.isSubmitting || Boolean(bookingState.requestId)}
                onPress={swapEndpoints}
                style={[
                  styles.swapButton,
                  uiDark && styles.swapButtonDark,
                  { width: 36, height: 36, flexShrink: 0, position: "absolute", right: 10, top: "50%" },
                ]}
                hitSlop={6}
              >
                <Ionicons name="swap-vertical" size={15} color={tokens.colors.ink} />
              </TouchableOpacity>
            ) : null}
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
                <Text
                  style={styles.routePointLabel}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {t("booking.dropoff")}
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={styles.routePointValue}
                >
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
              <Ionicons name="add" size={20} color={tokens.colors.ink} />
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
            <Ionicons name="calendar-outline" size={17} color={tokens.colors.ink} />
            <Text style={styles.scheduledNoticeText}>
              {t("booking.scheduledFor")}{" "}
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(scheduledPickupAt))}
            </Text>
          </View>
        ) : null}
        {sheetDetailVisible ? (
          <>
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
                  color={prohibitedGoodsConfirmed ? tokens.colors.monochrome : tokens.colors.muted}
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
                <Ionicons name="cube-outline" size={19} color={tokens.colors.monochrome} />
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
          </>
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
                : quoteError === "OUT_OF_SERVICE_AREA"
                  ? t("serviceArea.unavailable")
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
                  color={tokens.colors.monochrome}
                />
                <Text style={styles.retryText}>{t("booking.retry")}</Text>
              </TouchableOpacity>
            ) : null}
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
                refreshing={quoteStatus === "loading" && Boolean(quoteId)}
                onSelect={() => {
                  if (quoteId) setSelectedOffer({ quoteId, id: offer.id });
                  // Tapping a tariff in the collapsed strip opens the EXPANDED
                  // hero/options view for every vertical.
                  setBookingSheetSnap(2);
                }}
              />
            ))}
          </ScrollView>
        ) : null}
        {isRide && offersStatus === "failed" ? (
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
        {/* Cross-service notice: when a non-Ride order is active and user opens Ride */}
        {isRide &&
          bookingState.requestId &&
          bookingState.service !== "taxi" ? (
            <View style={styles.crossServiceNotice}>
              <View style={styles.noticeContent}>
                <Ionicons name="information-circle-outline" size={18} color={tokens.colors.muted} />
                <Text variant="captionSmall" style={{ color: tokens.colors.text, flex: 1 }}>
                  {t("ride.activeOrderBanner").replace("{{service}}", t(`service.${bookingState.service}`))}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  const target =
                    bookingState.service === "cargo"
                      ? "/services/cargo"
                      : bookingState.service === "moped"
                        ? "/services/moped"
                        : "/market";
                  router.replace(target as any);
                }}
                style={styles.noticeButton}
                hitSlop={8}
              >
                <Text variant="captionSmall" weight="semibold" style={{ color: tokens.colors.monochrome }}>
                  {t("ride.viewOrder")}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        {bookingState.requestStatus === "matching" ||
        bookingState.requestStatus === "driver_assigned" ||
        bookingState.requestStatus === "en_route" ||
        bookingState.requestStatus === "in_progress" ? (
          bookingState.service === requestedService ? (
            <DriverStatusCard
              driver={bookingState.driver}
              rematching={bookingState.rematchGeneration > 0}
              originLabel={origin?.description ?? null}
              destinationLabel={destination?.description ?? null}
              onCancel={booking.cancel}
              service={requestedService}
            />
          ) : null
        ) : null}
        {isRide ? (
          <View {...sheetHandlePanHandlers} style={styles.ridePickerDragRegion}>
            <ServicePicker
              category="ride"
              selected={selectedFilter}
              availableFilters={RIDE_FILTERS}
              disabled={booking.isSubmitting}
              onSelect={setRideFilter}
              onTapSelected={(filter) => {
                selectionHaptic();
                setDetailFilter(filter);
              }}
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
              fareLoading={quoteStatus === "loading"}
            />
          </View>
        ) : null}
          </ScrollView>
        ) : null}
        {!searchFocused &&
        !pinpoint.active &&
        !(bookingState.requestId && bookingState.service === requestedService) ? (
          <View
            style={styles.confirmFooter}
            onLayout={(event) => {
              setConfirmFooterHeight(event.nativeEvent.layout.height);
            }}
          >
            {actionDisabled && disabledReason && !booking.isSubmitting && disabledReason !== t("booking.reasonDropoff") ? (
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
                actionDisabled && (isRide ? styles.confirmDisabled : styles.confirmDisabledDelivery),
              ]}
              >
              {booking.isSubmitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <View style={styles.confirmCopy}>
                    <Text
                      style={[
                        styles.confirmText,
                        actionDisabled && (isRide ? styles.confirmTextDisabled : styles.confirmTextDisabledDelivery),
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
                  {quote ? (
                    <Text
                      style={[
                        styles.confirmFare,
                        actionDisabled && styles.confirmTextDisabled,
                      ]}
                    >
                      {formatAmd(
                        selectedOfferOption?.fareAmd ?? quote.fareAmd,
                      )}
                    </Text>
                  ) : quoteStatus === "loading" ? (
                    <View style={styles.confirmLoadingRow}>
                      <ActivityIndicator color="#FFFFFF" size="small" />
                      <Text variant="captionSmall" style={{ color: "rgba(255,255,255,0.8)" }}>
                        {t("booking.calculating")}
                      </Text>
                    </View>
                  ) : null}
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
                color={tokens.colors.text}
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.paymentButtonText,
                  uiDark && { color: tokens.colors.text },
                ]}
              >
                {t(`payment.${paymentMethod}`)}
              </Text>
            </TouchableOpacity>
            {isRide ? (
              <View style={styles.settingsButtonWrap}>
                <TouchableOpacity
                  accessibilityLabel={t("rideOptions.title")}
                  accessibilityRole="button"
                  onPress={() => setRideOptionsVisible(true)}
                  style={[
                    styles.rideOptionsButton,
                    uiDark && styles.paymentButtonDark,
                  ]}
                >
                  <Ionicons
                    name="options-outline"
                    size={19}
            color={tokens.colors.text}
                  />
                </TouchableOpacity>
                {appliedPromoCode && (quote?.promoDiscountAmd ?? 0) > 0 ? (
                  <View style={styles.settingsBadge}>
                    <Text style={styles.settingsBadgeText}>
                      -{formatAmd(quote?.promoDiscountAmd ?? 0)}
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            </View>
          </View>
        ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
      <PlaceCard
        allowStop={stops.length < 6}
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
        promoCode={appliedPromoCode || undefined}
        promoDiscountAmd={quote?.promoDiscountAmd || 0}
        onApplyPromo={setAppliedPromoCode}
        onClearPromo={() => setAppliedPromoCode("")}
      />
      <UiBottomSheet
        visible={detailFilter !== null}
        title={
          detailFilter
            ? t(
                `service.${
                  detailFilter === "select" ? "electro" : detailFilter
                }`,
              )
            : ""
        }
        onClose={() => setDetailFilter(null)}
      >
        {detailFilter !== null ? (
          <View style={styles.detailSheet}>
            <View style={styles.detailArtwork}>
              {detailVehicleType ? (
                <RideVehicleArtwork
                  type={detailVehicleType}
                  transparent
                  style={styles.detailVehicle}
                />
              ) : null}
            </View>
            <Text variant="cardTitle" style={{ color: tokens.colors.text }}>
              {t(
                `service.${
                  detailFilter === "select" ? "electro" : detailFilter
                }`,
              )}
            </Text>
            {detailFareAmd !== undefined ||
            estimatedEtaMinutes !== undefined ? (
              <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
                {[
                  detailFareAmd !== undefined
                    ? formatAmd(detailFareAmd)
                    : null,
                  estimatedEtaMinutes !== undefined
                    ? `${estimatedEtaMinutes} ${t("vehicle.minutesAway")}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            ) : null}
            <View style={styles.detailPills}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ selected: rideOptions.childSeat }}
                onPress={() => {
                  selectionHaptic();
                  setRideOptions({
                    ...rideOptions,
                    childSeat: !rideOptions.childSeat,
                  });
                }}
                style={[
                  styles.detailPill,
                  {
                    backgroundColor: tokens.colors.surfaceMuted,
                    borderColor: rideOptions.childSeat
                      ? tokens.colors.ink
                      : tokens.colors.border,
                    borderWidth: rideOptions.childSeat ? 1.5 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="happy-outline"
                  size={16}
                  color={
                    rideOptions.childSeat
                      ? tokens.colors.ink
                      : tokens.colors.textMuted
                  }
                />
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  numberOfLines={1}
                  style={{ color: tokens.colors.text }}
                >
                  {t("rideOptions.childSeat")}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ selected: rideOptions.petTransport }}
                onPress={() => {
                  selectionHaptic();
                  setRideOptions({
                    ...rideOptions,
                    petTransport: !rideOptions.petTransport,
                  });
                }}
                style={[
                  styles.detailPill,
                  {
                    backgroundColor: tokens.colors.surfaceMuted,
                    borderColor: rideOptions.petTransport
                      ? tokens.colors.ink
                      : tokens.colors.border,
                    borderWidth: rideOptions.petTransport ? 1.5 : 1,
                  },
                ]}
              >
                <Ionicons
                  name="paw-outline"
                  size={16}
                  color={
                    rideOptions.petTransport
                      ? tokens.colors.ink
                      : tokens.colors.textMuted
                  }
                />
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  numberOfLines={1}
                  style={{ color: tokens.colors.text }}
                >
                  {t("rideOptions.pet")}
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                setDetailFilter(null);
                setRideOptionsVisible(true);
              }}
              style={styles.detailRow}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={18}
                color={tokens.colors.textMuted}
              />
              <Text style={[styles.detailRowText, { flex: 1 }]}>
                {t("rideOptions.driverNote")}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={tokens.colors.muted}
              />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="checkbox"
              accessibilityState={{
                checked: rideOptions.bookForSomeoneElse,
              }}
              onPress={() => {
                selectionHaptic();
                setRideOptions({
                  ...rideOptions,
                  bookForSomeoneElse: !rideOptions.bookForSomeoneElse,
                });
              }}
              style={styles.detailRow}
            >
              <Ionicons
                name="person-add-outline"
                size={18}
                color={tokens.colors.textMuted}
              />
              <Text style={[styles.detailRowText, { flex: 1 }]}>
                {t("rideOptions.someoneElse")}
              </Text>
              <Ionicons
                name={
                  rideOptions.bookForSomeoneElse
                    ? "checkmark"
                    : "chevron-forward"
                }
                size={16}
                color={
                  rideOptions.bookForSomeoneElse
                    ? tokens.colors.ink
                    : tokens.colors.muted
                }
              />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setDetailFilter(null)}
              style={styles.detailCta}
            >
              <Text style={styles.detailCtaText}>
                {t("rideOptions.done")}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </UiBottomSheet>
      <Modal
        animationType="fade"
        transparent
        visible={cargoUpgradeVisible}
        onRequestClose={() => setCargoUpgradeVisible(false)}
      >
        <View style={styles.upgradeOverlay}>
          <ModalAtmosphere />
          <View style={styles.upgradeCard}>
            <Ionicons name="cube" size={25} color={tokens.colors.ink} />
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
        visible={Boolean(bookingState.completedRequestId)}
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
              style={[styles.paymentSheetTitle, uiDark && { color: tokens.colors.text }]}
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
                <Ionicons
                  name={paymentMethodIcons[method]}
                  size={20}
                  color={tokens.colors.text}
                />
                <Text
                  style={[
                    styles.paymentOptionTitle,
                    uiDark && { color: tokens.colors.text },
                  ]}
                >
                  {t(`payment.${method}`)}
                </Text>
                {paymentMethod === method ? (
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={tokens.colors.text}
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
  confirmTouch: { flex: 1, minWidth: 0 },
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
  },
  expandedSearchSheet: {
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
    gap: tokens.spacing.xs,
    backgroundColor: "transparent",
  },
  compactRideContent: { flexGrow: 0, paddingBottom: tokens.spacing.sm },
  confirmFooter: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
    borderBottomLeftRadius: tokens.radii.sheet,
    borderBottomRightRadius: tokens.radii.sheet,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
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
  expandedRideDetails: {
    gap: tokens.spacing.xs,
    marginTop: tokens.spacing.xs,
    paddingTop: tokens.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  expandedRideHeader: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
  },
  expandedRideArtwork: { width: 140, height: 74 },
  expandedRideMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingBottom: tokens.spacing.xs,
  },
  expandedRidePrice: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "700",
  },
  expandedRideEta: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  expandedRideTitle: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.sectionTitle.fontSize,
    fontWeight: "700",
  },
  rideAmenityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: tokens.spacing.xs,
  },
  rideAmenityChip: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
  },
  rideAmenityChipSelected: {
    borderColor: tokens.colors.monochrome,
    backgroundColor: tokens.colors.primarySoft,
  },
  rideAmenityText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  expandedRideActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: tokens.spacing.md,
  },
  expandedRideAction: {
    flex: 1,
    minHeight: 40,
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  expandedRideActionText: {
    color: tokens.colors.monochrome,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  promoRow: {
    marginBottom: 8,
  },
  promoChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9999,
  },
  promoInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  promoTextInput: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 13,
    fontWeight: "600",
  },
  promoApplyBtn: {
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  promoClearBtn: {
    width: 32,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmMain: { flex: 1 },
  confirmLoadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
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
    color: tokens.colors.monochrome,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  rideOptionsButton: {
    width: 44,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  settingsButtonWrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  settingsBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 26,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: tokens.colors.ink,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  settingsBadgeText: {
    color: tokens.colors.text,
    fontSize: 10,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  detailSheet: {
    paddingHorizontal: tokens.spacing.md,
    paddingBottom: tokens.spacing.lg,
    gap: tokens.spacing.sm,
  },
  detailArtwork: { alignItems: "center" },
  detailVehicle: { width: 200, height: 110 },
  detailPills: {
    flexDirection: "row",
    gap: tokens.spacing.sm,
  },
  detailPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xxs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: tokens.sizes.touchTarget,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: tokens.colors.border,
  },
  detailRowText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "500",
  },
  detailCta: {
    height: tokens.sizes.ctaHeight,
    borderRadius: tokens.radii.cta,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.primary,
    marginTop: tokens.spacing.xs,
  },
  detailCtaText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "700",
  },
  paymentOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: tokens.colors.scrim,
  },
  paymentSheet: {
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.sm,
  },
  paymentSheetDark: {
    backgroundColor: tokens.colors.surface,
  },
  paymentSheetHandle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.colors.border,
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
    backgroundColor: tokens.colors.surfaceMuted,
  },
  paymentOptionActive: {
    backgroundColor: tokens.colors.primarySoft,
    borderWidth: 1.5,
    borderColor: tokens.colors.text,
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
    color: tokens.colors.text,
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
    color: tokens.colors.textMuted,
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
    backgroundColor: tokens.colors.muted,
  },
  sheetGrabberDark: {
    backgroundColor: tokens.colors.muted,
  },
  ridePeekSummary: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
  },
  ridePeekCopy: {
    flex: 1,
    gap: 2,
  },
  ridePeekPickup: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  ridePeekDestination: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  ridePeekExpand: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  ridePickerDragRegion: {
    minHeight: 148,
    justifyContent: "center",
  },
  routeCard: {
    paddingHorizontal: 9,
    paddingTop: 2,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  darkRouteCard: {
    backgroundColor: tokens.colors.surface,
    borderWidth: 0,
    borderColor: "transparent",
  },
  routePointRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  swapRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginVertical: tokens.spacing.xs,
  },
  swapButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  swapButtonDark: {
    backgroundColor: tokens.colors.background,
    borderColor: tokens.colors.border,
  },
  routePointFlex: { flex: 1, minWidth: 0 },
  addStopIconButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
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
    backgroundColor: tokens.colors.monochrome,
    borderWidth: 2,
    borderColor: tokens.colors.surface,
  },
  destinationDot: {
    width: 11,
    height: 11,
    borderRadius: 3,
    backgroundColor: tokens.colors.surface,
    borderWidth: 2,
    borderColor: tokens.colors.monochrome,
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
    backgroundColor: tokens.colors.monochrome,
  },
  stopNumberText: { color: tokens.colors.text, fontSize: 9, fontWeight: "700" },
  routePointCopy: { flex: 1, minWidth: 0, justifyContent: "center", gap: 1 },
  routePointLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    lineHeight: tokens.typography.captionSmall.lineHeight,
  },
  routePointValue: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
    lineHeight: tokens.typography.label.lineHeight,
  },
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
  addStopText: { color: tokens.colors.monochrome, fontSize: 10, fontWeight: "700" },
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
    color: tokens.colors.monochrome,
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
    backgroundColor: "#111827",
  },
  confirmCopy: { flex: 1, gap: 2, minWidth: 0 },
  confirmCategory: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  confirmDisabled: {
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surfaceMuted,
    opacity: 0.6,
  },
  confirmDisabledDelivery: {
    borderColor: tokens.colors.primary,
    backgroundColor: tokens.colors.primarySoft,
    opacity: 1,
  },
  confirmText: { color: "#FFFFFF", fontSize: tokens.typography.label.fontSize, fontWeight: "600" },
  confirmFare: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "700", fontVariant: ["tabular-nums"] },
  confirmTextDisabled: { color: tokens.colors.textMuted },
  confirmTextDisabledDelivery: {
    color: tokens.colors.primary,
  },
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
    backgroundColor: tokens.colors.surfaceMuted,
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
  prohibitedGoodsTextDark: { color: tokens.colors.text },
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
    borderColor: tokens.colors.border,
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
    backgroundColor: tokens.colors.monochrome,
  },
  upgradePrimaryText: { color: tokens.colors.text, fontSize: 14, fontWeight: "700" },
  upgradeSecondary: { paddingVertical: 8, paddingHorizontal: 14 },
  upgradeSecondaryText: {
    color: tokens.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  crossServiceNotice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  noticeContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    flex: 1,
    minWidth: 0,
  },
  noticeButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 40,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    flexShrink: 0,
  },
});
