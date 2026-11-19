import React from "react";
import { Redirect } from "expo-router";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { DriverDashboardScreen } from "@/components/DriverBusinessDashboard";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import type { PartnerRole } from "@/services/partnerOnboarding";

const DRIVER_ROLES: readonly PartnerRole[] = [
  "ride_driver",
  "moped_courier",
  "cargo_driver",
];

export default function ActiveDispatchScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  if (__DEV__) return <DriverDashboardScreen activeDispatchOnly />;
  return (
    <PartnerAccessGate allowedRoles={DRIVER_ROLES}>
      <DriverDashboardScreen activeDispatchOnly />
    </PartnerAccessGate>
  );
}
