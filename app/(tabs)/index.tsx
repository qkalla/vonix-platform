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
import { RideMap } from "@/components/RideMap";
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
import { QuickDestinationStrip, buildQuickDestinations, type QuickDestination } from "@/components/home/QuickDestinationStrip";
import { SeasonalThemeOverlay } from "@/components/home/SeasonalThemeOverlay";
import { fetchSeasonalTheme, type SeasonalThemeId, type AmbientEffect } from "@/services/seasonalTheme";
import { getSavedPlaces, type SavedPlace } from "@/services/savedPlaces";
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
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [seasonalTheme, setSeasonalTheme] = useState<SeasonalThemeId>("NONE");
  const [ambientEffect, setAmbientEffect] = useState<AmbientEffect>("NONE");
  const [dismissedRecentPlaces, setDismissedRecentPlaces] = useState<Set<string>>(() => new Set());

  const [activeOrders, setActiveOrders] = useState<CustomerOrderSummary[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>(() => getActivePromos());
  const [bannerAnnouncements, setBannerAnnouncements] = useState<LiveAnnouncement[]>([]);
  const [bottomAnnouncements, setBottomAnnouncements] = useState<LiveAnnouncement[]>([]);
  const [activePopup, setActivePopup] = useState<LiveAnnouncement | null>(null);
  const [discountDismissed, setDiscountDismissed] = useState(false);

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
        await ensureRemoteConfig();
        if (active) setPromos(getActivePromos());
        await refreshDashboardConfig();
        if (active) setPromos(getActivePromos());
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
      // Refresh once on return to foreground; no background polling loop.
      const appStateSubscription = AppState.addEventListener("change", (state) => {
        appActive = state === "active";
        if (appActive) void load();
      });
      return () => {
        cancelled = true;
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
      // Saved places are the ONLY source for the quick row. Signed-out and
      // guest users simply get an empty row (no fabricated shortcuts).
      void getSavedPlaces()
        .then((places) => {
          if (!active) return;
          setSavedPlaces(places);
        })
        .catch(() => {
          if (active) setSavedPlaces([]);
        });
      void fetchSeasonalTheme({ force: true })
        .then((theme) => {
          if (!active) return;
          setSeasonalTheme(theme.theme);
          setAmbientEffect(theme.ambientEffect);
        })
        .catch(() => {
          if (!active) return;
          setSeasonalTheme("NONE");
          setAmbientEffect("NONE");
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
  const quickDestinations = buildQuickDestinations(savedPlaces);
  const openQuickDestination = useCallback(
    (destination: QuickDestination) => {
      selectionHaptic();
      dispatch(setDestination(destination.place));
      void router.push({
        pathname: "/ride-selection",
        params: { target: "destination" },
      });
    },
    [dispatch, router],
  );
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
        <View style={[styles.mapPreviewWrap, { borderColor: tokens.colors.border }]}>
          <RideMap showMetrics={false} showsUserLocation bottomPadding={16} />
          <View pointerEvents="box-none" style={styles.mapTopOverlay}>
            <TapScale
              accessibilityLabel={originLabel}
              onPress={() => router.push({ pathname: "/location-picker", params: { target: "origin" } })}
              style={styles.locationTouch}
            >
              <View style={[styles.locationPill, { backgroundColor: tokens.colors.surface, borderWidth: 1, borderColor: tokens.colors.border }]}>
                <Ionicons
                  name={originResolved ? "location" : "location-outline"}
                  size={15}
                  color={tokens.colors.primary}
                />
                <Text numberOfLines={1} style={styles.locationText}>
                  {originLabel}
                </Text>
                <Ionicons name="chevron-down" size={14} color={tokens.colors.textMuted} />
              </View>
            </TapScale>
            <View style={styles.headerActions}>
              {isSignedIn ? (
                <IconButton
                  accessibilityLabel={t("tabs.orders")}
                  icon="receipt-outline"
                  tone="surface"
                  iconSize={20}
                  onPress={() => router.push("/(tabs)/activity")}
                />
              ) : null}
              <IconButton
                accessibilityLabel={t("tabs.account")}
                icon="person-circle-outline"
                tone="surface"
                iconSize={22}
                onPress={() => router.push("/profile")}
              />
            </View>
          </View>
        </View>

        {!discountDismissed ? (
          <View style={[styles.discountBanner, { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border }]}>
            <View style={[styles.discountIconCircle, { backgroundColor: tokens.colors.primarySoft }]}>
              <Ionicons name="pricetag" size={18} color={tokens.colors.primary} />
            </View>
            <TapScale
              accessibilityLabel="View discount details"
              onPress={() => router.push("/account/points" as never)}
              style={styles.discountCopy}
            >
              <Text variant="cardTitleCompact" weight="semibold" style={{ color: tokens.colors.text }}>
                You have a discount!
              </Text>
              <Text variant="captionSmall" weight="medium" style={{ color: tokens.colors.primary }}>
                View details
              </Text>
            </TapScale>
            <TapScale
              accessibilityLabel="Dismiss discount banner"
              onPress={() => setDiscountDismissed(true)}
              style={styles.ratingBannerClose}
            >
              <Ionicons name="close" size={18} color={tokens.colors.textMuted} />
            </TapScale>
          </View>
        ) : null}

        <Text variant="screenTitle" weight="bold" style={[styles.greetingTitle, { color: tokens.colors.text }]}>
          Smooth sailing ahead.
        </Text>

        <AnnouncementBannerStrip announcements={bannerAnnouncements} />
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
                if (categoryId === "schedule") {
                  router.push("/reserve");
                  return;
                }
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
            <Ionicons name="calendar-outline" size={15} color={tokens.colors.text} />
            <Text style={styles.scheduleText}>Later</Text>
          </TapScale>
        </Animated.View>

        {quickDestinations.length > 0 ? (
          <QuickDestinationStrip
            destinations={quickDestinations}
            onSelect={openQuickDestination}
          />
        ) : null}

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
      <SeasonalThemeOverlay effect={ambientEffect} />
    </SafeAreaView>
  );
};

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  bannerWrap: { paddingHorizontal: tokens.spacing.md },
  homeContent: {
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    gap: 16,
    paddingBottom: tokens.spacing.lg,
  },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  mapPreviewWrap: {
    height: 168,
    borderRadius: tokens.radii.inner,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  mapTopOverlay: {
    position: "absolute",
    top: tokens.spacing.xs,
    left: tokens.spacing.xs,
    right: tokens.spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.spacing.xs,
  },
  discountBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.inner,
    borderWidth: 1,
  },
  discountIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  discountCopy: {
    flex: 1,
    gap: 2,
  },
  greetingTitle: {
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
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
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  tileTouch: { flex: 1, justifyContent: "space-between" },
  largeTileTouch: { flex: 1, flexDirection: "column", alignItems: "flex-start", justifyContent: "space-between", gap: tokens.spacing.md },
  smallTileTouch: { flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing.md },
  cargoTouch: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  largeTile: { flex: 1, minHeight: 176 },
  smallTile: { flex: 1, minHeight: 148, paddingHorizontal: tokens.spacing.sm },
  largeTileCopy: { flex: 1, gap: 2, minWidth: 0 },
  smallTileCopy: { flex: 1, gap: 2, minWidth: 0 },
  marketTile: { backgroundColor: tokens.colors.successSoft },
  pharmacyTile: { backgroundColor: tokens.colors.primarySoft },
  expressTile: { backgroundColor: tokens.colors.warningSoft },
  shopsTile: { backgroundColor: tokens.colors.surfaceMuted },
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
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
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
