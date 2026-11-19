import { Redirect, Stack } from "expo-router";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function ServicesLayout() {
  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
