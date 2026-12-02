import { DarkPalette, LightPalette } from "@/constants/tokens";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFonts } from "expo-font";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import "react-native-reanimated";
import "react-native-get-random-values";

import Layout from "@/components/Layout";
import { AnimatedSplash } from "@/components/AnimatedSplash";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";
import { ConnectionRecoveryBanner } from "@/components/ConnectionRecoveryBanner";
import { VonixErrorBoundary } from "@/components/VonixErrorBoundary";
import { CompletedRideRatingHost } from "@/components/CompletedRideRatingHost";
import { View } from "react-native";
import { markSplashHidden } from "@/components/ui/useSplashEntrance";
import { subscribeToPartnerSessionExpired } from "@/services/partnerAuth";
import { registerTripPushToken } from "@/services/pushRegistration";
import { installGlobalErrorHandler } from "@/services/errorHandler";
import { initializeFirebaseSafely } from "@/services/firebase";
import { whenAppReady } from "@/services/startup";
import { AuthGateSheet } from "@/components/AuthGateSheet";
import { Toast } from "@/components/ui";
import {
  initAuthState,
  markSignedOut,
  refreshAuthState,
  useAuthState,
} from "@/services/authState";
import { consumePendingIntent } from "@/services/pendingIntent";
import { subscribeAccountEvents } from "@/services/accountEvents";
import { performLogout } from "@/services/logout";
import { useUiText } from "@/components/ui/i18n";

/* Install the global JS error handler before anything renders so an uncaught
 * mount-time exception is reported non-fatally instead of being forwarded to
 * RCTExceptionsManager.reportFatal, which aborts the process with SIGABRT. */
installGlobalErrorHandler();

const BOOT_FAILSAFE_MS = 3_000;
const SPLASH_FAILSAFE_MS = 14_000;

function hideNativeSplash(): void {
  markSplashHidden();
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
      <VonixErrorBoundary>
        <StartupFlow />
      </VonixErrorBoundary>
    </Layout>
  );
}

type StartupPhase = "boot" | "splash" | "done";

function StartupFlow() {
  const [phase, setPhase] = useState<StartupPhase>("boot");
  const { appearanceLoaded } = useAppTheme();
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const [readyPromise] = useState(() => whenAppReady());
  const resourcesReady = appearanceLoaded && (fontsLoaded || Boolean(fontError));

  useEffect(() => {
    void Promise.resolve().then(() => {
      if (phase !== "boot" || !resourcesReady) return;
      hideNativeSplash();
      void registerTripPushToken();
    // Firebase is configured natively (FirebaseApp.configure in AppDelegate
    // reads GoogleService-Info.plist). The JS-side init below is defensive:
    // it never throws, so a missing/delayed native config cannot abort launch.
      void (async () => {
        try {
          await initializeFirebaseSafely();
        } catch (cause) {
          console.error("Firebase initialization is unavailable; continuing without it.", cause);
        }
      })();
      setPhase("splash");
    });
  }, [phase, resourcesReady]);

  useEffect(() => {
    if (fontError) {
      console.error("Could not load Vonix Inter fonts; continuing with the system font.", fontError);
    }
  }, [fontError]);

  useEffect(() => {
    const failsafe = setTimeout(() => {
      if (phase !== "boot") return;
      if (!fontsLoaded && !fontError) {
        console.error("Inter font loading exceeded three seconds; continuing with the system font.");
      }
      if (!appearanceLoaded) {
        console.warn("Appearance loading exceeded three seconds; continuing with the system theme.");
      }
      console.warn("Startup exceeded three seconds; opening Vonix without waiting for optional initialization.");
      hideNativeSplash();
      setPhase("splash");
    }, BOOT_FAILSAFE_MS);

    return () => clearTimeout(failsafe);
  }, [appearanceLoaded, fontError, fontsLoaded, phase]);

  useEffect(() => {
    const failsafe = setTimeout(() => {
      console.warn("App readiness check exceeded the splash window; continuing anyway.");
      setPhase("done");
    }, SPLASH_FAILSAFE_MS);
    return () => clearTimeout(failsafe);
  }, []);

  if (phase === "done") return <ThemedNavigation />;
  if (phase === "splash") {
    return <AnimatedSplash ready={readyPromise} onComplete={() => setPhase("done")} />;
  }
  return null;
}

function ThemedNavigation() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const auth = useAuthState();
  const [welcomeBack, setWelcomeBack] = useState(false);
  const prevAuthStatus = useRef(auth.status);
  const welcomeBackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void initAuthState();
  }, []);

  useEffect(
    () =>
      subscribeToPartnerSessionExpired(() => {
        router.replace("/driver");
      }),
    [router],
  );

  useEffect(
    () =>
      subscribeAccountEvents((code) => {
        if (code === "ACCOUNT_SUSPENDED") {
          void performLogout({ deactivate: true }).then(() => {
            router.replace("/account-deactivated" as never);
          });
        } else if (code === "UNAUTHORIZED") {
          markSignedOut();
        } else if (code === "SIGNED_IN") {
          void refreshAuthState();
        }
      }),
    [router],
  );

  useEffect(() => {
    const wasSignedOut =
      prevAuthStatus.current === "signedOut" || prevAuthStatus.current === "loading";
    prevAuthStatus.current = auth.status;
    if (!wasSignedOut || auth.status !== "signedIn") return;
    void (async () => {
      const intent = await consumePendingIntent().catch(() => null);
      if (intent?.returnTo) {
        router.push(intent.returnTo as never);
      }
      setWelcomeBack(true);
      if (welcomeBackTimer.current) clearTimeout(welcomeBackTimer.current);
      welcomeBackTimer.current = setTimeout(() => setWelcomeBack(false), 4000);
    })();
  }, [auth.status, router]);
  const navigationTheme = useMemo(() => {
    const base = darkMode ? DarkTheme : DefaultTheme;
    const palette = darkMode ? DarkPalette : LightPalette;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: darkMode ? palette.primaryLight : palette.primary,
        background: palette.background,
        card: palette.surface,
        text: palette.text,
        border: palette.border,
        notification: palette.burgundy,
      },
      fonts: {
        regular: { fontFamily: "Inter_400Regular", fontWeight: "400" as const },
        medium: { fontFamily: "Inter_500Medium", fontWeight: "500" as const },
        bold: { fontFamily: "Inter_700Bold", fontWeight: "700" as const },
        heavy: { fontFamily: "Inter_700Bold", fontWeight: "700" as const },
      },
    };
  }, [darkMode]);

  return (
    <ThemeProvider value={navigationTheme}>
      <View style={{ flex: 1 }}>
        <ConnectionRecoveryBanner />
        <VonixErrorBoundary>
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
            <Stack.Screen name="account/assist" options={{ headerShown: false }} />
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
        </VonixErrorBoundary>
        <CompletedRideRatingHost />
        <AuthGateSheet />
        <Toast
          visible={welcomeBack}
          tone="success"
          message={tt("ui.welcomeBack")}
          style={{ position: "absolute", top: 60, alignSelf: "center" }}
        />
      </View>
    </ThemeProvider>
  );
}
