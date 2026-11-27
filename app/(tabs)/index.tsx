import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { Animated, Easing, Image, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSplashEntrance } from "@/components/ui/useSplashEntrance";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { HeaderLogo } from "@/components/HeaderLogo";
import { CampaignBanner } from "@/components/CampaignBanner";
import { ActiveOrdersStack } from "@/components/ActiveOrdersStack";
import { getCustomerOrders, isActiveCustomerOrder, type CustomerOrderSummary } from "@/services/vonixApi";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { getRecentPlaces, type RecentPlace } from "@/services/recentPlaces";
import type { AppDispatch } from "@/store/store";
import { dismissCompletedRideRating, selectBooking, selectDestination, selectOrigin, selectTripHistory, setDestination, setOrigin } from "@/store/vonixSlices";
import { PostRideSupportCard } from "@/components/PostRideSupportCard";
const HomeScreen = () => {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const tripHistory = useSelector(selectTripHistory);
  const bookingState = useSelector(selectBooking);
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>([]);
  const [dismissedRecentPlaces, setDismissedRecentPlaces] = useState<Set<string>>(
    () => new Set(),
  );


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

  useFocusEffect(
    useCallback(() => {
    let active = true;
    void getRecentPlaces()
      .then((recent) => {
        if (!active) return;
        setRecentPlaces(recent);
      })
      .catch((cause: unknown) => {
        console.error("Could not load saved and recent places on Home.", cause);
      });
    return () => {
      active = false;
    };
    }, []),
  );

  const openService = (nextMode: "ride" | "meals" | "markets" | "express" | "freight") => {
    selectionHaptic();
    if (nextMode === "ride") {
      router.push({ pathname: "/ride-selection", params: { target: "origin" } });
    } else if (nextMode === "meals") {
      router.push("/services/meals-hub");
    } else if (nextMode === "markets") {
      router.push("/services/retail");
    } else if (nextMode === "express") {
      router.push("/delivery");
    } else {
      router.push("/cargo");
    }
  };

  const recentVisible = recentPlaces.filter((place) => !dismissedRecentPlaces.has(place.id));

  const splashHidden = useSplashEntrance();
  const [entrance] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!splashHidden) return;
    const animation = Animated.timing(entrance, {
      toValue: 1,
      duration: 500,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [entrance, splashHidden]);
  const enterSection = () => ({
    opacity: entrance.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }),
    transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0], extrapolate: "clamp" }) }],
  });
  const tileEntrance = (index: number) => {
    const start = 0.2 + index * 0.12;
    const end = Math.min(1, start + 0.4);
    return {
      opacity: entrance.interpolate({ inputRange: [0, start, end], outputRange: [0, 0, 1], extrapolate: "clamp" }),
      transform: [{ translateY: entrance.interpolate({ inputRange: [0, start, end], outputRange: [12, 12, 0], extrapolate: "clamp" }) }],
    };
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <ScrollView
        contentContainerStyle={styles.homeContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {activeOrders.length > 0 ? <ActiveOrdersStack orders={activeOrders} /> : null}
        <Animated.View style={[styles.topRow, enterSection()]}>
          <HeaderLogo />
          <IconButton
            accessibilityLabel={t("home.profile")}
            icon="person-circle-outline"
            tone="ghost"
            iconSize={27}
            onPress={() => router.push("/profile")}
          />
        </Animated.View>
        <TouchableOpacity
          accessibilityLabel={origin?.description ?? "Erebuni, Yerevan"}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/location-picker", params: { target: "origin" } })}
          style={styles.locationPill}
        >
          <Ionicons name="location-outline" size={17} color={tokens.colors.blue} />
          <Text numberOfLines={1} style={styles.locationText}>{origin?.description ?? "Erebuni, Yerevan"}</Text>
          <Ionicons name="chevron-down" size={14} color={tokens.colors.muted} />
        </TouchableOpacity>
        <Animated.View style={[styles.searchRow, enterSection()]}>
          <SearchBar
            accessibilityLabel={t("home.searchLocations")}
            editable={false}
            onPress={() => router.push({ pathname: "/ride-selection", params: { target: origin ? "destination" : "origin" } })}
            placeholder={t("home.whereTo")}
            value={origin && destination ? destination.description : ""}
            style={styles.destinationSearch}
          />
          <TouchableOpacity
            accessibilityLabel="Schedule ride"
            accessibilityRole="button"
            onPress={() => router.push("/reserve")}
            style={styles.schedulePill}
          >
            <Text style={styles.scheduleText}>Now</Text>
            <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
          </TouchableOpacity>
        </Animated.View>
        {bookingState.completedRequestId ? (
          <View style={styles.ratingBanner}>
            <Ionicons name="star" size={16} color={tokens.colors.warning} />
            <Text style={styles.ratingBannerText} numberOfLines={1}>{t("rating.bannerTitle")}</Text>
            <TouchableOpacity accessibilityLabel={t("rating.later")} accessibilityRole="button" onPress={() => dispatch(dismissCompletedRideRating())} hitSlop={8}>
              <Ionicons name="close" size={16} color={tokens.colors.muted} />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => router.push({ pathname: "/rate", params: { orderId: bookingState.completedRequestId } })} style={styles.ratingBannerCta}>
              <Text style={styles.ratingBannerCtaText}>{t("rating.rateNow")}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        <View style={styles.servicesSection}>
          <Text style={styles.sectionTitle}>Explore services</Text>
          <View style={styles.largeTileRow}>
            <Animated.View style={[styles.serviceTile, styles.largeTile, tileEntrance(0)]}>
              <TouchableOpacity accessibilityRole="button" onPress={() => openService("ride")} style={styles.tileTouch}>
                <Text style={styles.serviceTileTitle}>Rides</Text>
                <Text style={styles.tileSubtitle}>Fast pickup</Text>
                <Image source={require("@/assets/3d/ride_start.png")} resizeMode="contain" style={styles.largeTileImage} />
              </TouchableOpacity>
            </Animated.View>
            <Animated.View style={[styles.serviceTile, styles.largeTile, tileEntrance(1)]}>
              <TouchableOpacity accessibilityRole="button" onPress={() => openService("meals")} style={styles.tileTouch}>
                <Text style={styles.serviceTileTitle}>Meals</Text>
                <Text style={styles.tileSubtitle}>Restaurants</Text>
                <Image source={require("@/assets/images/resturent.png")} resizeMode="contain" style={styles.largeTileImage} />
              </TouchableOpacity>
            </Animated.View>
          </View>
          <View style={styles.smallTileRow}>
            <Animated.View style={[styles.serviceTile, styles.smallTile, tileEntrance(2)]}>
              <TouchableOpacity accessibilityRole="button" onPress={() => openService("markets")} style={styles.tileTouch}>
                <Text numberOfLines={1} style={styles.serviceTileTitle}>Markets</Text>
                <Image source={require("@/assets/images/shop.png")} resizeMode="contain" style={styles.smallTileImage} />
              </TouchableOpacity>
            </Animated.View>
            <Animated.View style={[styles.serviceTile, styles.smallTile, tileEntrance(3)]}>
              <TouchableOpacity accessibilityRole="button" onPress={() => router.push("/services/pharmacy" as never)} style={styles.tileTouch}>
                <Text numberOfLines={1} style={styles.serviceTileTitle}>Pharmacy</Text>
                <Image source={require("@/assets/images/pharmacy.jpeg")} resizeMode="contain" style={styles.smallTileImage} />
              </TouchableOpacity>
            </Animated.View>
            <Animated.View style={[styles.serviceTile, styles.smallTile, tileEntrance(4)]}>
              <TouchableOpacity accessibilityRole="button" onPress={() => openService("express")} style={styles.tileTouch}>
                <Text numberOfLines={1} style={styles.serviceTileTitle}>Express</Text>
                <Image source={require("@/assets/images/moped.webp")} resizeMode="contain" style={styles.smallTileImage} />
              </TouchableOpacity>
            </Animated.View>
          </View>
          <Animated.View style={[styles.serviceTile, styles.cargoTile, tileEntrance(5)]}>
            <TouchableOpacity accessibilityRole="button" onPress={() => openService("freight")} style={styles.cargoTouch}>
              <View style={styles.cargoCopy}>
                <Text style={styles.serviceTileTitle}>Freight & Cargo</Text>
                <Text style={styles.tileSubtitle}>Vans & trucks across Armenia</Text>
              </View>
              <Image source={require("@/assets/3d/cargo_xl_van.png")} resizeMode="contain" style={styles.cargoImage} />
            </TouchableOpacity>
          </Animated.View>
        </View>
        <CampaignBanner audience="CLIENT" />
        {recentVisible.length > 0 ? (
          <View style={styles.recentSection}>
            <Text style={styles.sectionTitle}>Recent</Text>
            {recentVisible.map((place, index) => (
              <View key={place.id}>
                <View style={styles.recentRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => {
                      selectionHaptic();
                      if (origin) dispatch(setDestination(place.place));
                      else dispatch(setOrigin(place.place));
                    }}
                    style={styles.recentPlaceAction}
                  >
                    <Ionicons name="time-outline" size={20} color={tokens.colors.textMuted} />
                    <View style={styles.recentCopy}>
                      <Text numberOfLines={1} style={styles.recentName}>{place.label}</Text>
                      <Text numberOfLines={1} style={styles.recentSubtitle}>{place.place.description}</Text>
                    </View>
                  </TouchableOpacity>
                  <IconButton
                    accessibilityLabel={`Dismiss ${place.label}`}
                    icon="close"
                    tone="ghost"
                    iconSize={17}
                    onPress={() => setDismissedRecentPlaces((current) => new Set(current).add(place.id))}
                  />
                </View>
                {index < recentVisible.length - 1 ? <View style={styles.recentDivider} /> : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
      <PostRideSupportCard trips={tripHistory} />
    </SafeAreaView>
  );
};

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  homeContent: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    gap: tokens.spacing.md,
    paddingBottom: 100,
  },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  locationPill: {
    minHeight: 40,
    maxWidth: "100%",
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  locationText: {
    flexShrink: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  searchRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xs },
  destinationSearch: {
    flex: 1,
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  schedulePill: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  scheduleText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  ratingBanner: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.surfaceMuted,
  },
  ratingBannerText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  ratingBannerCta: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xxs,
    borderRadius: tokens.radii.small,
    backgroundColor: tokens.colors.blue,
  },
  ratingBannerCtaText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  servicesSection: { gap: tokens.spacing.sm },
  sectionTitle: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "500",
  },
  largeTileRow: { flexDirection: "row", gap: tokens.spacing.sm },
  smallTileRow: { flexDirection: "row", gap: tokens.spacing.xs },
  serviceTile: {
    position: "relative",
    justifyContent: "flex-start",
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderCurve: "continuous",
    backgroundColor: tokens.colors.surface,
  },
  tileTouch: { flex: 1 },
  cargoTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  largeTile: { flex: 1, minHeight: 154 },
  smallTile: { flex: 1, minHeight: 124, paddingHorizontal: tokens.spacing.sm },
  serviceTileTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitleCompact.fontSize,
    fontWeight: "600",
  },
  tileSubtitle: {
    marginTop: 2,
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "400",
  },
  largeTileImage: {
    position: "absolute",
    right: tokens.spacing.xs,
    bottom: tokens.spacing.xs,
    width: 120,
    height: 88,
  },
  smallTileImage: {
    position: "absolute",
    right: tokens.spacing.xxs,
    bottom: tokens.spacing.xxs,
    width: 72,
    height: 72,
  },
  cargoTile: {
    minHeight: 104,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: tokens.spacing.sm,
  },
  cargoCopy: { flex: 1, gap: tokens.spacing.xxs },
  cargoImage: { width: 132, height: 88 },
  recentSection: { gap: tokens.spacing.xs },
  recentRow: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
  },
  recentPlaceAction: {
    minHeight: 56,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
  },
  recentCopy: { flex: 1, gap: 2 },
  recentName: {
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "500",
  },
  recentSubtitle: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
  recentDivider: { height: 1, backgroundColor: tokens.colors.divider },
});
export default HomeScreen;
