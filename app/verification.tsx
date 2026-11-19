import React from "react";
import { Redirect } from "expo-router";
import { IdentityVerification } from "@/components/IdentityVerification";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function VerificationScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <IdentityVerification />;
}
