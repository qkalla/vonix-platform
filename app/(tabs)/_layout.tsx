import { Redirect, Tabs, useFocusEffect, usePathname, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useTokens } from "@/components/ui/useTokens";
import { useLanguage } from "@/services/language";
import { getCustomerOrders, isActiveCustomerOrder } from "@/services/vonixApi";
import { isExplicitlySignedOut, useAuthState } from "@/services/authState";
import {
  loadDraftBaskets,
  purgeExpiredDraftBaskets,
} from "@/services/draftBaskets";
import { BottomPillNav, BottomPillNavItem, BottomPillNavScope } from "@/components/ui/BottomPillNav";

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
      if (state === "active") {
        void refresh();
      }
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
  const pathname = usePathname();

  const isFoodPath =
    pathname === "/food" ||
    pathname.includes("/services/food") ||
    pathname.includes("/services/restaurants");
  const isMarketPath =
    pathname === "/market" ||
    pathname.includes("/services/markets") ||
    pathname.includes("/services/shops");

  const activeKey = useMemo(() => {
    if (pathname === "/account" || pathname.startsWith("/account/")) return "account";
    if (isFoodPath) return "contextual";
    if (isMarketPath) return "contextual";
    if (pathname === "/search") return "search";
    if (pathname === "/basket" || pathname === "/activity") return "orders";
    return "home";
  }, [pathname, isFoodPath, isMarketPath]);

  const navScope = useMemo<BottomPillNavScope>(() => {
    if (isFoodPath) return "food";
    if (isMarketPath) return "market";
    return undefined;
  }, [isFoodPath, isMarketPath]);

  const items = useMemo<BottomPillNavItem[]>(
    () => [
      {
        key: "home",
        label: t("tabs.home"),
        icon: "home-outline",
        activeIcon: "home",
        href: "/",
      },
      {
        key: "contextual",
        label: navScope === "food" ? t("tabs.food") : t("tabs.market"),
        icon: navScope === "food" ? "restaurant-outline" : "storefront-outline",
        activeIcon: navScope === "food" ? "restaurant" : "storefront",
        href: navScope === "food" ? "/food" : "/market",
      },
      {
        key: "search",
        label: t("tabs.search"),
        icon: "search-outline",
        activeIcon: "search",
        href: "/search",
      },
      {
        key: "orders",
        label: t("tabs.orders"),
        icon: "receipt-outline",
        activeIcon: "receipt",
        href: "/activity",
      },
      {
        key: "account",
        label: t("tabs.account"),
        icon: "person-outline",
        activeIcon: "person",
        href: "/account",
      },
    ],
    [navScope, t],
  );

  useEffect(() => {
    void purgeExpiredDraftBaskets().catch(() => undefined);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void purgeExpiredDraftBaskets().catch(() => undefined);
      }
    });
    return () => subscription.remove();
  }, []);

  if (IS_BUSINESS_APP) return <Redirect href="/driver" />;

  // The native expo-router tab bar is hidden: BottomPillNav (below) is the single
  // shared floating pill bar used identically on every top-level screen (Home,
  // Stores/Market, Food/Restaurants, Search, Orders/Basket, Account/Personal),
  // including Personal/Account — it is never hidden and never duplicated.
  return (
    <View style={styles.root}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: tokens.colors.ink,
          tabBarInactiveTintColor: tokens.colors.muted,
          tabBarStyle: {
            display: "none",
            height: 0,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: t("tabs.home"),
            tabBarButtonTestID: "tab-home",
            tabBarAccessibilityLabel: t("tabs.home"),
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
            tabBarButtonTestID: "tab-food",
            tabBarAccessibilityLabel: t("tabs.food"),
          }}
        />
        <Tabs.Screen
          name="market"
          options={{
            href: pathname === "/food" ? null : undefined,
            title: t("tabs.market"),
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
            tabBarAccessibilityLabel: t("tabs.account"),
          }}
        />
        <Tabs.Screen name="profile" options={{ href: null }} />
        <Tabs.Screen name="services" options={{ href: null }} />
      </Tabs>
      <BottomPillNav
        items={items}
        activeKey={activeKey}
        scope={navScope}
        onSelect={(_key, href) => void router.navigate(href)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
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
