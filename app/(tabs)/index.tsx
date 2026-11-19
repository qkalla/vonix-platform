import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import {
  ServicePicker,
  filterForServiceType,
  serviceTypeForFilter,
} from "@/components/ServicePicker";
import { HeaderLogo } from "@/components/HeaderLogo";
import { CampaignBanner } from "@/components/CampaignBanner";
import { VehicleOptionCard } from "@/components/VehicleOptionCard";
import { RideVehicleArtwork } from "@/components/RideVehicleArtwork";
import { DeliveryVehicleArtwork } from "@/components/DeliveryVehicleArtwork";
import { FoodCategoryArtwork } from "@/components/FoodCategoryArtwork";
import { MobilityArtwork } from "@/components/MobilityArtwork";
import { ActiveOrdersStack } from "@/components/ActiveOrdersStack";
import { MetallicFrame } from "@/components/MetallicFrame";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import { useRouteEstimate } from "@/hooks/useRouteEstimate";
import { isValidBookingPlace } from "@/services/bookingValidation";
import { API_BASE_URL } from "@/config";
import {
  requestRouteQuote,
  requestAvailableVehicles,
  getCustomerOrders,
  isActiveCustomerOrder,
  type AvailableVehicleOption,
  type CustomerOrderSummary,
} from "@/services/vonixApi";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { DriverStatusCard } from "@/components/DriverStatusCard";
import { PostRideSupportCard } from "@/components/PostRideSupportCard";
import { AIAssistantSheet } from "@/components/AIAssistantSheet";
import { getSavedPlaces, type SavedPlace } from "@/services/savedPlaces";
import { getRecentPlaces, type RecentPlace } from "@/services/recentPlaces";
import { buildPredictivePicks } from "@/services/predictiveSuggestions";
import { reverseGeocode } from "@/services/locationSearch";
import type { AssistantCatalogResult } from "@/services/VonixAssistantEngine";
import type { AppDispatch } from "@/store/store";
import {
  quoteFailed,
  quoteStarted,
  quoteSucceeded,
  selectBooking,
  dismissCompletedRideRating,
  selectDestination,
  selectOrigin,
  selectQuote,
  selectQuoteError,
  selectQuoteStatus,
  selectService,
  selectTripHistory,
  setDestination,
  setOrigin,
  setService,
} from "@/store/vonixSlices";
import type { ServiceFilter } from "@/components/ServicePicker";
import type { RequestStatus, ServiceType } from "@/type";

const serviceTiles = [
  { id: "ride", titleKey: "home.rides" },
  { id: "express", titleKey: "home.delivery" },
  { id: "meals", titleKey: "home.meals" },
  { id: "markets", titleKey: "home.markets" },
  { id: "freight", titleKey: "home.freight" },
] as const;
type HomeServiceTile = (typeof serviceTiles)[number]["id"];

const serviceTilePalettes: Record<HomeServiceTile, readonly [string, string]> = {
  ride: ["#DBEAFE", "#EFF6FF"],
  express: ["#CCFBF1", "#F0FDFA"],
  meals: ["#DBEAFE", "#EFF6FF"],
  markets: ["#EDE9FE", "#F5F3FF"],
  freight: ["#BFDBFE", "#EFF6FF"],
};
const darkServiceTilePalettes: Record<HomeServiceTile, readonly [string, string]> = {
  ride: ["#172554", "#0F172A"],
  express: ["#134E4A", "#0F172A"],
  meals: ["#1E3A8A", "#0F172A"],
  markets: ["#4C1D95", "#18181B"],
  freight: ["#1D4ED8", "#0F172A"],
};

const statusKey = (status: RequestStatus, service: ServiceType) => {
  if (status === "matching") return "status.matching";
  if (status === "driver_assigned") return "status.assigned";
  if (status === "en_route") return "status.arriving";
  if (status === "in_progress") {
    return service === "taxi" ? "status.progress" : "status.pickedUp";
  }
  if (status === "completed") return "status.completed";
  if (status === "cancelled") return "status.cancelled";
  return "status.failed";
};

const isServiceFilter = (value: unknown): value is ServiceFilter =>
  value === "start" ||
  value === "comfort" ||
  value === "comfort_plus" ||
  value === "multi_place" ||
  value === "business" ||
  value === "select" ||
  value === "moped" ||
  value === "cargo" ||
  value === "airport";

const modeForFilter = (
  filter: ServiceFilter,
): "ride" | "express" | "cargo" =>
  filter === "moped" ? "express" : filter === "cargo" ? "cargo" : "ride";

