import {
  DarkTheme,
  DefaultTheme,
  Stack,
  ThemeProvider,
  useRouter,
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useMemo, useState } from "react";
import "react-native-reanimated";
import "react-native-get-random-values";

import Layout from "@/components/Layout";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";
import { ConnectivityBanner } from "@/services/connectivity";
import { View } from "react-native";
import { subscribeToPartnerSessionExpired } from "@/services/partnerAuth";
import { registerTripPushToken } from "@/services/pushRegistration";

const STARTUP_FAILSAFE_MS = 3_000;

function hideNativeSplash(): void {
  try {
    void SplashScreen.hideAsync().catch((cause: unknown) => {
      console.error("Could not hide the native splash screen.", cause);
    });
  } catch (cause) {
    console.error("Could not hide the native splash screen.", cause);
  }
}

void SplashScreen.preventAutoHideAsync().catch((cause: unknown) => {
  console.error("Could not keep the native splash screen visible during startup.", cause);
});

export default function RootLayout() {
  return (
    <Layout>
      <StartupFlow />
    </Layout>
  );
}

function StartupFlow() {
  const [startupComplete, setStartupComplete] = useState(false);
  const { appearanceLoaded } = useAppTheme();
  const completeStartup = useCallback(() => setStartupComplete(true), []);

  useEffect(() => {
    const failsafe = setTimeout(() => {
      console.warn("Startup exceeded three seconds; opening Vonix without waiting for optional initialization.");
      hideNativeSplash();
      setStartupComplete(true);
    }, STARTUP_FAILSAFE_MS);

    return () => clearTimeout(failsafe);
  }, []);

  useEffect(() => {
    if (appearanceLoaded) {
      hideNativeSplash();
      void registerTripPushToken();
    }
  }, [appearanceLoaded]);

  if (startupComplete) return <ThemedNavigation />;
  if (!appearanceLoaded) return null;
  return <AnimatedSplash onComplete={completeStartup} />;
}

function ThemedNavigation() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  useEffect(
    () =>
      subscribeToPartnerSessionExpired(() => {
        router.replace("/driver");
      }),
    [router],
  );
  const navigationTheme = useMemo(() => {
    const base = darkMode ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: darkMode ? "#60A5FA" : "#2563EB",
        background: darkMode ? "#0A0A0A" : "#F7F7F7",
        card: darkMode ? "#151515" : "#FFFFFF",
        text: darkMode ? "#FFFFFF" : "#0F172A",
        border: darkMode ? "#2A3242" : "#E2E8F0",
        notification: darkMode ? "#C35B6C" : "#8E2638",
      },
    };
  }, [darkMode]);

  return (
    <ThemeProvider value={navigationTheme}>
      <View style={{ flex: 1 }}>
        <ConnectivityBanner />
        <Stack
          screenOptions={{
            headerShown: false,
            title: "VONIX",
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          {!IS_BUSINESS_APP ? (
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen name="services" options={{ headerShown: false }} />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen
              name="ride-selection"
              options={{ headerShown: false }}
            />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen name="delivery" options={{ headerShown: false }} />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen name="cargo" options={{ headerShown: false }} />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen
              name="reserve"
              options={{ headerShown: false, presentation: "modal" }}
            />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen name="map" options={{ headerShown: false }} />
          ) : null}
          {!IS_BUSINESS_APP ? (
            <Stack.Screen
              name="location-picker"
              options={{ headerShown: false, presentation: "card" }}
            />
          ) : null}
          <Stack.Screen name="settings" options={{ headerShown: false }} />
          <Stack.Screen name="support" options={{ headerShown: false }} />
          <Stack.Screen
            name="whatsapp-otp"
            options={{ headerShown: false, presentation: "modal" }}
          />
          {IS_BUSINESS_APP ? (
            <Stack.Screen name="verification" options={{ headerShown: false }} />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen name="driver" options={{ headerShown: false }} />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen name="restaurant" options={{ headerShown: false }} />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="restaurant-manager"
              options={{ headerShown: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen name="moped" options={{ headerShown: false }} />
          ) : null}
          <Stack.Screen
            name="+not-found"
            options={{ headerShown: false, title: "VONIX" }}
          />
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="driver-dashboard"
              options={{ headerShown: false }}
            />
          ) : null}
        </Stack>
      </View>
    </ThemeProvider>
  );
}
