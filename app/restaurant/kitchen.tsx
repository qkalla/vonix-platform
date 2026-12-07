import React from "react";
import { Redirect } from "expo-router";
import { RestaurantKitchenTerminal } from "@/components/RestaurantKitchenTerminal";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function RestaurantKitchenScreen() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <RestaurantKitchenTerminal />;
}
