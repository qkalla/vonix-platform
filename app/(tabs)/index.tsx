import { AppText as Text, IconButton, SearchBar } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useState } from "react";
import { Animated, AppState, ScrollView, StyleSheet, View } from "react-native";
import {
  InlineOfflineBanner,
  TapScale,
  useChoreographedSplashEntrance,
} from "@/components/ui/VonixMotion";
import { useLiveOrigin } from "@/hooks/useLiveOrigin";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { useFocusEffect, useRouter } from "expo-router";
import { useDispatch, useSelector } from "react-redux";
import { HeaderLogo } from "@/components/HeaderLogo";
import { FloatingLiveOrderBar } from "@/components/FloatingLiveOrderBar";
import { AnnouncementPopupModal } from "@/components/AnnouncementPopupModal";
import { CampaignBanner } from "@/components/CampaignBanner";
import {
  fetchActiveAnnouncements,
  getAnnouncementViewCounts,
  isAnnouncementDismissed,
  recordLocalAnnouncementView,
  trackAnnouncementImpression,
  type LiveAnnouncement,
} from "@/services/announcements";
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
import { PromoCarousel } from "@/components/home/PromoCarousel";
import { AnnouncementBannerStrip } from "@/components/commerce/AnnouncementBannerStrip";
import {
  ensureRemoteConfig,
  getActivePromos,
  refreshDashboardConfig,
  type PromoCode,
} from "@/services/promotions";
import { useUiText } from "@/components/ui/i18n";
import { useConnectivity } from "@/services/connectivity";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { Skeleton } from "@/components/ui";

/** Time-of-day greeting key, mirroring the shared i18n strings. */
function greetingKeyForHour(hour: number): string {
  if (hour < 12) return "home.goodMorning";
  if (hour < 18) return "home.goodAfternoon";
  return "home.goodEvening";
}

