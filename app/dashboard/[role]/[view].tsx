import React from "react";
import { PartnerDashboardDetail } from "@/components/PartnerDashboardDetail";
import { useLocalSearchParams } from "expo-router";

export default function PartnerDashboardDetailRoute() {
  const params = useLocalSearchParams<{ role?: string; view?: string }>();
  return (
    <PartnerDashboardDetail
      roleValue={typeof params.role === "string" ? params.role : ""}
      viewValue={typeof params.view === "string" ? params.view : ""}
    />
  );
}
