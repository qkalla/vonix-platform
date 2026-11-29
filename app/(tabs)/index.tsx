import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useState } from "react";
import { Animated, Image, ScrollView, StyleSheet, View } from "react-native";
import {
  InlineOfflineBanner,
  TapScale,
  useChoreographedSplashEntrance,
} from "@/components/ui/VonixMotion";
import { LiveOrderTimeline } from "@/components/LiveOrderTimeline";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { HeaderLogo } from "@/components/HeaderLogo";
import { CampaignBanner } from "@/components/CampaignBanner";
import { getCustomerOrders, isActiveCustomerOrder, type CustomerOrderSummary } from "@/services/vonixApi";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { selectionHaptic } from "@/services/haptics";
import { useAppTheme } from "@/services/theme";
import { getRecentPlaces, type RecentPlace } from "@/services/recentPlaces";
import type { AppDispatch } from "@/store/store";
import { dismissCompletedRideRating, selectBooking, selectDestination, selectTripHistory, setDestination, setOrigin, setService } from "@/store/vonixSlices";
import { PostRideSupportCard } from "@/components/PostRideSupportCard";
import { useUiText } from "@/components/ui/i18n";
import { useConnectivity } from "@/services/connectivity";
const getTimeGreeting = (t: (key: string) => string): string => {
  const hour = new Date().getHours();
  if (hour < 12) return t("home.goodMorning");
  if (hour < 18) return t("home.goodAfternoon");
  return t("home.goodEvening");
};

