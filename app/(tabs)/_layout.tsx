import { Redirect, Tabs } from "expo-router";
import React from "react";
import { StyleSheet } from "react-native";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { Ionicons } from "@expo/vector-icons";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";

export default function TabLayout() {
  const tokens = useTokens();
  const { t } = useLanguage();
  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: tokens.colors.primary,
        tabBarInactiveTintColor: tokens.colors.textMuted,
        tabBarStyle: {
          backgroundColor: tokens.colors.background,
          borderTopColor: tokens.colors.divider,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: tokens.sizes.bottomNavHeight + 10,
          paddingTop: 8,
          paddingBottom: 8,
        },
        tabBarLabelStyle: {
          fontFamily: tokens.fonts.medium,
          fontSize: 12,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("tabs.home"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          title: t("tabs.orders"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="receipt-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen
        name="account"
        options={{
          title: t("tabs.account"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="services" options={{ href: null }} />
    </Tabs>
  );
}
