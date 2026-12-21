import { Redirect, Tabs, useFocusEffect, usePathname, useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { getCustomerOrders, isActiveCustomerOrder } from "@/services/vonixApi";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import {
  loadDraftBaskets,
  purgeExpiredDraftBaskets,
} from "@/services/draftBaskets";

function OrdersTabIcon({ color, size }: { color: import("react-native").ColorValue; size: number }) {
  const tokens = useTokens();
  const auth = useAuthState();
  const [count, setCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (auth.status !== "signedIn" || auth.isGuest || auth.deactivated || isExplicitlySignedOut()) {
        setCount(0);
        return () => undefined;
      }
      let active = true;
      void getCustomerOrders(20)
        .then((orders) => {
          if (active) setCount(orders.filter((order) => isActiveCustomerOrder(order.status)).length);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [auth.deactivated, auth.isGuest, auth.status]),
  );

  return (
    <View style={styles.iconWrap}>
      <Ionicons name="receipt-outline" size={size} color={color} />
      {count > 0 ? (
        <View style={[styles.badge, { backgroundColor: tokens.colors.ink }]}>
          <View style={styles.badgeInner} />
        </View>
      ) : null}
    </View>
  );
}

function BasketTabIcon({ color, size }: { color: import("react-native").ColorValue; size: number }) {
  const tokens = useTokens();
  const auth = useAuthState();
  const [count, setCount] = useState(0);

  const refresh = useCallback(() => {
    let active = true;
    void loadDraftBaskets()
      .then((baskets) => {
        if (active) {
          setCount(baskets.reduce((sum, basket) => sum + basket.itemCount, 0));
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(refresh);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  return (
    <View style={styles.iconWrap}>
      <Ionicons name="basket-outline" size={size} color={color} />
      {count > 0 && auth.status === "signedIn" ? (
        <View style={[styles.badge, { backgroundColor: tokens.colors.ink }]}>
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
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  // Context tab bar: visible on Food hub, Market hub, and Personal/Account.
  // On Food screens the Market tab is removed (and vice versa) via href below.
  const showTabBar =
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/food" ||
    pathname === "/market" ||
    pathname.includes("/services/food") ||
    pathname.includes("/services/markets");

  useEffect(() => {
    void purgeExpiredDraftBaskets().catch(() => undefined);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void purgeExpiredDraftBaskets().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, []);

  const bottomPad = Math.max(insets.bottom, 10);

  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: tokens.colors.ink,
        tabBarInactiveTintColor: tokens.colors.muted,
        tabBarStyle: {
          display: showTabBar ? "flex" : "none",
          // No fixed height — let it size naturally with internal padding
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 10),
          paddingHorizontal: 16,
          backgroundColor: tokens.colors.surface,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: tokens.colors.border,
        },
        tabBarLabelStyle: {
          fontFamily: tokens.fonts.medium,
          fontSize: 11,
          fontWeight: "500",
          lineHeight: 14,
        },
        tabBarItemStyle: { 
          flex: 1, 
          minWidth: 0, 
          minHeight: 48, 
          alignItems: "center", 
          justifyContent: "center", 
          paddingHorizontal: 4, 
          gap: 3 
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
        name="food"
        options={{
          href: pathname === "/market" ? null : undefined,
          title: t("tabs.food"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="restaurant-outline" size={size} color={color} />
          ),
          tabBarButtonTestID: "tab-food",
          tabBarAccessibilityLabel: t("tabs.food"),
        }}
      />
      <Tabs.Screen
        name="market"
        options={{
          href: pathname === "/food" ? null : undefined,
          title: t("tabs.market"),
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="storefront-outline" size={size} color={color} />
          ),
          tabBarButtonTestID: "tab-market",
          tabBarAccessibilityLabel: t("tabs.market"),
        }}
      />
      <Tabs.Screen
        name="basket"
        options={{
          title: t("tabs.basket"),
          tabBarIcon: ({ color, size }) => <BasketTabIcon color={color} size={size} />,
          tabBarAccessibilityLabel: t("tabs.basket"),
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
