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

const SPLASH_VIDEO_SOURCE = {
  light: require("../assets/video/vonix_ride_loading_light.mp4"),
  dark: require("../assets/video/vonix_ride_loading_dark.mp4"),
};

const SPLASH_FADE_MS = 320;
const SPLASH_MAX_MS = 12_000;

/**
 * Tracks whether the resolved destination screen has mounted and finished
 * its initial load. Bounded by the same hard cap as the readiness gate so a
 * screen that never reports can never trap the user on the splash.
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
 * Gates splash completion on two conditions: the intro animation has run its
 * minimum duration AND the app reports ready (persisted state hydrated,
 * session verified). A hard cap guarantees the splash can never trap the app.
 */
function useSplashGate(
  minDurationMs: number,
  ready: Promise<void> | undefined,
  enabled = true,
): boolean {
  const [elapsed, setElapsed] = useState(false);
  const [readyDone, setReadyDone] = useState(!ready);

  useEffect(() => {
    const timer = setTimeout(() => setElapsed(true), minDurationMs);
    return () => clearTimeout(timer);
  }, [minDurationMs]);

  useEffect(() => {
    if (!ready) return undefined;
    let alive = true;
    void ready.then(
      () => alive && setReadyDone(true),
      () => alive && setReadyDone(true),
    );
    return () => {
      alive = false;
    };
  }, [ready]);

  useEffect(() => {
    const cap = setTimeout(() => {
      setElapsed(true);
      setReadyDone(true);
    }, SPLASH_MAX_MS);
    return () => clearTimeout(cap);
  }, []);

  return enabled && elapsed && readyDone;
}

function CustomerVideoSplash({
  darkMode,
  ready,
  destinationReady,
  onComplete,
}: {
  darkMode: boolean;
  ready?: Promise<void>;
  destinationReady: boolean;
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
  const startupDone = useSplashGate(0, ready);
  const canFinish = startupDone && destinationReady;

  useEffect(() => {
    Animated.timing(opacityProgress, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [opacityProgress]);

  useEffect(() => {
    if (!canFinish) return undefined;
    const fade = Animated.timing(opacityProgress, {
      toValue: 0,
      duration: SPLASH_FADE_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) onComplete();
    });
    return () => fade.stop();
  }, [canFinish, onComplete, opacityProgress]);

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        {
          opacity: opacityProgress,
          backgroundColor: darkMode ? "#0A0A0C" : "#F8F9FA",
        },
      ]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Vonix"
    >
      <ExpoVideo.VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
      />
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
  const styles = createStyles(tokens);
  const [opacityProgress] = useState(() => new Animated.Value(0));
  const [scaleProgress] = useState(() => new Animated.Value(0.82));
  const [glowProgress] = useState(() => new Animated.Value(0));

  const isVideoSplash = !IS_BUSINESS_APP && expoVideo !== null;
  const destinationReady = useDestinationReady();
  const canFinish =
    useSplashGate(1_650, ready, !isVideoSplash) &&
    (IS_BUSINESS_APP || destinationReady);

  useEffect(() => {
    if (canFinish) onComplete();
  }, [canFinish, onComplete]);

  useEffect(() => {
    const entrance = Animated.parallel([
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
    ]);
    const animation = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scaleProgress, {
            toValue: 1.03,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scaleProgress, {
            toValue: 1,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(glowProgress, {
            toValue: 1,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(glowProgress, {
            toValue: 0,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    entrance.start(({ finished }) => {
      if (finished) animation.start();
    });

    return () => {
      entrance.stop();
      animation.stop();
    };
  }, [glowProgress, opacityProgress, scaleProgress]);

  if (!IS_BUSINESS_APP) {
    if (expoVideo) {
      return (
        <CustomerVideoSplash
          darkMode={darkMode}
          ready={ready}
          destinationReady={destinationReady}
          onComplete={onComplete}
        />
      );
    }
    return (
      <View
        style={[
          styles.screen,
          {
            backgroundColor: darkMode
              ? tokens.colors.background
              : tokens.colors.background,
          },
        ]}
        accessibilityRole="progressbar"
        accessibilityLabel="Loading Vonix"
      >
        <Animated.Image
          source={require("../assets/images/LOGOVONIX.jpeg")}
          resizeMode="contain"
          style={[
            styles.logo,
            {
              opacity: opacityProgress,
              transform: [{ scale: scaleProgress }],
            },
          ]}
        />
        <ActivityIndicator
          color={tokens.colors.blue}
          size="small"
          style={styles.indicator}
        />
      </View>
    );
  }

  return (
    <View style={styles.businessScreen} accessibilityRole="progressbar">
      <Animated.View
        style={[
          styles.businessBrand,
          {
            opacity: opacityProgress,
            transform: [
              { scale: scaleProgress },
              {
                translateY: opacityProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.businessLogoWrap}>
          <Animated.View
            style={[
              styles.businessGlow,
              {
                opacity: glowProgress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.35, 0.8],
                }),
                transform: [
                  {
                    scale: glowProgress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.9, 1.12],
                    }),
                  },
                ],
              },
            ]}
          />
          <Animated.Image
            source={require("../assets/images/LOGOBUSSINES.png")}
            resizeMode="contain"
            style={styles.businessLogo}
            accessibilityLabel="Vonix Business logo"
          />
        </View>
        <Text style={styles.businessTitle}>VONIX BUSINESS</Text>
        <Text style={styles.businessSubtitle}>PARTNER OPERATIONS</Text>
        <ActivityIndicator
          color={tokens.colors.blue}
          size="small"
          style={styles.businessIndicator}
        />
        <Text style={styles.loadingLabel}>Preparing your workspace</Text>
      </Animated.View>
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F8F9FA",
  },
  logo: {
    width: 240,
    height: 254,
  },
  businessScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: tokens.colors.background,
  },
  businessBrand: {
    alignItems: "center",
    gap: tokens.spacing.sm,
  },
  businessLogoWrap: {
    width: 230,
    height: 230,
    alignItems: "center",
    justifyContent: "center",
  },
  businessGlow: {
    position: "absolute",
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: tokens.colors.primarySoft,
  },
  businessLogo: {
    width: 210,
    height: 210,
  },
  businessTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "700",
    letterSpacing: 1.5,
  },
  businessSubtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "700",
    letterSpacing: 2,
  },
  indicator: {
    marginTop: tokens.spacing.lg,
  },
  businessIndicator: {
    marginTop: tokens.spacing.md,
  },
  loadingLabel: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
});
