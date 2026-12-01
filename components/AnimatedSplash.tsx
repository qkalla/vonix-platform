import { AppText as Text } from "@/components/ui";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, StyleSheet, View } from "react-native";
import { IS_BUSINESS_APP } from "@/services/appVariant";
import { useAppTheme } from "@/services/theme";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";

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
  light: require("../assets/video/logo-opening-white.mp4"),
  dark: require("../assets/video/logo-opening-dark.mp4"),
};

const SPLASH_HOLD_MS = 4_100;
const SPLASH_FADE_MS = 320;

function CustomerVideoSplash({
  darkMode,
  onComplete,
}: {
  darkMode: boolean;
  onComplete: () => void;
}) {
  const ExpoVideo = expoVideo as NonNullable<typeof expoVideo>;
  const player = ExpoVideo.useVideoPlayer(
    darkMode ? SPLASH_VIDEO_SOURCE.dark : SPLASH_VIDEO_SOURCE.light,
    (instance) => {
      instance.muted = true;
      instance.loop = false;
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
    const completionTimer = setTimeout(() => {
      Animated.timing(opacityProgress, {
        toValue: 0,
        duration: SPLASH_FADE_MS,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) onComplete();
      });
    }, SPLASH_HOLD_MS);
    return () => clearTimeout(completionTimer);
  }, [onComplete, opacityProgress]);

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
}: {
  onComplete: () => void;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const [opacityProgress] = useState(() => new Animated.Value(0));
  const [scaleProgress] = useState(() => new Animated.Value(0.84));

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
      Animated.sequence([
        Animated.timing(scaleProgress, {
          toValue: 1.035,
          duration: 620,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(scaleProgress, {
          toValue: 1,
          duration: 620,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    entrance.start(({ finished }) => {
      if (finished) animation.start();
    });
    const completionTimer = setTimeout(onComplete, 1650);

    return () => {
      clearTimeout(completionTimer);
      entrance.stop();
      animation.stop();
    };
  }, [opacityProgress, onComplete, scaleProgress]);

  if (!IS_BUSINESS_APP) {
    if (expoVideo) {
      return <CustomerVideoSplash darkMode={darkMode} onComplete={onComplete} />;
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
          source={
            darkMode
              ? require("../assets/images/vonix-splash-dark.png")
              : require("../assets/images/vonix-splash-light.png")
          }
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
        <Animated.Image
          source={require("../assets/images/logobuss.jpg")}
          resizeMode="contain"
          style={styles.businessLogo}
          accessibilityLabel="Vonix Business logo"
        />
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
  businessLogo: {
    width: 210,
    height: 210,
    borderRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.onPrimary,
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
