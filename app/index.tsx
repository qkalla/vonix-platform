import { Redirect } from "expo-router";
import React from "react";
import { APP_VARIANT } from "@/services/appVariant";
import { useAuthState } from "@/services/authState";

export default function AppEntry() {
  const auth = useAuthState();
  if (APP_VARIANT === "business") return <Redirect href="/driver" />;
  if (auth.deactivated) return <Redirect href="/account-deactivated" />;
  return <Redirect href={auth.status === "signedIn" ? "/(tabs)" : "/welcome"} />;
}