const HomeScreen = () => {
  const { language, t } = useLanguage();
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
  const auth = useAuthState();
  const isSignedIn =
    auth.status === "signedIn" &&
    !auth.isGuest &&
    !auth.deactivated &&
    !isExplicitlySignedOut();
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>([]);
  const [dismissedRecentPlaces, setDismissedRecentPlaces] = useState<Set<string>>(() => new Set());

  const [activeOrders, setActiveOrders] = useState<CustomerOrderSummary[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>(() => getActivePromos());
  const [bannerAnnouncements, setBannerAnnouncements] = useState<LiveAnnouncement[]>([]);
  const [bottomAnnouncements, setBottomAnnouncements] = useState<LiveAnnouncement[]>([]);
  /** Flips true once the first remote promo/announcement pass settles, so the
   * home rails never flash empty content on cold start. */
  const [bootstrapSettled, setBootstrapSettled] = useState(false);
  const [activePopup, setActivePopup] = useState<LiveAnnouncement | null>(null);

  const loadAnnouncements = useCallback(async () => {
    const [list, topBanners, bottomBanners] = await Promise.all([
      fetchActiveAnnouncements(language, undefined, undefined, {
        location: origin?.location,
      }),
      fetchActiveAnnouncements(language, "HOME_HEADER", undefined, {
        location: origin?.location,
      }),
      fetchActiveAnnouncements(language, "HOME_BOTTOM", undefined, {
        location: origin?.location,
      }),
    ]);
    const top = [
      ...topBanners,
      ...list.filter(
        (a) =>
          a.placement === "MAIN_HOME_BANNER" ||
          (a.placement == null && a.type === "BANNER"),
      ),
    ];
    setBannerAnnouncements(top);
    setBottomAnnouncements(bottomBanners);
    if (IS_BUSINESS_APP) {
      setActivePopup(null);
      return;
    }
    const popups = list.filter(
      (a) =>
        (a.placement === "POPUP" ||
          a.placement === "POPUP_MODAL" ||
          (a.placement == null && a.type === "POPUP")) &&
        Boolean(a.imageUrl?.trim()) &&
        !isAnnouncementDismissed(a.id, a.placement ?? "POPUP", a.service),
    );
    if (popups.length > 0) {
      const counts = await getAnnouncementViewCounts();
      const eligible = popups.find((p) => (counts[p.id] ?? 0) < p.frequencyCap);
      if (eligible) {
        await recordLocalAnnouncementView(eligible.id);
        trackAnnouncementImpression(eligible.id);
        setActivePopup(eligible);
      }
    }
  }, [language, origin?.location?.lat, origin?.location?.lng]);

  useEffect(() => {
    void Promise.resolve().then(() => loadAnnouncements());
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void loadAnnouncements();
      }
    });
    return () => sub.remove();
  }, [loadAnnouncements]);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        try {
          await ensureRemoteConfig();
          if (active) setPromos(getActivePromos());
          await refreshDashboardConfig();
          if (active) setPromos(getActivePromos());
        } finally {
          // Even on a failed fetch we release the skeleton so the static
          // service grid is never blocked by a network call.
          if (active) setBootstrapSettled(true);
        }
      })();
      return () => {
        active = false;
      };
    }, []),
  );
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      let appActive = AppState.currentState === "active";
      const load = async () => {
        if (!appActive) return;
        if (!isSignedIn) {
          setActiveOrders([]);
          return;
        }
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
      const appStateSubscription = AppState.addEventListener("change", (state) => {
        appActive = state === "active";
        if (appActive) void load();
      });
      const timer = setInterval(load, 10_000);
      return () => {
        cancelled = true;
        clearInterval(timer);
        appStateSubscription.remove();
      };
    }, [isSignedIn]),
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

  const openPlaceAsDestination = useCallback(
    (place: { place: { location: { lat: number; lng: number }; description: string } }) => {
      selectionHaptic();
      if (origin) {
        dispatch(setDestination(place.place));
      } else {
        dispatch(setOrigin(place.place));
      }
      void router.push({
        pathname: "/ride-selection",
        params: { target: origin ? "destination" : "origin" },
      });
    },
    [origin, dispatch, router],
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
        <Animated.View style={[styles.topRow, entrance.logo()]}>
          <HeaderLogo />
          <View style={styles.headerActions}>
            {isSignedIn ? (
              <IconButton
                accessibilityLabel={t("tabs.orders")}
                icon="receipt-outline"
                tone="ghost"
                iconSize={27}
                onPress={() => router.push("/(tabs)/activity")}
              />
            ) : null}
            <IconButton
              accessibilityLabel={t("tabs.account")}
              icon="person-circle-outline"
              tone="ghost"
              iconSize={27}
              onPress={() => router.push("/profile")}
            />
          </View>
        </Animated.View>
        <Animated.View style={entrance.section(0)}>
          <View style={styles.greetingBlock}>
            <Text style={styles.greetingEyebrow}>
              {auth.status === "signedIn" && !auth.isGuest
                ? t("home.welcomeBack")
                : t(greetingKeyForHour(new Date().getHours()))}
            </Text>
            <Text numberOfLines={1} style={styles.greetingTitle}>
              {tt("home.whereTo", "Where to?")}
            </Text>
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
            value={destination?.description?.trim() ? destination.description : ""}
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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickShortcuts}>
          {[
            { label: "Home", icon: "home-outline" as const, route: "/location-picker" },
            { label: "Work", icon: "business-outline" as const, route: "/location-picker" },
            { label: "EVN", icon: "airplane-outline" as const, route: "/ride-selection" },
            { label: "Food", icon: "restaurant-outline" as const, route: "/services/restaurants" },
            { label: "Market", icon: "basket-outline" as const, route: "/services/markets" },
            { label: "Cargo", icon: "cube-outline" as const, route: "/cargo" },
          ].map((item) => (
            <TapScale
              key={item.label}
              accessibilityLabel={item.label}
              onPress={() =>
                router.push(
                  item.route === "/location-picker"
                    ? ({ pathname: item.route, params: { target: "destination" } } as never)
                    : (item.route as never),
                )
              }
              style={styles.quickShortcut}
            >
              <Ionicons name={item.icon} size={18} color={tokens.colors.primary} />
              <Text style={styles.quickShortcutText}>{item.label}</Text>
            </TapScale>
          ))}
        </ScrollView>
        <AnnouncementBannerStrip announcements={bannerAnnouncements} />
        {!bootstrapSettled ? (
          <View style={styles.bootstrapSkeleton} accessibilityLabel="Loading">
            <Skeleton height={148} radius={16} />
            <View style={styles.bootstrapSkeletonRow}>
              <Skeleton width="31%" height={56} radius={12} />
              <Skeleton width="31%" height={56} radius={12} />
              <Skeleton width="31%" height={56} radius={12} />
            </View>
          </View>
        ) : null}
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
        </Animated.View>

        {/* Promo and rewards cards rotate every four seconds. */}
        <Animated.View style={entrance.section(4)}>
          <PromoCarousel
            promos={promos}
            announcements={[]}
            onPointsPress={() => router.push("/account/points" as never)}
            onNavigate={(route) => router.push(route as never)}
            onPromoPress={(code, vertical) => {
              if (vertical === "ride") {
                router.push("/ride-selection");
              } else if (vertical === "cargo") {
                router.push("/cargo");
              } else if (vertical === "delivery") {
                router.push("/moped");
              } else {
                router.push({ pathname: "/checkout", params: { promoCode: code } });
              }
            }}
          />
        </Animated.View>
        <AnnouncementBannerStrip announcements={bottomAnnouncements} />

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
                    onPress={() => openPlaceAsDestination(place)}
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

      {/* Floating live order tracking pill — 100% DB-backed */}
      {isSignedIn ? <FloatingLiveOrderBar order={activeOrder} /> : null}
      <AnnouncementPopupModal
        announcement={activePopup}
        onDismiss={() => setActivePopup(null)}
      />

      <PostRideSupportCard trips={tripHistory} />
    </SafeAreaView>
  );
};

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  bannerWrap: { paddingHorizontal: tokens.spacing.md },
  // Uber-style header: quiet uppercase eyebrow + bold "Where to?" statement.
  greetingBlock: {
    gap: 2,
    marginTop: tokens.spacing.sm,
    marginBottom: -tokens.spacing.xs,
  },
  greetingEyebrow: {
    color: tokens.colors.textMuted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  greetingTitle: {
    color: tokens.colors.text,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  bootstrapSkeleton: {
    gap: tokens.spacing.sm,
  },
  bootstrapSkeletonRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  homeContent: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    gap: 16,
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
  quickShortcuts: {
    flexDirection: "row",
    gap: tokens.spacing.xs,
  },
  quickShortcut: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  quickShortcutText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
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
    paddingHorizontal: tokens.spacing.md,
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
  promoCarousel: { paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs },
  promoCard: { borderRadius: 20, padding: tokens.spacing.md, justifyContent: "space-between" },
  promoCardContent: { gap: tokens.spacing.xs },
  promoTitle: { color: "#FFFFFF", fontSize: tokens.typography.sectionTitle.fontSize, fontWeight: "700" },
  promoBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "rgba(255,255,255,0.25)" },
  promoBadgeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  dealsRow: { flexDirection: "row", gap: tokens.spacing.sm },
  dealCard: { flex: 1, height: 120, borderRadius: tokens.radii.card, padding: tokens.spacing.md, justifyContent: "space-between" },
  dealTitle: { color: "#FFFFFF", fontSize: tokens.typography.body.fontSize, fontWeight: "700" },
  dealSubtitle: { color: "#FFFFFF", fontSize: tokens.typography.captionSmall.fontSize, marginTop: tokens.spacing.xxs },
  dealBadge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: tokens.radii.pill, backgroundColor: "rgba(255,255,255,0.25)" },
  dealBadgeText: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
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
