import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { RestaurantDashboard } from "@/components/RestaurantDashboard";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import type { PartnerRole } from "@/services/partnerOnboarding";
import { Redirect } from "expo-router";
import React from "react";

const RESTAURANT_ROLES: readonly PartnerRole[] = ["restaurant"];

export default function RestaurantDashboardRoute() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;

  return (
    <PartnerAccessGate allowedRoles={RESTAURANT_ROLES}>
      <RestaurantDashboard />
    </PartnerAccessGate>
  );
}
