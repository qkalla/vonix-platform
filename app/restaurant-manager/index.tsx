import React from "react";
import { Redirect } from "expo-router";
import { RestaurantMenuManager } from "@/components/RestaurantMenuManager";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function RestaurantMenuScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <RestaurantMenuManager />;
}
