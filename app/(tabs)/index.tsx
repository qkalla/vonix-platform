import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useState } from "react";
import { Animated, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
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
import { ServicesGrid } from "@/components/home/ServicesGrid";
import { SavedPlacesRow } from "@/components/home/SavedPlacesRow";
import { useUiText } from "@/components/ui/i18n";
import { useConnectivity } from "@/services/connectivity";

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
  const [dismissedRecentPlaces, setDismissedRecentPlaces] = useState<Set<string>>(() => new Set());

  const [activeOrders, setActiveOrders] = useState<CustomerOrderSummary[]>([]);
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = async () => {
        try {
          const orders = await getCustomerOrders(50);
          if (!cancelled) {
            setActiveOrders(orders.filter((order) => isActiveCustomerOrder(order.status)));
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
      dispatch(setService("taxi"));
      router.push({
        pathname: "/ride-selection",
        params: { target: originResolved ? "destination" : "origin" },
      });
    } else if (nextMode === "meals") {
      router.push("/services/restaurants");
    } else if (nextMode === "markets") {
      router.push("/services/markets");
    } else if (nextMode === "shops") {
      router.push("/services/shops");
    } else if (nextMode === "express") {
      router.push("/delivery");
    } else {
      router.push("/cargo");
    }
  };

  const openSavedPlace = useCallback(
    (place: { id: string; labelKey: string; location: { lat: number; lng: number } }) => {
      selectionHaptic();
      const placeForStore = { location: place.location, description: t(place.labelKey) };
      if (origin) {
        dispatch(setDestination(placeForStore));
      } else {
        dispatch(setOrigin(placeForStore));
      }
      void router.push("/map");
    },
    [origin, dispatch, router, t],
  );

  const recentVisible = recentPlaces.filter((place) => !dismissedRecentPlaces.has(place.id));
  const entrance = useChoreographedSplashEntrance();

  const activeOrder = activeOrders.length > 0 ? activeOrders[0] : null;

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
        {activeOrder ? (
          <Animated.View style={entrance.section(0)}>
            <LiveOrderTimeline order={activeOrder} />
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
        <Animated.View style={entrance.section(3)}>
          <View style={styles.servicesSection}>
            <Text style={styles.sectionTitle}>Explore services</Text>
            <ServicesGrid
              onPress={(categoryId) => {
                const mode =
                  categoryId === "ride"
                    ? "ride"
                    : categoryId === "food"
                      ? "meals"
                      : categoryId === "delivery"
                        ? "express"
                        : categoryId === "market"
                          ? "markets"
                          : "freight";
                openService(mode);
              }}
            />
          </View>
          <SavedPlacesRow onPress={openSavedPlace} />
        </Animated.View>

        {/* Quick Destinations */}
        <Animated.View style={entrance.section(4)}>
          <Text style={styles.sectionTitle}>Quick destinations</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickDestRow}>
            {[
              { id: "airport", label: "Zvartnots Airport", icon: "airplane-outline" },
              { id: "republic", label: "Republic Square", icon: "navigate-circle-outline" },
              { id: "northern", label: "Northern Avenue", icon: "location-outline" },
              { id: "home", label: "Home", icon: "home-outline" },
              { id: "work", label: "Work", icon: "briefcase-outline" },
            ].map((dest) => (
              <TouchableOpacity
                key={dest.id}
                accessibilityLabel={dest.label}
                onPress={() => {
                  selectionHaptic();
                  if (origin) dispatch(setDestination({ location: { lat: 40.1284, lng: 44.5324 }, description: dest.label }));
                  else dispatch(setOrigin({ location: { lat: 40.1284, lng: 44.5324 }, description: dest.label }));
                  router.push({ pathname: "/ride-selection", params: { target: "destination" } });
                }}
                style={styles.quickDestCard}
                activeOpacity={0.8}
              >
                <Ionicons name={dest.icon as any} size={20} color={tokens.colors.blue} />
                <Text numberOfLines={1} style={styles.quickDestLabel}>{dest.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </Animated.View>

        {/* Promo carousel */}
        <Animated.View style={entrance.section(5)}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promoCarousel}>
            <View style={[styles.promoCard, { backgroundColor: tokens.colors.blue }]}>
              <Text style={styles.promoTitle}>{t("home.promo.fastFree")}</Text>
              <View style={styles.promoBadge}>
                <Text style={styles.promoBadgeText}>PROMO15</Text>
              </View>
            </View>
            <View style={[styles.promoCard, { backgroundColor: "#10B981" }]}>
              <Text style={styles.promoTitle}>{t("home.promo.welcome")}</Text>
              <View style={styles.promoBadge}>
                <Text style={styles.promoBadgeText}>WELCOME50</Text>
              </View>
            </View>
          </ScrollView>
        </Animated.View>

        {/* Deals for you dual cards */}
        <Animated.View style={entrance.section(6)}>
          <Text style={styles.sectionTitle}>Deals for you</Text>
          <View style={styles.dealsRow}>
            <View style={[styles.dealCard, { backgroundColor: "#F59E0B" }]}>
              <Text style={styles.dealTitle}>{t("home.deal.weekend")}</Text>
              <Text style={styles.dealSubtitle}>{t("home.deal.weekendSub")}</Text>
            </View>
            <View style={[styles.dealCard, { backgroundColor: "#8B5CF6" }]}>
              <Text style={styles.dealTitle}>{t("home.deal.sweet")}</Text>
              <Text style={styles.dealSubtitle}>{t("home.deal.sweetSub")}</Text>
            </View>
          </View>
        </Animated.View>

        {/* Fast delivery merchant row */}
        <Animated.View style={entrance.section(7)}>
          <Text style={styles.sectionTitle}>{t("home.fastDelivery")}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.merchantRow}>
            {["Lavash", "Sherep", "The Club", "Dolmama"].map((name, i) => (
              <TouchableOpacity key={name} onPress={() => {}} style={styles.merchantCard} activeOpacity={0.8}>
                <View style={styles.merchantImage} />
                <Text numberOfLines={1} style={styles.merchantName}>{name}</Text>
                <View style={styles.merchantBadge}>
                  <Text style={styles.merchantBadgeText}>{["-20%", "-40%", "-15%", "-25%"][i]}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </Animated.View>

        <Animated.View style={entrance.section(8)}>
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

      {/* Floating live order tracking pill */}
      {activeOrder ? (
        <View style={styles.floatingPill}>
          <View style={styles.floatingPillContent}>
            <Ionicons name="bicycle" size={18} color={tokens.colors.blue} />
            <Text style={styles.floatingPillText}>{activeOrder.status === "preparing" ? `Preparing your order · 15 min` : t("home.orderInProgress")}</Text>
            <Ionicons name="chevron-forward" size={16} color={tokens.colors.textMuted} />
          </View>
        </View>
      ) : null}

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
  locationTouch: { alignSelf: "flex-start", maxWidth: "88%" },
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
  largeTileTouch: { flex: 1, flexDirection: "column", alignItems: "flex-start", justifyContent: "space-between", gap: tokens.spacing.md },
  smallTileTouch: { flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing.md },
  cargoTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  largeTile: { flex: 1, minHeight: 176 },
  smallTile: { flex: 1, minHeight: 148, paddingHorizontal: tokens.spacing.sm },
  largeTileCopy: { flex: 1, gap: 2, minWidth: 0 },
  smallTileCopy: { flex: 1, gap: 2, minWidth: 0 },
  marketTile: { backgroundColor: "#EAF7EE" },
  pharmacyTile: { backgroundColor: "#EDF4FF" },
  expressTile: { backgroundColor: "#FFF2EA" },
  shopsTile: { backgroundColor: "#F3F6FA" },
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
  quickDestRow: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  quickDestCard: { alignItems: "center", gap: tokens.spacing.xxs, paddingVertical: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  quickDestLabel: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "500" },
  promoCarousel: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  promoCard: { width: 240, height: 100, borderRadius: tokens.radii.card, padding: tokens.spacing.md, justifyContent: "space-between" },
  promoTitle: { color: "#FFFFFF", fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700" },
  promoBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "rgba(255,255,255,0.25)" },
  promoBadgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  dealsRow: { flexDirection: "row", gap: tokens.spacing.sm },
  dealCard: { flex: 1, height: 100, borderRadius: tokens.radii.card, padding: tokens.spacing.md, justifyContent: "center" },
  dealTitle: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  dealSubtitle: { color: "#FFFFFF", fontSize: tokens.typography.captionSmall.fontSize, marginTop: tokens.spacing.xxs },
  merchantRow: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm },
  merchantCard: { width: 140, gap: tokens.spacing.xxs },
  merchantImage: { width: 140, height: 100, borderRadius: tokens.radii.card, backgroundColor: tokens.colors.surfaceMuted, borderWidth: 1, borderColor: tokens.colors.border },
  merchantName: { color: tokens.colors.text, fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  merchantBadge: { position: "absolute", top: 8, right: 8, paddingHorizontal: 6, paddingVertical: 3, borderRadius: tokens.radii.pill, backgroundColor: "#10B981" },
  merchantBadgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  floatingPill: { position: "absolute", bottom: 80, left: tokens.spacing.md, right: tokens.spacing.md },
  floatingPillContent: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.sm, borderRadius: tokens.radii.pill, backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border, shadowColor: tokens.colors.textMuted, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, elevation: 3 },
  floatingPillText: { flex: 1, color: tokens.colors.text, fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
});
export default HomeScreen;
