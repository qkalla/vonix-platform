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
import { ConnectionRecoveryBanner } from "@/components/ConnectionRecoveryBanner";
import { VonixErrorBoundary } from "@/components/VonixErrorBoundary";
import { ActiveRidePill } from "@/components/ride/ActiveRidePill";
import { CompletedRideRatingHost } from "@/components/CompletedRideRatingHost";
import { View } from "react-native";
import { markSplashHidden } from "@/components/ui/useSplashEntrance";
import { subscribeToPartnerSessionExpired } from "@/services/partnerAuth";
import { registerTripPushToken } from "@/services/pushRegistration";
import { installUnhandledRejectionHandler } from "@/services/errorHandler";
import { initializeFirebaseSafely } from "@/services/firebase";
import { whenAppReady } from "@/services/startup";
import { AuthGateSheet } from "@/components/AuthGateSheet";
import { AppLifecycleGate } from "@/components/AppLifecycleGate";
import { SecurityChallengeHost } from "@/components/SecurityChallengeHost";
import { CelebrationOverlay } from "@/components/CelebrationOverlay";
import { AnnouncementPopup } from "@/components/AnnouncementPopup";
import { Toast } from "@/components/ui";
import {
  initAuthState,
  isExplicitlySignedOut,
  markSignedOut,
  refreshAuthState,
  useAuthState,
} from "@/services/authState";
import { resolveWelcomeBackDraftResume } from "@/services/welcomeBack";
import { subscribeAccountEvents } from "@/services/accountEvents";
import { signOut } from "@/services/logout";
import {
  initAppLifecycle,
  registerForegroundRefresher,
} from "@/services/appLifecycle";
import { invalidateFoodCache } from "@/services/foodOrders";
import { useUiText } from "@/components/ui/i18n";
import { useAppTheme } from "@/services/theme";

/* Install the global JS error handler before anything renders so an uncaught
 * mount-time exception is reported non-fatally instead of being forwarded to
 * RCTExceptionsManager.reportFatal, which aborts the process with SIGABRT. */
installUnhandledRejectionHandler();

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

function StartupFlow() {
  const [startupComplete, setStartupComplete] = useState(false);
  const [, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const [readyPromise] = useState(() => whenAppReady());

  useEffect(() => {
    void registerTripPushToken();
    void (async () => {
      try {
        await initializeFirebaseSafely();
      } catch (cause) {
        console.error("Firebase initialization is unavailable; continuing without it.", cause);
      }
    })();
  }, []);

  useEffect(() => {
    if (fontError) {
      console.error("Could not load Vonix Inter fonts; continuing with the system font.", fontError);
    }
  }, [fontError]);

  if (startupComplete) return <ThemedNavigation />;
  return (
    <AnimatedSplash
      ready={readyPromise}
      onFirstFrame={hideNativeSplash}
      onComplete={() => setStartupComplete(true)}
    />
  );
}

function ThemedNavigation() {
  const router = useRouter();
  const { darkMode } = useAppTheme();
  const { tt } = useUiText();
  const auth = useAuthState();
  const [welcomeBack, setWelcomeBack] = useState(false);
  const [sessionRevokedNotice, setSessionRevokedNotice] = useState(false);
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
        if (code === "ACCOUNT_SUSPENDED" || code === "ACCOUNT_DEACTIVATED") {
          void signOut({ deactivate: true }).then(() => {
            router.replace("/account-deactivated" as never);
          }).catch(() => undefined);
        } else if (code === "SESSION_REVOKED") {
          // An OPS/user disconnect on another device. Tokens are already wiped
          // by the API layer; send the user to sign in with a localized notice.
          setWelcomeBack(false);
          if (welcomeBackTimer.current) {
            clearTimeout(welcomeBackTimer.current);
            welcomeBackTimer.current = null;
          }
          markSignedOut();
          setSessionRevokedNotice(true);
          setTimeout(() => setSessionRevokedNotice(false), 6000);
          router.replace("/welcome" as never);
        } else if (code === "UNAUTHORIZED") {
          setWelcomeBack(false);
          if (welcomeBackTimer.current) {
            clearTimeout(welcomeBackTimer.current);
            welcomeBackTimer.current = null;
          }
          markSignedOut();
        } else if (code === "SIGNED_IN") {
          if (!isExplicitlySignedOut()) {
            void refreshAuthState();
          }
        }
      }),
    [router],
  );

  useEffect(() => {
    const wasSignedOut =
      prevAuthStatus.current === "signedOut" || prevAuthStatus.current === "loading";
    prevAuthStatus.current = auth.status;
    if (auth.status !== "signedIn") {
      if (welcomeBackTimer.current) {
        clearTimeout(welcomeBackTimer.current);
        welcomeBackTimer.current = null;
      }
      return;
    }
    if (!wasSignedOut) return;
    let active = true;
    void (async () => {
      const resolution = await resolveWelcomeBackDraftResume({ auth }).catch(() => ({
        showBanner: false,
        returnTo: null,
      }));
      if (!active || !resolution.showBanner) return;
      if (resolution.returnTo) {
        router.push(resolution.returnTo as never);
      }
      setWelcomeBack(true);
      if (welcomeBackTimer.current) clearTimeout(welcomeBackTimer.current);
      welcomeBackTimer.current = setTimeout(() => setWelcomeBack(false), 4000);
    })();
    return () => {
      active = false;
    };
  }, [auth, router]);

  useEffect(() => {
    return () => {
      if (welcomeBackTimer.current) {
        clearTimeout(welcomeBackTimer.current);
        welcomeBackTimer.current = null;
      }
    };
  }, []);

  // Foreground resume: the lifecycle manager refreshes live pricing,
  // branch availability and order state on every return to foreground,
  // rotates the session after 2+ minutes backgrounded, and soft-restarts
  // after 20+ minutes so stale sessions never persist.
  useEffect(() => {
    initAppLifecycle();
    return registerForegroundRefresher(() => invalidateFoodCache());
  }, []);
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
            <Stack.Screen
              name="(tabs)"
              options={{ headerShown: false, gestureEnabled: false }}
            />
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
            options={{ headerShown: false, presentation: "card" }}
          />
          {IS_BUSINESS_APP ? (
            <Stack.Screen name="verification" options={{ headerShown: false }} />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="driver"
              options={{ headerShown: false, gestureEnabled: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="restaurant"
              options={{ headerShown: false, gestureEnabled: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="restaurant-manager"
              options={{ headerShown: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="courier-dispatch"
              options={{ headerShown: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="moped"
              options={{ headerShown: false, gestureEnabled: false }}
            />
          ) : null}
          {IS_BUSINESS_APP ? (
            <Stack.Screen
              name="dashboard/index"
              options={{ headerShown: false, gestureEnabled: false }}
            />
          ) : null}
          <Stack.Screen
            name="+not-found"
            options={{ headerShown: false, title: "VONIX" }}
          />
        </Stack>
        </VonixErrorBoundary>
        <CompletedRideRatingHost />
        <ActiveRidePill />
        <AuthGateSheet />
        <AppLifecycleGate />
        <SecurityChallengeHost />
        <CelebrationOverlay />
        <AnnouncementPopup />
        <Toast
          visible={welcomeBack && auth.status === "signedIn"}
          tone="success"
          message={tt("ui.welcomeBack")}
          style={{ position: "absolute", top: 60, alignSelf: "center" }}
        />
        <Toast
          visible={sessionRevokedNotice}
          tone="warning"
          message={tt("ui.sessionRevoked")}
          style={{ position: "absolute", top: 60, alignSelf: "center" }}
        />
      </View>
    </ThemeProvider>
  );
}
