import { AppText as Text } from "@/components/ui";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, StyleSheet, View } from "react-native";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { whenDestinationReady } from "@/services/startup";

/* expo-video is an optional native module — dev clients built before it was
 * added must fall back to the static PNG splash instead of crashing. */
const expoVideo = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-video") as typeof import("expo-video");
  } catch {
    return null;
  }
})();

const SPLASH_VIDEO_SOURCE = IS_BUSINESS_APP
  ? {
      light: require("../assets/video/vonix_business_loading_light.mp4"),
      dark: require("../assets/video/vonix_business_loading_dark.mp4"),
    }
  : {
      light: require("../assets/video/vonix_ride_loading_light.mp4"),
      dark: require("../assets/video/vonix_ride_loading_dark.mp4"),
    };

const BUSINESS_LOGO_SOURCE = {
  light: require("../assets/images/business-logo-light.png"),
  dark: require("../assets/images/business-logo-dark.png"),
};

const SPLASH_FADE_MS = 320;
const SPLASH_MAX_MS = 12_000;

/** Matches the first frame of each app's loading video and the native
 * LaunchScreen background so the handoff is seamless. */
function splashBackground(darkMode: boolean): string {
  if (IS_BUSINESS_APP) return darkMode ? "#0C305C" : "#DEEDFA";
  return darkMode ? "#0B0F17" : "#FFFFFF";
}

/**
 * Tracks whether the resolved destination screen has mounted, finished its
 * initial load, and completed a layout pass. Bounded by the same hard cap
 * as the readiness gate so a screen that never reports can never trap the
 * user on the splash.
 */
function useDestinationReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void whenDestinationReady().then(() => {
      if (alive) setReady(true);
    });
    const failsafe = setTimeout(() => {
      if (alive) setReady(true);
    }, SPLASH_MAX_MS);
    return () => {
      alive = false;
      clearTimeout(failsafe);
    };
  }, []);
  return ready;
}

/**
 * Resolves true once the startup readiness promise settles. There is no
 * artificial minimum duration — the splash lifts the moment real work is
 * done (or the hard cap failsafe fires).
 */
function useStartupReady(ready: Promise<void> | undefined): boolean {
  const [done, setDone] = useState(!ready);
  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    void ready.then(
      () => alive && setDone(true),
      () => alive && setDone(true),
    );
    return () => {
      alive = false;
    };
  }, [ready]);
  useEffect(() => {
    const cap = setTimeout(() => setDone(true), SPLASH_MAX_MS);
    return () => clearTimeout(cap);
  }, []);
  return done;
}

/** Fades the splash out once `canFinish` is true, then reports completion. */
function useSplashFade(
  canFinish: boolean,
  opacity: Animated.Value,
  onComplete: () => void,
): void {
  useEffect(() => {
    if (!canFinish) return undefined;
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: SPLASH_FADE_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) onComplete();
    });
    return () => fade.stop();
  }, [canFinish, onComplete, opacity]);
}

function VideoSplash({
  darkMode,
  canFinish,
  onComplete,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onComplete: () => void;
}) {
  const ExpoVideo = expoVideo as NonNullable<typeof expoVideo>;
  const player = ExpoVideo.useVideoPlayer(
    darkMode ? SPLASH_VIDEO_SOURCE.dark : SPLASH_VIDEO_SOURCE.light,
    (instance) => {
      instance.muted = true;
      instance.loop = true;
      instance.play();
    },
  );
  const [opacityProgress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(opacityProgress, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [opacityProgress]);

  useSplashFade(canFinish, opacityProgress, onComplete);

  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: "100%",
          height: "100%",
          borderRadius: 0,
          margin: 0,
          padding: 0,
          opacity: opacityProgress,
          backgroundColor: splashBackground(darkMode),
        },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel={IS_BUSINESS_APP ? "Loading Vonix Business" : "Loading Vonix"}
    >
      <ExpoVideo.VideoView
        player={player}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: "100%",
          height: "100%",
          borderRadius: 0,
          margin: 0,
          padding: 0,
        }}
        contentFit="cover"
        nativeControls={false}
      />
    </Animated.View>
  );
}

