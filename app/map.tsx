import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { InteractionManager, StyleSheet, StatusBar, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { CenterPin, CENTER_PIN_HEIGHT } from "@/components/map/CenterPin";
import { InteractiveSheet } from "@/components/InteractiveSheet";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { useMapPinpoint } from "@/hooks/useMapPinpoint";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import {
  selectBooking,
  selectDestination,
  selectOrigin,
  selectService,
} from "@/store/vonixSlices";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import {
  getOrderType,
  isMerchantOrderType,
} from "@/services/vonixApi";
import { useSelector } from "react-redux";
import { useBookingFlow } from "@/hooks/useBookingFlow";
import { useAppTheme } from "@/services/theme";

export default function MapScreen() {
  const { t } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const booking = useSelector(selectBooking);
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  useBookingFlow();
  const pinpoint = useMapPinpoint();
  const { getCurrentLocation, loading: locationLoading } = useCurrentLocation();
  const [mapAreaHeight, setMapAreaHeight] = useState(0);
  const [sheetVisibleHeight, setSheetVisibleHeight] = useState(0);
  const [mapInteracting, setMapInteracting] = useState(false);
  // Failsafe: if the interaction flag ever gets stuck true (touch end or
  // region-complete missed), force-restore shortly after so the sheet can
  // never remain hidden off-screen.
  useEffect(() => {
    if (!mapInteracting) return;
    const timer = setTimeout(() => setMapInteracting(false), 3000);
    return () => clearTimeout(timer);
  }, [mapInteracting]);
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const rawRouteOrderId =
    typeof orderId === "string"
      ? orderId.trim()
      : Array.isArray(orderId) && typeof orderId[0] === "string"
        ? orderId[0].trim()
        : undefined;
  const routeOrderId =
    rawRouteOrderId && /^[a-zA-Z0-9_-]{1,128}$/.test(rawRouteOrderId)
      ? rawRouteOrderId
      : undefined;
  const viewedOrderTerminal =
    booking.terminalRequestId !== null &&
    booking.terminalRequestId === routeOrderId;
  useEffect(() => {
    if (!routeOrderId || viewedOrderTerminal) return;
    let cancelled = false;
    void getOrderType(routeOrderId)
      .then((type) => {
        if (!cancelled && isMerchantOrderType(type)) {
          router.replace({
            pathname: "/order-tracking",
            params: { orderId: routeOrderId },
          });
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [routeOrderId, router, viewedOrderTerminal]);
  const isActive = Boolean(
    booking.requestId || (routeOrderId?.trim() && !viewedOrderTerminal),
  );
  const pinpointTargetLabel =
    pinpoint.target?.kind === "destination"
      ? t("booking.dropoff")
      : t("booking.pickup");
  const requestPinpoint = (target: "origin" | "destination") => {
    if (isActive) return;
    const place = target === "origin" ? origin : destination;
    pinpoint.start({ kind: target }, place?.location);
  };
  const confirmPinpoint = () => {
    void pinpoint.confirm();
  };
  const centerPinpointOnCurrentLocation = async () => {
    const coordinate = await getCurrentLocation();
    const target = pinpoint.target;
    if (!coordinate || !target) return;
    pinpoint.start(target, coordinate);
    pinpoint.handleCenterChange(coordinate);
  };
  useEffect(() => {
    if (!routeOrderId || !viewedOrderTerminal) return;
    if (booking.requestStatus === "cancelled") {
      router.replace(
        service === "moped"
          ? "/services/moped"
          : service === "cargo"
            ? "/services/cargo"
            : "/ride-selection",
      );
    } else {
      router.replace("/(tabs)");
    }
  }, [
    booking.requestStatus,
    routeOrderId,
    router,
    service,
    viewedOrderTerminal,
  ]);
  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  const isSearching = isActive && !booking.driver;
  const screenTitle = isSearching
    ? t("booking.searchingTitle")
    : booking.driver
      ? booking.requestStatus === "in_progress"
        ? t("status.progress")
        : t("status.arriving")
      : t("home.whereTo");
  return (
    <View
      onLayout={({ nativeEvent }) =>
        setMapAreaHeight(nativeEvent.layout.height)
      }
      onTouchStart={() => setMapInteracting(true)}
      onTouchEnd={() => setMapInteracting(false)}
      onTouchCancel={() => setMapInteracting(false)}
      style={styles.screen}
    >
      <StatusBar
        barStyle={isActive ? "light-content" : "dark-content"}
        translucent
        backgroundColor="transparent"
      />
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <MapContent
          sheetVisibleHeight={
            isActive
              ? sheetVisibleHeight || mapAreaHeight * 0.3
              : sheetVisibleHeight || mapAreaHeight * 0.45
          }
          backendOrderId={routeOrderId}
          pinpoint={pinpoint.active ? { focus: pinpoint.focus } : null}
          onMapCenterChange={pinpoint.handleCenterChange}
          onMapInteractionChange={setMapInteracting}
        />
      </View>

      {isActive ? (
        <View
          pointerEvents="box-none"
          style={[styles.trackingHeader, { top: insets.top + 10 }]}
        >
          <TouchableOpacity
            accessibilityLabel={t("nav.returnMap")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => router.replace("/(tabs)")}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={22} color={tokens.colors.onPrimary} />
          </TouchableOpacity>
          {!isSearching ? (
            <View style={styles.trackingTitle}>
              <Text numberOfLines={1} style={styles.trackingStatus}>
                {screenTitle}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View
          pointerEvents="box-none"
          style={[styles.trackingHeader, { top: insets.top + 10 }]}
        >
          <TouchableOpacity
            accessibilityLabel={t("nav.returnMap")}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/(tabs)")
            }
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={22} color={tokens.colors.onPrimary} />
          </TouchableOpacity>
        </View>
      )}

      {pinpoint.active && mapAreaHeight > 0 ? (
        <>
          <CenterPin top={Math.round(mapAreaHeight / 2)} />
          <View
            pointerEvents="none"
            style={[
              styles.pinpointPillWrap,
              {
                top:
                  Math.round(mapAreaHeight / 2) - CENTER_PIN_HEIGHT - 34,
              },
            ]}
          >
            <View style={styles.pinpointPill}>
              <Text
                style={styles.pinpointPillText}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {pinpoint.resolving
                  ? t("locationPicker.resolving")
                  : pinpoint.description ?? t("locationPicker.hint")}
              </Text>
            </View>
          </View>
        </>
      ) : null}

      {mapAreaHeight > 0 ? (
        isActive ? (
          <InteractiveSheet
            height={mapAreaHeight}
            initialSnap={0}
            visibleFractions={[0.3, 0.55]}
            handleColor={tokens.colors.border}
            mapInteracting={mapInteracting}
            onVisibleHeightChange={setSheetVisibleHeight}
          >
            <NavigateCard compact />
          </InteractiveSheet>
        ) : (
          <InteractiveSheet
            height={mapAreaHeight}
            initialSnap={0}
            mapInteracting={
              !destination && (mapInteracting || pinpoint.active)
            }
            onVisibleHeightChange={setSheetVisibleHeight}
          >
            <NavigateCard
              pinpoint={
                pinpoint.active
                  ? {
                      targetLabel: pinpointTargetLabel,
                      address: pinpoint.description,
                      resolving: pinpoint.resolving,
                      locating: locationLoading,
                      onUseCurrentLocation: () =>
                        void centerPinpointOnCurrentLocation(),
                      onConfirm: confirmPinpoint,
                      onCancel: pinpoint.cancel,
                    }
                  : null
              }
              onPinpointRequest={requestPinpoint}
            />
          </InteractiveSheet>
        )
      ) : null}
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: tokens.colors.background,
  },
  trackingHeader: {
    position: "absolute",
    left: tokens.spacing.screen,
    right: tokens.spacing.screen,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
  },
  backButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.pill,
    backgroundColor: "rgba(10, 10, 10, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  trackingTitle: {
    flex: 1,
    gap: tokens.spacing.xxs,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.card,
    backgroundColor: "rgba(10, 10, 10, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  trackingStatus: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  activeStatusFloat: {
    position: "absolute",
    left: "4%",
    right: "4%",
    zIndex: 3,
    borderRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.surface,
    shadowColor: tokens.colors.shadow,
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 12,
  },
  pinpointPillWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  pinpointPill: {
    maxWidth: "82%",
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xxs,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  pinpointPillText: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
});
