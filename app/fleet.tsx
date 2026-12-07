import { Redirect } from "expo-router";
import { FleetOwnerDashboard } from "@/components/FleetOwnerDashboard";
import { PartnerAccessGate } from "@/components/PartnerAccessGate";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import type { PartnerRole } from "@/services/partnerOnboarding";

const FLEET_ROLES: readonly PartnerRole[] = ["fleet"];

export default function FleetOwnerRoute() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return (
    <PartnerAccessGate allowedRoles={FLEET_ROLES} requireBusinessApproval={false}>
      <FleetOwnerDashboard />
    </PartnerAccessGate>
  );
}
