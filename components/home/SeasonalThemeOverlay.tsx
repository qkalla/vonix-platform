import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from "react-native";
import type { SeasonalThemeId } from "@/services/seasonalTheme";
import { themeShowsSnow } from "@/services/seasonalTheme";

type Snowflake = {
  left: number;
  size: number;
  delay: number;
  duration: number;
  drift: number;
  opacity: number;
};

function buildFlakes(count: number): Snowflake[] {
  const flakes: Snowflake[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic-ish distribution across the width; avoids clustering.
    const left = ((i * 137.508) % 100) / 100;
    flakes.push({
      left,
      size: 4 + ((i * 7) % 5),
      delay: (i * 260) % 3200,
      duration: 6500 + ((i * 523) % 5000),
      drift: ((i % 2 === 0 ? 1 : -1) * (8 + ((i * 3) % 16))) / 100,
      opacity: 0.35 + ((i * 13) % 40) / 100,
    });
  }
  return flakes;
}

function Snowflake({ flake, height }: { flake: Snowflake; height: number }) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: flake.duration,
        delay: flake.delay,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [flake.duration, flake.delay, progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-20, height + 20],
  });
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, flake.drift * 120],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: `${flake.left * 100}%`,
        width: flake.size,
        height: flake.size,
        borderRadius: flake.size / 2,
        backgroundColor: "#FFFFFF",
        opacity: flake.opacity,
        transform: [{ translateY }, { translateX }],
      }}
    />
  );
}

/**
 * OTA seasonal overlay. Renders nothing when the theme is `NONE` (the default),
 * so there is zero cost or visual change unless VONIX OPS enables a theme.
 * `pointerEvents="none"` everywhere — it can never intercept a tap.
 */
export function SeasonalThemeOverlay({ theme }: { theme: SeasonalThemeId }) {
  const { width, height } = useWindowDimensions();
  const flakes = useMemo(() => buildFlakes(width > 480 ? 26 : 18), [width]);

  if (!themeShowsSnow(theme)) return null;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.layer]}>
      {flakes.map((flake, index) => (
        <Snowflake key={index} flake={flake} height={height} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    overflow: "hidden",
    zIndex: 9999,
    elevation: 9999,
  },
});
