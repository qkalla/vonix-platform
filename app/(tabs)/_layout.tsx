import { Redirect, Tabs, useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { getCustomerOrders, isActiveCustomerOrder } from "@/services/vonixApi";
import { useAuthState } from "@/services/authState";

function OrdersTabIcon({ color, size }: { color: import("react-native").ColorValue; size: number }) {
  const tokens = useTokens();
  const [count, setCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void getCustomerOrders(20)
        .then((orders) => {
          if (active) setCount(orders.filter((order) => isActiveCustomerOrder(order.status)).length);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <View style={styles.iconWrap}>
      <Ionicons name="receipt-outline" size={size} color={color} />
      {count > 0 ? (
        <View style={[styles.badge, { backgroundColor: tokens.colors.blue }]}>
          <View style={styles.badgeInner} />
        </View>
      ) : null}
    </View>
  );
}

export default function TabLayout() {
  const tokens = useTokens();
  const { t } = useLanguage();
  const router = useRouter();
  const auth = useAuthState();
  const signedIn = auth.status === "signedIn";
  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: tokens.colors.blue,
        tabBarInactiveTintColor: tokens.colors.textMuted,
        tabBarStyle: {
          height: 64,
          paddingTop: 6,
          paddingBottom: 8,
          backgroundColor: tokens.colors.background,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tokens.colors.divider,
        },
        tabBarLabelStyle: {
          fontFamily: tokens.fonts.medium,
          fontSize: 11,
          fontWeight: "500",
        },
        tabBarItemStyle: { gap: 2 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("tabs.home"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home-outline" size={size} color={color} />
          ),
          tabBarButtonTestID: "tab-home",
          tabBarAccessibilityLabel: t("tabs.home"),
          tabBarStyle: { display: "none" },
          tabBarShowLabel: false,
        }}
        listeners={{
          tabPress: () => {
            router.navigate("/(tabs)");
          },
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{
          href: signedIn ? undefined : null,
          title: t("tabs.orders"),
          tabBarIcon: ({ color, size }) => <OrdersTabIcon color={color} size={size} />,
          tabBarAccessibilityLabel: t("tabs.orders"),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t("tabs.account"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
          tabBarAccessibilityLabel: t("tabs.account"),
        }}
      />
      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen name="services" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconWrap: { width: 26, height: 24, alignItems: "center", justifyContent: "center" },
  badge: {
    position: "absolute",
    top: -1,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeInner: { width: 5, height: 5, borderRadius: 3, backgroundColor: "#FFFFFF" },
});