const HomeScreen = () => {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  const tripHistory = useSelector(selectTripHistory);
  const quote = useSelector(selectQuote);
  const quoteStatus = useSelector(selectQuoteStatus);
  const quoteError = useSelector(selectQuoteError);
  const bookingState = useSelector(selectBooking);
  useRouteEstimate();
  const {
    getCurrentLocation,
    loading: locating,
    error: locationError,
  } = useCurrentLocation();
  const booking = useBookingFlow();
  const resetServiceModeOnFocus = useRef(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>([]);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<string>>(
    () => new Set(),
  );
  const [assistantVisible, setAssistantVisible] = useState(false);
  const [assistantSessionKey, setAssistantSessionKey] = useState(0);
  const assistantResult = useRef<AssistantCatalogResult | null>(null);
  const [mode, setMode] = useState<"ride" | "express" | "cargo">(
    "ride",
  );
  const [selectedFilter, setSelectedFilter] = useState<ServiceFilter>(
    filterForServiceType(service),
  );
  const [vehicleSearchResult, setVehicleSearchResult] = useState<{
    quoteId: string;
    status: "ready" | "failed";
    options: AvailableVehicleOption[];
  } | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState<{
    quoteId: string;
    id: string;
  } | null>(null);
  const { service: requestedService } = useLocalSearchParams<{
    service?: string;
  }>();
  const routeFilter = isServiceFilter(requestedService)
    ? requestedService
    : undefined;
  const activeFilter = routeFilter ?? selectedFilter;
  const activeMode = routeFilter ? modeForFilter(routeFilter) : mode;
  const quoteId = quote?.id;
  const activeVehicleSearch =
    quote && vehicleSearchResult?.quoteId === quote.id
      ? vehicleSearchResult
      : undefined;

  const [activeOrders, setActiveOrders] = useState<CustomerOrderSummary[]>([]);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = async () => {
        try {
          const orders = await getCustomerOrders(50);
          if (!cancelled) {
            setActiveOrders(
              orders.filter((order) => isActiveCustomerOrder(order.status)),
            );
          }
        } catch {
          // Keep the last known active orders on transient network errors.
        }
      };
      void load();
      const timer = setInterval(load, 10_000);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }, []),
  );
  const vehicleSearchStatus =
    !API_BASE_URL && origin && destination && quote && !bookingState.requestId
      ? "failed"
      : activeVehicleSearch?.status ??
        (origin && destination && quote && !bookingState.requestId
          ? "loading"
          : "idle");
  const vehicleOptions = activeVehicleSearch?.options ?? [];
  const selectedVehicleId =
    selectedVehicle && selectedVehicle.quoteId === quoteId
      ? selectedVehicle.id
      : null;
  const headerWidth = Math.min(windowWidth, 640);

  useFocusEffect(
    useCallback(() => {
    let active = true;
    const shouldResetServiceMode = resetServiceModeOnFocus.current;
    resetServiceModeOnFocus.current = false;
    if (shouldResetServiceMode && !bookingState.requestId) {
      setMode("ride");
      setSelectedFilter("start");
      dispatch(setService("taxi"));
      router.setParams({ service: "" });
    }
    void Promise.all([getSavedPlaces(), getRecentPlaces()])
      .then(([places, recent]) => {
        if (!active) return;
        setSavedPlaces(places);
        setRecentPlaces(recent);
      })
      .catch((cause: unknown) => {
        console.error("Could not load saved and recent places on Home.", cause);
      });
    return () => {
      active = false;
    };
    }, [bookingState.requestId, dispatch, router]),
  );

  const chooseMode = (
    nextMode: "ride" | "express" | "cargo",
  ) => {
    router.setParams({ service: "" });
    setMode(nextMode);
    if (nextMode === "ride") {
      setSelectedFilter("start");
      dispatch(setService("taxi"));
    } else if (nextMode === "express") {
      setSelectedFilter("moped");
      dispatch(setService("moped"));
    } else {
      setSelectedFilter("cargo");
      dispatch(setService("cargo"));
    }
  };

  const openService = (nextMode: HomeServiceTile) => {
    selectionHaptic();
    resetServiceModeOnFocus.current = true;
    if (nextMode === "ride") {
      chooseMode("ride");
      router.push({
        pathname: "/ride-selection",
        params: { target: origin ? "destination" : "origin" },
      });
    } else if (nextMode === "meals") {
      router.push("/services/meals-hub");
    } else if (nextMode === "markets") {
      router.push("/services/retail");
    } else if (nextMode === "express") {
      chooseMode("express");
      router.push("/delivery");
    } else {
      chooseMode("cargo");
      router.push("/cargo");
    }
  };

  useEffect(() => {
    if (routeFilter) dispatch(setService(serviceTypeForFilter(routeFilter)));
  }, [dispatch, routeFilter]);

  useEffect(() => {
    if (
      activeMode === "ride" ||
      !API_BASE_URL ||
      !origin ||
      !destination ||
      !quoteId ||
      bookingState.requestId
    ) {
      return;
    }
    const controller = new AbortController();
    void requestAvailableVehicles({
      service,
      origin,
      destination,
      quoteId,
      signal: controller.signal,
    })
      .then((options) => {
        if (controller.signal.aborted) return;
        setVehicleSearchResult({ quoteId, status: "ready", options });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Vehicle search failed.", cause);
        setVehicleSearchResult({ quoteId, status: "failed", options: [] });
      });
    return () => controller.abort();
  }, [activeMode, bookingState.requestId, destination, origin, quoteId, service]);

  const setCurrentLocationAsPickup = async () => {
    const location = await getCurrentLocation();
    if (!location) return;
    let description = t("home.currentLocationLabel");
    try {
      description = (await reverseGeocode(location, language)).description;
    } catch (cause) {
      console.warn("Could not resolve the current location to a street address.", cause);
    }
    dispatch(setOrigin({ location, description }));
  };

  const chooseSavedPlace = (place: SavedPlace) => {
    selectionHaptic();
    if (origin) dispatch(setDestination(place.place));
    else dispatch(setOrigin(place.place));
  };

  const suggestionPlaces = (() => {
    const suggested = new Map<
      string,
      {
        id: string;
        label: string;
        place: SavedPlace["place"];
        count: number;
        source: "recent" | "trip";
      }
    >();
    for (const recent of recentPlaces) {
      if (suggested.has(recent.id)) continue;
      suggested.set(recent.id, {
        ...recent,
        count: 0,
        source: "recent",
      });
    }
    for (const trip of tripHistory) {
      const key = `${trip.destination.location.lat.toFixed(5)},${trip.destination.location.lng.toFixed(5)}`;
      const existing = suggested.get(key);
      suggested.set(key, {
        id: key,
        label: existing?.label ?? trip.destination.description.split(" · ")[0],
        place: trip.destination,
        count: (existing?.count ?? 0) + 1,
        source: existing?.source === "recent" ? "recent" : "trip",
      });
    }
    const all = [...suggested.values()];
    const selected = new Map<string, (typeof all)[number]>();
    const append = (entries: typeof all) => {
      for (const entry of entries) {
        if (selected.size >= 8) return;
        selected.set(entry.id, entry);
      }
    };
    append(
      all
        .filter((entry) => entry.count > 1)
        .sort((left, right) => right.count - left.count)
        .slice(0, 6),
    );
    append(all);
    return [...selected.values()].filter(
      (entry) => !dismissedSuggestions.has(entry.id),
    );
  })();

  const smartPicks = buildPredictivePicks({
    recentPlaces,
    savedPlaces,
    tripHistory,
  });

  const canBook =
    isValidBookingPlace(origin) &&
    isValidBookingPlace(destination) &&
    Boolean(quote) &&
    quoteStatus === "ready" &&
    !bookingState.requestId &&
    !booking.isSubmitting;
  const fare = quote
    ? new Intl.NumberFormat("hy-AM", {
        style: "currency",
        currency: "AMD",
        maximumFractionDigits: 0,
      }).format(quote.fareAmd)
    : null;
  const busyMessage =
    bookingState.requestStatus && bookingState.requestId
    ? t(statusKey(bookingState.requestStatus, service))
      : null;
  const routeErrorMessage =
    quoteError
    ? t("home.routeError")
      : null;
  const bookingErrorMessage = bookingState.bookingError
    ? t("home.requestError")
    : null;

  const selectFilter = (filter: ServiceFilter) => {
    router.setParams({ service: "" });
    setSelectedFilter(filter);
    dispatch(setService(serviceTypeForFilter(filter)));
  };

  const retryRoute = async () => {
    if (!origin || !destination) return;
    const controller = new AbortController();
    dispatch(quoteStarted());
    try {
      dispatch(
        quoteSucceeded(
          await requestRouteQuote(service, origin, destination, controller.signal),
        ),
      );
    } catch (cause) {
      console.error("Route quote retry failed.", cause);
      dispatch(
        quoteFailed(
          cause instanceof Error ? cause.message : "Route calculation failed.",
        ),
      );
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style="auto" />
        <View
          style={[
            styles.mapHeader,
            {
              width: "100%",
              maxWidth: headerWidth,
              alignSelf: "center",
            },
          ]}
        >
            <View style={styles.brandPill}>
              <HeaderLogo />
            </View>
            <TouchableOpacity
              accessibilityLabel={t("home.profile")}
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                router.push("/profile");
              }}
              style={styles.profileButton}
            >
              <Ionicons
                name="person-circle-outline"
                size={27}
                color={Theme.colors.text}
              />
            </TouchableOpacity>
        </View>

      <ScrollView
        contentContainerStyle={[styles.homeContent, { paddingBottom: insets.bottom + 110 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <CampaignBanner audience="CLIENT" />
        {bookingState.completedRequestId ? (
          <View style={styles.ratingBanner}>
            <Ionicons name="star" size={16} color="#F59E0B" />
            <Text style={styles.ratingBannerText} numberOfLines={1}>
              {t("rating.bannerTitle")}
            </Text>
            <TouchableOpacity
              accessibilityLabel={t("rating.later")}
              accessibilityRole="button"
              onPress={() => dispatch(dismissCompletedRideRating())}
              hitSlop={8}
            >
              <Ionicons name="close" size={16} color={Theme.colors.muted} />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: "/rate",
                  params: { orderId: bookingState.completedRequestId },
                })
              }
              style={styles.ratingBannerCta}
            >
              <Text style={styles.ratingBannerCtaText}>{t("rating.rateNow")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {activeOrders.length > 0 ? (
          <ActiveOrdersStack orders={activeOrders} />
        ) : null}
        <View style={styles.sheetHeading}>
          <Text style={styles.sheetTitle}>{t("home.whereTo")}</Text>
        </View>
        <View style={styles.searchPanel}>
          <TouchableOpacity
            accessibilityLabel={t("home.searchLocations")}
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/ride-selection",
                params: { target: origin ? "destination" : "origin" },
              })
            }
            style={[styles.homeSearchButton, styles.searchAction]}
          >
            <Ionicons name="search-outline" size={20} color={Theme.colors.muted} />
            <Text numberOfLines={1} style={styles.homeSearchText}>
              {origin && destination
                ? destination.description
                : origin?.description ?? t("home.whereTo")}
            </Text>
            <Ionicons name="arrow-forward" size={18} color={Theme.colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityLabel={t("home.searchLocations")}
            accessibilityRole="button"
            onPress={() => router.push("/search")}
            style={[styles.homeSearchButton, styles.searchAction, { marginTop: 10 }]}
          >
            <Ionicons name="fast-food-outline" size={18} color={Theme.colors.blue} />
            <Text numberOfLines={1} style={[styles.homeSearchText, { color: Theme.colors.muted }]}>
              {t("food.searchPlaceholder")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityLabel={t("home.currentLocation")}
            accessibilityRole="button"
            disabled={locating || Boolean(bookingState.requestId)}
            onPress={() => void setCurrentLocationAsPickup()}
            style={styles.currentLocationButton}
          >
            {locating ? (
              <ActivityIndicator color={Theme.colors.blue} size="small" />
            ) : (
              <Ionicons name="navigate-outline" size={19} color={Theme.colors.blue} />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.servicesSection}>
          <Text style={styles.sectionTitle}>{t("home.exploreServices")}</Text>
          <View style={styles.serviceGrid}>
            {serviceTiles.map((tile) => {
              const active =
                tile.id === "ride"
                  ? activeMode === "ride"
                  : tile.id === "express"
                    ? activeMode === "express"
                    : tile.id === "freight" && activeMode === "cargo";
              return (
                <TouchableOpacity
                  key={tile.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => openService(tile.id)}
                  style={[
                    styles.serviceTile,
                    {
                      width:
                        tile.id === "ride"
                          ? (windowWidth - 46) / 2 + 5
                          : tile.id === "express"
                            ? (windowWidth - 46) / 2 - 5
                            : (windowWidth - 46) / 2,
                    },
                    active && styles.serviceTileActive,
                    tile.id === "ride" && styles.serviceTileRide,
                    tile.id === "express" && styles.serviceTileExpress,
                    tile.id === "meals" && styles.serviceTileMeals,
                    tile.id === "markets" && styles.serviceTileMarkets,
                    tile.id === "freight" && styles.serviceTileFreight,
                  ]}
                >
                  <LinearGradient
                    colors={
                      darkMode
                        ? darkServiceTilePalettes[tile.id]
                        : serviceTilePalettes[tile.id]
                    }
                    pointerEvents="none"
                    style={styles.serviceTileGradient}
                  />
                  <View style={styles.serviceTileCopy}>
                    <Text style={styles.serviceTileTitle}>
                      {t(tile.titleKey)}
                    </Text>
                  </View>
                  {tile.id === "ride" ? (
                    <RideVehicleArtwork type="start" transparent photorealistic style={styles.serviceTileImage} />
                  ) : tile.id === "express" ? (
                    <DeliveryVehicleArtwork type="moped" transparent photorealistic style={styles.serviceTileImage} />
                  ) : tile.id === "meals" ? (
                    <FoodCategoryArtwork category="pizza" transparent photorealistic style={styles.serviceTileImage} />
                  ) : tile.id === "markets" ? (
                    <Image
                      accessible
                      accessibilityLabel="Shop, pharmacy and beauty essentials"
                      source={require("@/assets/food/beauty-shopping.png")}
                      resizeMode="contain"
                      style={styles.serviceTileImage}
                    />
                  ) : (
                    <DeliveryVehicleArtwork type="cargo" transparent photorealistic style={styles.serviceTileImage} />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {smartPicks.length > 0 ? (
          <View style={styles.suggestionsSection}>
            <Text style={styles.suggestionsTitle}>Smart picks for you</Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.suggestionsRow}
              showsHorizontalScrollIndicator={false}
            >
              {smartPicks.map((pick) => (
                <TouchableOpacity
                  key={pick.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${pick.title}: ${pick.subtitle}`}
                  onPress={() => {
                    selectionHaptic();
                    if (pick.kind === "place") {
                      chooseSavedPlace({
                        id: pick.id,
                        label: pick.title,
                        place: pick.place,
                      });
                    } else {
                      openService(pick.service);
                    }
                  }}
                  style={styles.suggestionCard}
                >
                  <View style={styles.suggestionIcon}>
                    <Ionicons
                      name={
                        pick.kind === "place"
                          ? pick.icon === "home"
                            ? "home-outline"
                            : pick.icon === "briefcase"
                              ? "briefcase-outline"
                              : "location-outline"
                          : pick.icon === "fast-food"
                            ? "fast-food-outline"
                            : pick.icon === "basket"
                              ? "basket-outline"
                              : pick.icon === "bicycle"
                                ? "bicycle-outline"
                                : pick.icon === "cube"
                                  ? "cube-outline"
                                  : "car-outline"
                      }
                      size={20}
                      color={Theme.colors.text}
                    />
                  </View>
                  <View style={styles.suggestionCopy}>
                    <Text numberOfLines={1} style={styles.suggestionText}>
                      {pick.title}
                    </Text>
                    <Text numberOfLines={1} style={styles.suggestionAddress}>
                      {pick.subtitle}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {suggestionPlaces.length > 0 ? (
          <View style={styles.suggestionsSection}>
            <Text style={styles.suggestionsTitle}>{t("home.suggestions")}</Text>
            <ScrollView
              horizontal
              contentContainerStyle={styles.suggestionsRow}
              showsHorizontalScrollIndicator={false}
            >
            {suggestionPlaces.map((suggestion) => (
              <View key={suggestion.id} style={styles.suggestionCard}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`${suggestion.label}: ${suggestion.place.description}`}
                  onPress={() => {
                    chooseSavedPlace({
                      id: suggestion.id,
                      label: suggestion.label,
                      place: suggestion.place,
                    });
                  }}
                  style={styles.suggestionMain}
                >
                <View style={styles.suggestionIcon}>
                  <Ionicons
                    name={
                      suggestion.source === "trip" && suggestion.count > 1
                        ? "trending-up-outline"
                        : "time-outline"
                    }
                    size={20}
                    color={Theme.colors.text}
                  />
                </View>
                <View style={styles.suggestionCopy}>
                  <Text numberOfLines={1} style={styles.suggestionText}>
                    {suggestion.label}
                  </Text>
                  <Text numberOfLines={1} style={styles.suggestionAddress}>
                    {suggestion.place.description}
                  </Text>
                </View>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Dismiss ${suggestion.label} suggestion`}
                  hitSlop={8}
                  onPress={() =>
                    setDismissedSuggestions((current) => {
                      const next = new Set(current);
                      next.add(suggestion.id);
                      return next;
                    })
                  }
                  style={styles.suggestionDismiss}
                >
                  <Ionicons name="close" size={16} color={Theme.colors.muted} />
                </TouchableOpacity>
              </View>
            ))}
            </ScrollView>
          </View>
        ) : null}
        {savedPlaces.length > 0 ? (
          <View style={styles.savedPlacesSection}>
            <Text style={styles.sectionTitle}>{t("home.savedPlaces")}</Text>
            {savedPlaces.map((place) => (
              <TouchableOpacity
                key={place.id}
                accessibilityRole="button"
                accessibilityLabel={`${place.label}: ${place.place.description}`}
                onPress={() => chooseSavedPlace(place)}
                style={styles.savedPlaceCard}
              >
                <View style={styles.savedPlaceIcon}>
                  <Ionicons
                    name={
                      place.label.toLowerCase() === "home"
                        ? "home-outline"
                        : place.label.toLowerCase() === "work"
                          ? "briefcase-outline"
                          : "location-outline"
                    }
                    size={19}
                    color={Theme.colors.text}
                  />
                </View>
                <View style={styles.savedPlaceCopy}>
                  <Text numberOfLines={1} style={styles.savedPlaceTitle}>
                    {place.label}
                  </Text>
                  <Text numberOfLines={1} style={styles.savedPlaceAddress}>
                    {place.place.description}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={Theme.colors.muted} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {locationError ? (
          <Text accessibilityRole="alert" style={styles.subtleMessage}>
            {t("home.locationOff")}
          </Text>
        ) : null}
        {origin && destination ? (
          <>
            {activeMode !== "ride" ? (
              <ServicePicker
                category={activeMode}
                selected={activeFilter}
                disabled={Boolean(bookingState.requestId)}
                onSelect={selectFilter}
              />
            ) : null}

            {quoteStatus === "loading" ? (
              <View style={styles.fareCard}>
                <ActivityIndicator color={Theme.colors.amber} size="small" />
                <Text style={styles.fareStatus}>{t("home.calculating")}</Text>
              </View>
            ) : quote ? (
              <View style={styles.fareCard}>
                <View style={styles.fareCopy}>
                  <Text style={styles.fareLabel}>
                    {quote.estimatedFare
                      ? t("home.estimatedFare")
                      : t("home.liveEstimate")}
                  </Text>
                  <Text style={styles.fareMeta}>
                    {(quote.distanceMeters / 1000).toFixed(1)} km ·{" "}
                    {Math.max(1, Math.ceil(quote.durationSeconds / 60))} min
                    {quote.trafficDelaySeconds === undefined
                      ? ""
                      : ` · ${t("booking.trafficDelay")} +${Math.ceil(quote.trafficDelaySeconds / 60)} min`}
                    {quote.surgeMultiplier === undefined
                      ? ""
                      : ` · ${t("booking.surge")} ×${quote.surgeMultiplier.toFixed(2)}`}
                  </Text>
                  {quote.welcomeDiscountAmd ? (
                    <Text style={styles.fareMeta}>
                      {t("promo.welcomeDiscount")} · −
                      {new Intl.NumberFormat("hy-AM", {
                        style: "currency",
                        currency: "AMD",
                        maximumFractionDigits: 0,
                      }).format(quote.welcomeDiscountAmd)}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.fareAmount}>{fare}</Text>
              </View>
            ) : (
              <View style={styles.fareCard}>
                <View style={styles.fareCopy}>
                  <Text style={styles.fareLabel}>{t("home.fareAmd")}</Text>
                  <Text style={styles.fareMeta}>
                    {t("home.pickupDropoff")}
                  </Text>
                </View>
                <Ionicons
                  name="arrow-forward"
                  size={18}
                  color={Theme.colors.muted}
                />
              </View>
            )}

            {activeMode !== "ride" && vehicleSearchStatus === "loading" ? (
              <View style={styles.vehicleSearchState}>
                <ActivityIndicator color={Theme.colors.amber} size="small" />
                <Text style={styles.vehicleSearchText}>
                  {t("home.loadingDrivers")}
                </Text>
              </View>
            ) : null}
            {activeMode !== "ride" && vehicleSearchStatus === "failed" ? (
              <Text accessibilityRole="alert" style={styles.subtleMessage}>
                {t(API_BASE_URL
                  ? "home.vehicleSearchFailed"
                  : "home.dispatchUnavailable")}
              </Text>
            ) : null}
            {activeMode !== "ride" &&
            quoteStatus === "ready" &&
            vehicleSearchStatus === "ready" &&
            vehicleOptions.length ? (
              <View style={styles.vehicleFeed}>
                <Text style={styles.vehicleFeedTitle}>{t("home.liveFleet")}</Text>
                <ScrollView
                  horizontal
                  contentContainerStyle={styles.vehicleCarousel}
                  nestedScrollEnabled
                  showsHorizontalScrollIndicator={false}
                >
                  {vehicleOptions.map((option) => (
                    <VehicleOptionCard
                      key={option.id}
                      option={option}
                      service={service}
                      selected={selectedVehicleId === option.id}
                      disabled={!canBook}
                      compact
                      onSelect={() =>
                        setSelectedVehicle(
                          quote
                            ? { quoteId: quote.id, id: option.id }
                            : null,
                        )
                      }
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {activeMode !== "ride" &&
            quoteStatus === "ready" &&
            vehicleSearchStatus === "ready" &&
            vehicleOptions.length === 0 &&
            origin &&
            destination ? (
              <View style={styles.noVehicles}>
                <MobilityArtwork
                  type={activeMode === "express" ? "moped" : activeMode === "cargo" ? "cargo" : "taxi"}
                  size={52}
                />
                <Text style={styles.noVehiclesText}>
                  {t("home.noVehicles")}
                </Text>
              </View>
            ) : null}

            {routeErrorMessage ? (
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!origin || !destination || quoteStatus === "loading"}
                onPress={() => void retryRoute()}
                style={styles.routeError}
              >
                <Text accessibilityRole="alert" style={styles.subtleMessage}>
                  {routeErrorMessage} {t("home.retry")}
                </Text>
              </TouchableOpacity>
            ) : null}
            {bookingErrorMessage ? (
              <Text accessibilityRole="alert" style={styles.subtleMessage}>
                {bookingErrorMessage}
              </Text>
            ) : null}
            {busyMessage ? (
              <View style={styles.activeBooking}>
                <View style={styles.activeDot} />
                <Text style={styles.activeBookingText}>{busyMessage}</Text>
              </View>
            ) : null}
            {bookingState.requestStatus === "matching" ||
            bookingState.requestStatus === "driver_assigned" ||
            bookingState.requestStatus === "en_route" ? (
              <DriverStatusCard
                driver={bookingState.driver}
                rematching={bookingState.rematchGeneration > 0}
              />
            ) : null}
            <TouchableOpacity
              accessibilityRole="button"
              disabled={
                bookingState.requestId
                  ? false
                  : activeMode === "ride"
                    ? !(origin && destination && quote && quoteStatus === "ready")
                    : !canBook
              }
              onPress={
                bookingState.requestId
                  ? () => void booking.cancel()
                  : activeMode === "ride"
                    ? () => {
                        selectionHaptic();
                        router.push({
                          pathname: "/ride-selection",
                          params: { target: "destination" },
                        });
                      }
                  : () => {
                      selectionHaptic();
                      void booking.book(selectedVehicleId ?? undefined);
                    }
              }
              style={[
                styles.primaryButton,
                !canBook &&
                  !bookingState.requestId &&
                  styles.primaryButtonDisabled,
              ]}
            >
              <MetallicFrame radius={28} />
              {booking.isSubmitting ? (
                <ActivityIndicator color={Theme.colors.text} />
              ) : (
                <>
                  <Text style={styles.primaryButtonText}>
                    {bookingState.requestId
                      ? t("home.cancelRequest")
                      : activeMode === "ride"
                          ? t("service.chooseRide")
                        : activeMode === "express"
                          ? t("home.confirmExpress")
                          : t("home.requestCargo")}
                  </Text>
                  <Ionicons
                    name={bookingState.requestId ? "close" : "arrow-forward"}
                    size={18}
                    color={Theme.colors.text}
                  />
                </>
              )}
            </TouchableOpacity>
          </>
        ) : null}
      </ScrollView>
      <PostRideSupportCard trips={tripHistory} />
      <TouchableOpacity
        accessibilityLabel={t("home.assistant")}
        accessibilityRole="button"
        activeOpacity={0.82}
        onPress={() => {
          selectionHaptic();
          assistantResult.current = null;
          setAssistantSessionKey((key) => key + 1);
          setAssistantVisible(true);
        }}
        style={[styles.assistantFab, { bottom: insets.bottom + 18 }]}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color="#FFFFFF" />
        <View style={styles.assistantSparkle}>
          <Ionicons name="chatbubble-ellipses-outline" size={11} color="#FFFFFF" />
        </View>
      </TouchableOpacity>
      <AIAssistantSheet
        key={assistantSessionKey}
        visible={assistantVisible}
        initialLanguage={language}
        location={destination?.location ?? origin?.location}
        onClose={() => setAssistantVisible(false)}
        onStageItems={async (result) => {
          assistantResult.current = result;
        }}
        onProceedToCheckout={() => {
          const result = assistantResult.current;
          if (!result) return;
          setAssistantVisible(false);
          router.push({
            pathname: "/services/food",
            params: { assistantResult: JSON.stringify(result) },
          });
        }}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  ratingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: Theme.colors.surface,
    ...Theme.card,
  },
  ratingBannerText: {
    flex: 1,
    color: Theme.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  ratingBannerCta: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: Theme.colors.blue,
  },
  ratingBannerCtaText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  homeContent: { paddingHorizontal: 18, paddingBottom: 36, gap: 12 },
  assistantFab: {
    position: "absolute",
    right: 20,
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: "#1E40AF",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 7,
  },
  assistantSparkle: {
    position: "absolute",
    top: 9,
    right: 9,
    width: 17,
    height: 17,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: Theme.colors.blue,
  },
  mapHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 8,
  },
  brandPill: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
    shadowOpacity: 0.04,
    elevation: 2,
  },
  profileButton: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  searchPanel: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  homeSearchButton: {
    flex: 1,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  searchAction: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
  },
  homeSearchText: {
    flex: 1,
    color: Theme.colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  currentLocationButton: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  sheetHeading: {
    marginTop: 8,
    marginBottom: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  sheetTitle: {
    color: Theme.colors.text,
    fontSize: 25,
    fontWeight: "800",
    marginTop: 2,
  },
  servicesSection: { gap: 9, marginBottom: 2 },
  sectionTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  savedPlacesSection: { gap: 8, marginTop: 4 },
  savedPlaceCard: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  savedPlaceIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: Theme.colors.soft,
  },
  savedPlaceCopy: { flex: 1 },
  savedPlaceTitle: { color: Theme.colors.text, fontSize: 12, fontWeight: "700" },
  savedPlaceAddress: { marginTop: 3, color: Theme.colors.muted, fontSize: 10 },
  serviceGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  serviceTile: {
    position: "relative",
    overflow: "hidden",
    minHeight: 142,
    justifyContent: "flex-start",
    paddingLeft: 12,
    paddingRight: 8,
    paddingTop: 12,
    borderRadius: 24,
    borderCurve: "continuous",
    borderWidth: 0,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
    shadowOpacity: 0.11,
    shadowRadius: 18,
    elevation: 4,
  },
  serviceTileGradient: {
    ...StyleSheet.absoluteFill,
    borderRadius: 24,
  },
  serviceTileRide: { borderBottomWidth: 3, borderBottomColor: "#2563EB" },
  serviceTileExpress: { borderBottomWidth: 3, borderBottomColor: "#0F9F8F" },
  serviceTileMeals: { borderBottomWidth: 3, borderBottomColor: "#EA580C" },
  serviceTileMarkets: { borderBottomWidth: 3, borderBottomColor: "#7C3AED" },
  serviceTileFreight: { borderBottomWidth: 3, borderBottomColor: "#CA8A04" },
  serviceTileActive: {
    borderWidth: 0,
    backgroundColor: "transparent",
  },
  serviceTileCopy: { width: "76%", gap: 4, zIndex: 1 },
  serviceTileTitle: {
    flexShrink: 1,
    color: Theme.colors.text,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
  },
  serviceTileImage: {
    position: "absolute",
    right: 1,
    bottom: 2,
    width: 94,
    height: 76,
    overflow: "hidden",
  },
  suggestionsSection: { gap: 8, marginBottom: 6 },
  suggestionsTitle: { color: Theme.colors.text, fontSize: 16, fontWeight: "800" },
  suggestionsRow: {
    flexGrow: 1,
    gap: 7,
    paddingVertical: 2,
    paddingRight: 2,
  },
  suggestionCard: {
    width: 224,
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    position: "relative",
    paddingRight: 34,
    borderRadius: 15,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  suggestionMain: {
    flex: 1,
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
  },
  suggestionDismiss: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.soft,
  },
  suggestionIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: Theme.colors.blueSoft,
  },
  suggestionCopy: { flex: 1, gap: 4 },
  suggestionText: {
    color: Theme.colors.text,
    fontSize: 11,
    fontWeight: "700",
  },
  suggestionAddress: { color: Theme.colors.muted, fontSize: 9 },
  fareCard: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 10,
    borderRadius: 22,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  fareCopy: { flex: 1 },
  fareLabel: {
    color: Theme.colors.muted,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  fareMeta: { color: Theme.colors.muted, fontSize: 11, marginTop: 4 },
  fareStatus: { flex: 1, color: Theme.colors.muted, fontSize: 12 },
  fareAmount: { color: Theme.colors.text, fontSize: 20, fontWeight: "800" },
  subtleMessage: {
    color: Theme.colors.muted,
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 8,
  },
  activeBooking: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Theme.colors.success,
  },
  activeBookingText: {
    color: Theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  vehicleSearchState: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
  },
  vehicleSearchText: {
    color: Theme.colors.muted,
    fontSize: 11,
    fontWeight: "600",
  },
  vehicleFeed: { gap: 9, marginBottom: 12 },
  vehicleCarousel: { gap: 10, paddingVertical: 4, paddingRight: 4 },
  vehicleFeedTitle: {
    color: Theme.colors.text,
    fontSize: 14,
    fontWeight: "800",
  },
  noVehicles: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    padding: 13,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  noVehiclesImage: { width: 50, height: 50 },
  noVehiclesText: {
    flex: 1,
    color: Theme.colors.muted,
    fontSize: 11,
    lineHeight: 16,
  },
  primaryButton: {
    position: "relative",
    overflow: "hidden",
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginTop: 2,
    borderRadius: 28,
    backgroundColor: Theme.colors.amberLight,
    borderWidth: 0,
    borderColor: "transparent",
  },
  primaryButtonDisabled: { backgroundColor: Theme.colors.border },
  primaryButtonText: {
    color: Theme.colors.text,
    fontSize: 13,
    fontWeight: "900",
  },
  routeError: {
    padding: 9,
    borderRadius: 12,
    backgroundColor: Theme.colors.white,
  },
});

export default HomeScreen;
