import { Redirect } from "expo-router";
import React from "react";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { DriverDashboardScreen as BusinessDashboard } from "@/components/DriverBusinessDashboard";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import type { PartnerRole } from "@/services/partnerOnboarding";

const DRIVER_ROLES: readonly PartnerRole[] = ["ride_driver", "cargo_driver"];

export function DriverDashboardScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  if (__DEV__) return <BusinessDashboard />;
  return (
    <PartnerAccessGate allowedRoles={DRIVER_ROLES}>
      <BusinessDashboard />
    </PartnerAccessGate>
  );
}

export default DriverDashboardScreen;
