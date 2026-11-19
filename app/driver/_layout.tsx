import { Redirect, Stack } from "expo-router";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function DriverLayout() {
  if (!IS_BUSINESS_APP) return <Redirect href="/(tabs)" />;
  return (
    <Stack screenOptions={{ headerShown: false, animation: "fade" }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="restaurant" />
      <Stack.Screen name="active-dispatch" />
      <Stack.Screen name="profile" />
    </Stack>
  );
}
