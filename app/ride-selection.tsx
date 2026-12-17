import { useLocalSearchParams } from "expo-router";
import React from "react";
import { View, StyleSheet } from "react-native";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useLanguage } from "@/services/language";
import { useSelector } from "react-redux";
import { useTokens } from "@/components/ui/useTokens";
import type { SearchTarget } from "@/components/SearchBar";
import { selectBooking } from "@/store/vonixSlices";
import { AppText } from "@/components/ui";
import { TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";

export default function RideSelectionScreen() {
  const { t } = useLanguage();
  const { scheduledAt, target } = useLocalSearchParams<{
    scheduledAt?: string;
    target?: string;
  }>();
  const router = useRouter();
  const tokens = useTokens();
  const booking = useSelector(selectBooking);
  const scheduledPickupAt =
    typeof scheduledAt === "string" &&
    Number.isFinite(Date.parse(scheduledAt))
      ? scheduledAt
      : undefined;

  const styles = createStyles(tokens);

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
    <ServiceBookingScreen
      service="taxi"
      title={t("service.chooseRide")}
      isRide
      initialTarget={
        target === "destination" || target === "origin"
          ? (target as SearchTarget)
          : undefined
      }
      scheduledPickupAt={scheduledPickupAt}
    />
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>) =>
  StyleSheet.create({
    banner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 16,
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
