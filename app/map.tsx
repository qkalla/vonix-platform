import { Ionicons } from "@expo/vector-icons";
import { useRouter, Redirect, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  StyleSheet,
  StatusBar,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapContent from "@/components/MapContent";
import NavigateCard from "@/components/NavigateCard";
import { CenterPin } from "@/components/map/CenterPin";
import { InteractiveSheet } from "@/components/InteractiveSheet";
import { Theme } from "@/constants/Theme";
import { useLanguage } from "@/services/language";
import { useMapPinpoint } from "@/hooks/useMapPinpoint";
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

export default function MapScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const booking = useSelector(selectBooking);
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const service = useSelector(selectService);
  useBookingFlow();
  const pinpoint = useMapPinpoint();
  const [mapAreaHeight, setMapAreaHeight] = useState(0);
  const [sheetVisibleHeight, setSheetVisibleHeight] = useState(0);
  const { orderId } = useLocalSearchParams<{ orderId?: string | string[] }>();
  const routeOrderId =
    typeof orderId === "string" ? orderId : orderId?.[0];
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
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.trackingTitle}>
            <Text numberOfLines={1} style={styles.trackingStatus}>
              {screenTitle}
            </Text>
          </View>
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
            <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      )}

      {pinpoint.active && mapAreaHeight > 0 ? (
        <CenterPin top={Math.round(mapAreaHeight / 2)} />
      ) : null}

      {mapAreaHeight > 0 ? (
        isActive ? (
          <InteractiveSheet
            height={mapAreaHeight}
            initialSnap={0}
            visibleFractions={[0.3, 0.55]}
            handleColor="#D1D5DB"
            onVisibleHeightChange={setSheetVisibleHeight}
          >
            <NavigateCard compact />
          </InteractiveSheet>
        ) : (
          <InteractiveSheet
            height={mapAreaHeight}
            initialSnap={0}
            mapInteracting={pinpoint.active}
            onVisibleHeightChange={setSheetVisibleHeight}
          >
            <NavigateCard
              pinpoint={
                pinpoint.active
                  ? {
                      targetLabel: pinpointTargetLabel,
                      address: pinpoint.description,
                      resolving: pinpoint.resolving,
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

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Theme.colors.background,
  },
  trackingHeader: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    backgroundColor: "rgba(10, 10, 10, 0.88)",
    borderWidth: 1,
    borderColor: "#2A3242",
  },
  trackingTitle: {
    flex: 1,
    gap: 3,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 17,
    backgroundColor: "rgba(10, 10, 10, 0.88)",
    borderWidth: 1,
    borderColor: "#2A3242",
  },
  trackingStatus: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  activeStatusFloat: {
    position: "absolute",
    left: "4%",
    right: "4%",
    zIndex: 3,
    borderRadius: 24,
    backgroundColor: Theme.colors.white,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 9 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
    elevation: 12,
  },
});
