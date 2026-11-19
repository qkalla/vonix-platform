import { Redirect, Tabs } from "expo-router";
import React from "react";
import { IS_BUSINESS_APP } from "@/services/appVariant";

export default function TabLayout() {
  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { display: "none" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: "Home" }}
      />
      <Tabs.Screen name="services" options={{ href: null }} />
      <Tabs.Screen name="activity" options={{ href: null }} />
      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen name="account" options={{ href: null }} />
    </Tabs>
  );
}
