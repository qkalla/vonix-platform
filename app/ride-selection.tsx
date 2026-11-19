import { useLocalSearchParams } from "expo-router";
import React from "react";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useLanguage } from "@/services/language";
import type { SearchTarget } from "@/components/SearchBar";

export default function RideSelectionScreen() {
  const { t } = useLanguage();
  const { scheduledAt, target } = useLocalSearchParams<{
    scheduledAt?: string;
    target?: string;
  }>();
  const scheduledPickupAt =
    typeof scheduledAt === "string" &&
    Number.isFinite(Date.parse(scheduledAt))
      ? scheduledAt
      : undefined;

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
