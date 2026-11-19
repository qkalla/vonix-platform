import { Redirect, Stack } from "expo-router";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function RestaurantManagerLayout() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
