import { AppText as Text } from "@/components/ui";
import React, { useEffect, useRef, useState } from "react";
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

/** Matches the first frame of each app's loading video and the native
 * LaunchScreen background so the handoff is seamless. */
function splashBackground(darkMode: boolean): string {
  if (IS_BUSINESS_APP) return darkMode ? "#0C305C" : "#DEEDFA";
  return darkMode ? "#0B0F17" : "#FFFFFF";
}

/**
 * Resolves true once the startup readiness promise settles. There is no
 * artificial minimum duration; the video must still render its first frame
 * and finish playback before the splash can lift.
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
  onFirstFrame,
  onPlaybackEnd,
  onError,
  onComplete,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onFirstFrame: () => void;
  onPlaybackEnd: () => void;
  onError: () => void;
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
  const [opacityProgress] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const endSubscription = player.addListener("playToEnd", onPlaybackEnd);
    const statusSubscription = player.addListener("statusChange", (event) => {
      if (event.status === "error") onError();
    });
    return () => {
      endSubscription.remove();
      statusSubscription.remove();
    };
  }, [onError, onPlaybackEnd, player]);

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
        onFirstFrameRender={onFirstFrame}
      />
    </Animated.View>
  );
}

function CustomerLogoSplash({
  darkMode,
  canFinish,
  onFirstFrame,
  onPlaybackEnd,
  onComplete,
  tokens,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onFirstFrame: () => void;
  onPlaybackEnd: () => void;
  onComplete: () => void;
  tokens: DesignTokens;
}) {
  const [opacityProgress] = useState(() => new Animated.Value(1));
  const [scaleProgress] = useState(() => new Animated.Value(0.82));

  useEffect(() => {
    Animated.spring(scaleProgress, {
        toValue: 1,
        friction: 7,
        tension: 60,
        useNativeDriver: true,
      }).start();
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
        onLoad={() => {
          onFirstFrame();
          onPlaybackEnd();
        }}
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
  onFirstFrame,
  onPlaybackEnd,
  onComplete,
  tokens,
}: {
  darkMode: boolean;
  canFinish: boolean;
  onFirstFrame: () => void;
  onPlaybackEnd: () => void;
  onComplete: () => void;
  tokens: DesignTokens;
}) {
  const [opacityProgress] = useState(() => new Animated.Value(1));
  const [scaleProgress] = useState(() => new Animated.Value(0.86));

  useEffect(() => {
    const entrance = Animated.spring(scaleProgress, {
        toValue: 1,
        friction: 8,
        tension: 55,
        useNativeDriver: true,
      });
    entrance.start();
    return () => entrance.stop();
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
          onLoad={() => {
            onFirstFrame();
            onPlaybackEnd();
          }}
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
  onFirstFrame,
  ready,
}: {
  onComplete: () => void;
  onFirstFrame: () => void;
  ready?: Promise<void>;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const startupDone = useStartupReady(ready);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [videoFinished, setVideoFinished] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const firstFrameNotified = useRef(false);
  const finishFirstFrame = React.useCallback(() => {
    setFirstFrameReady(true);
    if (!firstFrameNotified.current) {
      firstFrameNotified.current = true;
      onFirstFrame();
    }
  }, [onFirstFrame]);
  const markPlaybackEnd = React.useCallback(() => setVideoFinished(true), []);
  const handleVideoError = React.useCallback(() => setVideoFailed(true), []);

  useEffect(() => {
    if (!expoVideo || firstFrameReady || videoFailed) return undefined;
    const fallbackTimer = setTimeout(() => setVideoFailed(true), 8_000);
    return () => clearTimeout(fallbackTimer);
  }, [firstFrameReady, videoFailed]);

  const canFinish = startupDone && firstFrameReady && videoFinished;

  if (expoVideo && !videoFailed) {
    return (
      <VideoSplash
        darkMode={darkMode}
        canFinish={canFinish}
        onFirstFrame={finishFirstFrame}
        onPlaybackEnd={markPlaybackEnd}
        onError={handleVideoError}
        onComplete={onComplete}
      />
    );
  }

  if (!IS_BUSINESS_APP) {
    return (
      <CustomerLogoSplash
        darkMode={darkMode}
        canFinish={canFinish}
        onFirstFrame={finishFirstFrame}
        onPlaybackEnd={markPlaybackEnd}
        onComplete={onComplete}
        tokens={tokens}
      />
    );
  }

  return (
    <BusinessSplash
      darkMode={darkMode}
      canFinish={canFinish}
      onFirstFrame={finishFirstFrame}
      onPlaybackEnd={markPlaybackEnd}
      onComplete={onComplete}
      tokens={tokens}
    />
  );
}
