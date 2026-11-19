import React from "react";
import { Redirect } from "expo-router";
import { RestaurantBusinessOnboarding } from "@/components/RestaurantBusinessOnboarding";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function RestaurantBusinessOnboardingScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <RestaurantBusinessOnboarding />;
}
