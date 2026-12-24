import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RideScreen } from "@/components/ride/RideScreen";
import { RideFlowProvider } from "@/hooks/useRideFlow";
import { useLanguage } from "@/services/language";
import { loadActiveTripSnapshot } from "@/services/activeTripStorage";
import { useSelector, useDispatch } from "react-redux";
import { useTokens } from "@/components/ui/useTokens";
import { selectBooking, restoreActiveTrip } from "@/store/vonixSlices";
import type { AppDispatch } from "@/store/store";
import { AppText } from "@/components/ui";
import { TouchableOpacity } from "react-native";

export default function RideSelectionScreen() {
  const { t } = useLanguage();
  const { scheduledAt, target, orderId } = useLocalSearchParams<{
    scheduledAt?: string;
    target?: string;
    orderId?: string;
  }>();
  const router = useRouter();
  const tokens = useTokens();
  const dispatch = useDispatch<AppDispatch>();
  const booking = useSelector(selectBooking);
  const scheduledPickupAt =
    typeof scheduledAt === "string" &&
    Number.isFinite(Date.parse(scheduledAt))
      ? scheduledAt
      : undefined;
  const insets = useSafeAreaInsets();

  const initialTarget =
    target === "destination" ? "dropoff" : target === "origin" ? "pickup" : undefined;

  // Cold-start safety net: when Redux booking state is empty (app restarted) but an
  // active order was tapped, hydrate it from activeTripStorage so the live tracking
  // screen shows instead of an empty booking form.
  useEffect(() => {
    if (booking.requestId || !orderId) return;
    let active = true;
    void loadActiveTripSnapshot().then((snapshot) => {
      if (!active || !snapshot || snapshot.requestId !== orderId) return;
      dispatch(restoreActiveTrip(snapshot));
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [dispatch, orderId, booking.requestId]);

  const styles = createStyles(tokens, insets);

  const activeNonRideOrder =
    booking.requestId &&
    booking.service &&
    booking.service !== "taxi" &&
    (booking.requestStatus === "matching" ||
      booking.requestStatus === "driver_assigned" ||
      booking.requestStatus === "en_route" ||
      booking.requestStatus === "in_progress");

  if (activeNonRideOrder) {
    return (
      <View style={styles.banner}>
        <AppText variant="bodyCompact" weight="semibold">
          {t("ride.activeOrderBanner")}
        </AppText>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("ride.viewOrder")}
          onPress={() => router.push("/(tabs)/activity")}
          style={styles.viewOrderButton}
          hitSlop={8}
        >
          <AppText variant="bodyCompact" weight="semibold">
            {t("ride.viewOrder")}
          </AppText>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <RideFlowProvider>
      <RideScreen service="taxi" initialTarget={initialTarget} scheduledPickupAt={scheduledPickupAt} />
    </RideFlowProvider>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>, insets: ReturnType<typeof useSafeAreaInsets>) =>
  StyleSheet.create({
    banner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 16,
      paddingTop: Math.max(insets.top, 16),
      borderRadius: 12,
      borderWidth: 1,
      borderColor: tokens.colors.border,
      backgroundColor: tokens.colors.surfaceMuted,
      margin: 16,
    },
    viewOrderButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
  });
