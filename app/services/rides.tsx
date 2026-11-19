import React from "react";
import { ServiceBookingScreen } from "@/components/ServiceBookingScreen";
import { useLanguage } from "@/services/language";

export default function RidesScreen() {
  const { t } = useLanguage();
  return (
    <ServiceBookingScreen
      service="taxi"
      title={t("service.chooseRide")}
      isRide
    />
  );
}