const HomeScreen = () => {
  const { t } = useLanguage();
  const { tt } = useUiText();
  const { state: connectionState, retry: retryConnection } = useConnectivity();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const dispatch = useDispatch<AppDispatch>();
  const router = useRouter();
  const { origin, label: originLabel, isResolved: originResolved } = useLiveOrigin();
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

  const openService = (nextMode: "ride" | "meals" | "markets" | "express" | "freight" | "shops") => {
    selectionHaptic();
    if (nextMode === "ride") {
      // A ride must never inherit Express/Cargo mode from a previous visit.
      // The booking screen derives its default filter ("start") from the
      // service in the store, so dispatching taxi is what resets it.
      dispatch(setService("taxi"));
      router.push({
        pathname: "/ride-selection",
        params: { target: originResolved ? "destination" : "origin" },
      });
    } else if (nextMode === "meals") {
      router.push("/services/food");
    } else if (nextMode === "markets") {
      router.push("/services/retail");
    } else if (nextMode === "shops") {
      router.push({ pathname: "/services/retail", params: { vertical: "shop" } });
    } else if (nextMode === "express") {
      router.push("/delivery");
    } else {
      router.push("/cargo");
    }
  };

  const recentVisible = recentPlaces.filter((place) => !dismissedRecentPlaces.has(place.id));

  const entrance = useChoreographedSplashEntrance();

  return (
    <SafeAreaView edges={["top"]} style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <View style={styles.bannerWrap}>
        <InlineOfflineBanner
          visible={connectionState === "offline"}
          message={tt("connectivity.no_connection", "No connection")}
          actionLabel={tt("connectivity.retry", "Retry")}
          onAction={() => void retryConnection()}
        />
      </View>
      <ScrollView
        contentContainerStyle={styles.homeContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {activeOrders.length > 0 ? (
          <Animated.View style={entrance.section(0)}>
            <LiveOrderTimeline order={activeOrders[0]} />
          </Animated.View>
        ) : null}
        <Animated.View style={[styles.topRow, entrance.logo()]}>
          <HeaderLogo />
          <View style={styles.headerActions}>
            <IconButton
              accessibilityLabel={t("tabs.orders")}
              icon="receipt-outline"
              tone="ghost"
              iconSize={27}
              onPress={() => router.push("/(tabs)/activity")}
            />
            <IconButton
              accessibilityLabel={t("tabs.account")}
              icon="person-circle-outline"
              tone="ghost"
              iconSize={27}
              onPress={() => router.push("/profile")}
            />
          </View>
        </Animated.View>
        <Animated.View style={entrance.section(1)}>
          <TapScale
            accessibilityLabel={originLabel}
            onPress={() => router.push({ pathname: "/location-picker", params: { target: "origin" } })}
            style={styles.locationTouch}
          >
            <View style={styles.locationPill}>
              <Ionicons
                name={originResolved ? "location" : "location-outline"}
                size={17}
                color={tokens.colors.blue}
              />
              <Text numberOfLines={1} style={styles.locationText}>
                {originLabel}
              </Text>
              <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
            </View>
          </TapScale>
        </Animated.View>
        <Animated.View style={[styles.searchRow, entrance.section(2)]}>
          <SearchBar
            accessibilityLabel={tt("home.searchLocations", "Where to?")}
            editable={false}
            onPress={() => router.push({ pathname: "/ride-selection", params: { target: "destination" } })}
            placeholder={tt("home.whereTo", "Where to?")}
            value={destination?.description ?? ""}
            style={styles.destinationSearch}
          />
          <TapScale
            accessibilityLabel="Schedule ride"
            onPress={() => router.push("/reserve")}
            style={styles.schedulePill}
          >
            <Text style={styles.scheduleText}>Now</Text>
            <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
          </TapScale>
        </Animated.View>
        {bookingState.completedRequestId ? (
          <View style={styles.ratingBanner}>
            <Ionicons name="star" size={16} color={tokens.colors.textMuted} />
            <Text style={styles.ratingBannerText} numberOfLines={1}>{t("rating.bannerTitle")}</Text>
            <TapScale
              accessibilityLabel={t("rating.later")}
              onPress={() => dispatch(dismissCompletedRideRating())}
              style={styles.ratingBannerClose}
            >
              <Ionicons name="close" size={16} color={tokens.colors.textMuted} />
            </TapScale>
            <TapScale
              accessibilityLabel={t("rating.rateNow")}
              onPress={() => router.push({ pathname: "/rate", params: { orderId: bookingState.completedRequestId } })}
              style={styles.ratingBannerCta}
            >
              <Text style={styles.ratingBannerCtaText}>{t("rating.rateNow")}</Text>
            </TapScale>
          </View>
        ) : null}
          <Animated.View style={entrance.section(10)}>
          <View style={styles.greetingRow}>
            <View style={styles.greetingCopy}>
              <Text style={styles.greetingTime}>{getTimeGreeting(t)}</Text>
              <Text style={styles.greetingName}>{t("home.welcomeBack")}</Text>
            </View>
            <View style={styles.greetingAvatar}>
              <Ionicons name="person-circle-outline" size={32} color={tokens.colors.blue} />
            </View>
          </View>
        </Animated.View>
        <View style={styles.servicesSection}>
            <Text style={styles.sectionTitle}>Explore services</Text>
            <View style={styles.largeTileRow}>
              <Animated.View style={[styles.serviceTile, styles.largeTile, entrance.section(3)]}>
                <TapScale accessibilityLabel="Rides, fast pickup" onPress={() => openService("ride")} contentStyle={styles.largeTileTouch}>
                  <View style={styles.largeTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Rides</Text>
                    <Text numberOfLines={1} style={styles.tileSubtitle}>Fast pickup</Text>
                  </View>
                  <Image source={require("@/assets/3d/ride_start.png")} resizeMode="contain" style={styles.largeTileImage} />
                </TapScale>
              </Animated.View>
              <Animated.View style={[styles.serviceTile, styles.largeTile, entrance.section(4)]}>
                <TapScale accessibilityLabel="Meals, restaurants" onPress={() => openService("meals")} contentStyle={styles.largeTileTouch}>
                  <View style={styles.largeTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Meals</Text>
                    <Text numberOfLines={1} style={styles.tileSubtitle}>Restaurants</Text>
                  </View>
                  <Image source={require("@/assets/images/resturent.png")} resizeMode="contain" style={styles.largeTileImage} />
                </TapScale>
              </Animated.View>
              <Animated.View style={[styles.serviceTile, styles.largeTile, entrance.section(9)]}>
                <TapScale accessibilityLabel="Shops, 15+ retail categories" onPress={() => openService("shops")} contentStyle={styles.largeTileTouch}>
                  <View style={styles.largeTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Shops</Text>
                    <Text numberOfLines={1} style={styles.tileSubtitle}>Retail categories</Text>
                  </View>
                  <Image source={require("@/assets/categories/food/hub_boutiques.png")} resizeMode="contain" style={styles.largeTileImage} />
                </TapScale>
              </Animated.View>
            </View>
            <View style={styles.smallTileRow}>
              <Animated.View style={[styles.serviceTile, styles.smallTile, entrance.section(5)]}>
                <TapScale accessibilityLabel="Markets" onPress={() => openService("markets")} contentStyle={styles.smallTileTouch}>
                  <View style={styles.smallTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Markets</Text>
                  </View>
                  <Image source={require("@/assets/categories/food/hub_groceries.png")} resizeMode="contain" style={styles.smallTileImage} />
                </TapScale>
              </Animated.View>
              <Animated.View style={[styles.serviceTile, styles.smallTile, entrance.section(6)]}>
                <TapScale
                  accessibilityLabel="Pharmacy"
                  onPress={() => router.push({ pathname: "/services/retail", params: { vertical: "pharmacy" } })}
                  contentStyle={styles.smallTileTouch}
                >
                  <View style={styles.smallTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Pharmacy</Text>
                  </View>
                  <Image source={require("@/assets/categories/food/hub_pharmacy_beauty.png")} resizeMode="contain" style={styles.smallTileImage} />
                </TapScale>
              </Animated.View>
              <Animated.View style={[styles.serviceTile, styles.smallTile, entrance.section(7)]}>
                <TapScale accessibilityLabel="Express" onPress={() => openService("express")} contentStyle={styles.smallTileTouch}>
                  <View style={styles.smallTileCopy}>
                    <Text numberOfLines={1} style={styles.serviceTileTitle}>Express</Text>
                  </View>
                  <Image source={require("@/assets/images/moped.webp")} resizeMode="contain" style={styles.smallTileImage} />
                </TapScale>
              </Animated.View>
            </View>
          <Animated.View style={[styles.serviceTile, styles.cargoTile, entrance.section(8)]}>
            <TapScale accessibilityLabel="Cargo, moving and transport" onPress={() => openService("freight")} contentStyle={styles.cargoTouch}>
              <View style={styles.cargoCopy}>
                <Text style={styles.serviceTileTitle}>Cargo</Text>
                <Text numberOfLines={1} style={styles.tileSubtitle}>Moving & transport</Text>
              </View>
              <Image source={require("@/assets/3d/cargo_xl_van.png")} resizeMode="contain" style={styles.cargoImage} />
            </TapScale>
          </Animated.View>
        </View>
        <Animated.View style={entrance.section(10)}>
          <CampaignBanner audience="CLIENT" />
        </Animated.View>
        {recentVisible.length > 0 ? (
          <View style={styles.recentSection}>
            <Text style={styles.sectionTitle}>Recent</Text>
            {recentVisible.map((place, index) => (
              <View key={place.id}>
                <View style={styles.recentRow}>
                  <TapScale
                    accessibilityLabel={`${place.label}: ${place.place.description}`}
                    onPress={() => {
                      if (origin) dispatch(setDestination(place.place));
                      else dispatch(setOrigin(place.place));
                    }}
                    style={styles.recentPlaceAction}
                  >
                    <View style={styles.recentInner}>
                      <Ionicons name="time-outline" size={20} color={tokens.colors.textMuted} />
                      <View style={styles.recentCopy}>
                        <Text numberOfLines={1} style={styles.recentName}>{place.label}</Text>
                        <Text numberOfLines={1} style={styles.recentSubtitle}>{place.place.description}</Text>
                      </View>
                    </View>
                  </TapScale>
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
  bannerWrap: { paddingHorizontal: tokens.spacing.md },
  homeContent: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    gap: tokens.spacing.md,
    paddingBottom: tokens.spacing.lg,
  },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerActions: { flexDirection: "row", gap: tokens.spacing.xs },
  locationTouch: { alignSelf: "flex-start", maxWidth: "100%" },
  locationPill: {
    minHeight: 40,
    maxWidth: "100%",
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
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.xs,
  },
  greetingCopy: { gap: 2 },
  greetingTime: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  greetingName: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "500",
  },
  greetingAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: tokens.colors.blueSoft,
    alignItems: "center",
    justifyContent: "center",
  },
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
  ratingBannerClose: { padding: 2 },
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
    overflow: "hidden",
    justifyContent: "flex-start",
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.md,
    paddingBottom: 34,
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  tileTouch: { flex: 1, justifyContent: "space-between" },
  largeTileTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing.md },
  smallTileTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing.md },
  cargoTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  largeTile: { flex: 1, minHeight: 176 },
  smallTile: { flex: 1, minHeight: 148, paddingHorizontal: tokens.spacing.sm },
  largeTileCopy: { flex: 1, gap: 2, minWidth: 0 },
  smallTileCopy: { flex: 1, minWidth: 0 },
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
    resizeMode: "contain",
    width: 110,
    height: 110,
    alignSelf: "center",
  },
  smallTileImage: {
    resizeMode: "contain",
    width: 64,
    height: 64,
    alignSelf: "center",
  },
  cargoTile: {
    minHeight: 120,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    overflow: "hidden",
    borderRadius: tokens.radii.card,
    backgroundColor: tokens.colors.surface,
    ...tokens.shadows.floating,
  },
  cargoCopy: { flex: 1, gap: tokens.spacing.xxs },
  cargoImage: { width: 128, height: 96 },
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
    justifyContent: "center",
  },
  recentInner: {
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
