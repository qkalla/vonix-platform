import React from "react";
import { Redirect } from "expo-router";
import { DriverDashboardScreen } from "@/components/DriverBusinessDashboard";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import type { PartnerRole } from "@/services/partnerOnboarding";

const DRIVER_ROLES: readonly PartnerRole[] = ["ride_driver", "cargo_driver"];

export default function DriverDashboardRoute() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return (
    <PartnerAccessGate allowedRoles={DRIVER_ROLES}>
      <DriverDashboardScreen />
    </PartnerAccessGate>
  );
}
