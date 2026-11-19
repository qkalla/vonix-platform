import React from "react";
import { Redirect } from "expo-router";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function RestaurantDashboardAlias() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <Redirect href="/restaurant" />;
}