function CustomerLogoSplash({
  darkMode,
  canFinish,
  onComplete,
  tokens,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onComplete: () => void;
  tokens: DesignTokens;
}) {
  const [opacityProgress] = useState(() => new Animated.Value(0));
  const [scaleProgress] = useState(() => new Animated.Value(0.82));

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacityProgress, {
        toValue: 1,
        duration: 560,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scaleProgress, {
        toValue: 1,
        friction: 7,
        tension: 60,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacityProgress, scaleProgress]);

  useSplashFade(canFinish, opacityProgress, onComplete);

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: opacityProgress,
          backgroundColor: splashBackground(darkMode),
          alignItems: "center",
          justifyContent: "center",
        },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Vonix"
    >
      <Animated.Image
        source={require("../assets/images/LOGOVONIX.jpeg")}
        resizeMode="contain"
        style={[
          { width: 240, height: 254, transform: [{ scale: scaleProgress }] },
        ]}
      />
      <ActivityIndicator
        color={tokens.colors.blue}
        size="small"
        style={{ marginTop: tokens.spacing.lg }}
      />
    </Animated.View>
  );
}

function BusinessSplash({
  darkMode,
  canFinish,
  onComplete,
  tokens,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onComplete: () => void;
  tokens: DesignTokens;
}) {
  const [opacityProgress] = useState(() => new Animated.Value(0));
  const [scaleProgress] = useState(() => new Animated.Value(0.86));

  useEffect(() => {
    const entrance = Animated.parallel([
      Animated.timing(opacityProgress, {
        toValue: 1,
        duration: 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scaleProgress, {
        toValue: 1,
        friction: 8,
        tension: 55,
        useNativeDriver: true,
      }),
    ]);
    let breathe: Animated.CompositeAnimation | null = null;
    entrance.start(({ finished }) => {
      if (!finished) return;
      // Gentle breathing loop on the emblem while startup work runs.
      breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(scaleProgress, {
            toValue: 1.025,
            duration: 1100,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scaleProgress, {
            toValue: 1,
            duration: 1100,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      breathe.start();
    });
    return () => {
      entrance.stop();
      breathe?.stop();
    };
  }, [opacityProgress, scaleProgress]);

  useSplashFade(canFinish, opacityProgress, onComplete);

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: opacityProgress,
          backgroundColor: splashBackground(darkMode),
          alignItems: "center",
          justifyContent: "center",
        },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Vonix Business"
    >
      <Animated.View
        style={{
          alignItems: "center",
          transform: [{ scale: scaleProgress }],
        }}
      >
        <Animated.Image
          source={
            darkMode
              ? BUSINESS_LOGO_SOURCE.dark
              : BUSINESS_LOGO_SOURCE.light
          }
          resizeMode="contain"
          style={{ width: 220, height: 175 }}
          accessibilityLabel="Vonix Business logo"
        />
        <ActivityIndicator
          color={tokens.colors.blue}
          size="small"
          style={{ marginTop: tokens.spacing.xl }}
        />
        <Text
          style={{
            color: tokens.colors.muted,
            fontSize: tokens.typography.caption.fontSize,
            fontWeight: "600",
            letterSpacing: 0.4,
            marginTop: tokens.spacing.sm,
          }}
        >
          Preparing your workspace
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

export function AnimatedSplash({
  onComplete,
  ready,
}: {
  onComplete: () => void;
  ready?: Promise<void>;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const destinationReady = useDestinationReady();
  const startupDone = useStartupReady(ready);
  // Pure readiness gate: startup tasks + destination content + first layout.
  // The only timers are hard failsafes so a dead network can never trap.
  const canFinish = startupDone && destinationReady;

  if (expoVideo) {
    return (
      <VideoSplash
        darkMode={darkMode}
        canFinish={canFinish}
        onComplete={onComplete}
      />
    );
  }

  if (!IS_BUSINESS_APP) {
    return (
      <CustomerLogoSplash
        darkMode={darkMode}
        canFinish={canFinish}
        onComplete={onComplete}
        tokens={tokens}
      />
    );
  }

  return (
    <BusinessSplash
      darkMode={darkMode}
      canFinish={canFinish}
      onComplete={onComplete}
      tokens={tokens}
    />
  );
}
