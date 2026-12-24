import React, { useEffect, useMemo, useState } from "react";
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { AmbientEffect } from "@/services/seasonalTheme";
import { useAppTheme } from "@/services/theme";

type Particle = {
  left: number;
  size: number;
  delay: number;
  duration: number;
  drift: number;
  opacity: number;
};

const GLYPHS: Record<Exclude<AmbientEffect, "NONE">, string> = {
  SNOW: "❄",
  PETALS: "✿",
  CONFETTI: "●",
  STARS: "✦",
  WATER_SPARKLE: "💧",
};

// Per-effect visual tuning so each ambient layer reads distinctly.
const STYLE: Record<
  Exclude<AmbientEffect, "NONE">,
  { count: number; minSize: number; maxSize: number; light: string; dark: string }
> = {
  SNOW: { count: 20, minSize: 4, maxSize: 9, light: "#94a3b8", dark: "#FFFFFF" },
  PETALS: { count: 16, minSize: 10, maxSize: 16, light: "#f472b6", dark: "#f9a8d4" },
  CONFETTI: { count: 22, minSize: 6, maxSize: 12, light: "#111827", dark: "#FFFFFF" },
  STARS: { count: 18, minSize: 8, maxSize: 14, light: "#eab308", dark: "#fde047" },
  WATER_SPARKLE: { count: 18, minSize: 8, maxSize: 14, light: "#0ea5e9", dark: "#7dd3fc" },
};

function buildParticles(count: number, minSize: number, maxSize: number): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < count; i += 1) {
    // Deterministic-ish distribution across the width; avoids clustering.
    const left = ((i * 137.508) % 100) / 100;
    particles.push({
      left,
      size: minSize + ((i * 7) % Math.max(1, maxSize - minSize + 1)),
      delay: (i * 260) % 3200,
      duration: 6500 + ((i * 523) % 5000),
      drift: ((i % 2 === 0 ? 1 : -1) * (8 + ((i * 3) % 16))) / 100,
      opacity: 0.35 + ((i * 13) % 40) / 100,
    });
  }
  return particles;
}

function Flake({
  particle,
  height,
  glyph,
  color,
}: {
  particle: Particle;
  height: number;
  glyph: string;
  color: string;
}) {
  // Animated.Value held in state (not a ref) so it is stable across renders
  // without accessing a ref during render.
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: particle.duration,
        delay: particle.delay,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [particle.duration, particle.delay, progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-20, height + 20],
  });
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, particle.drift * 120],
  });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: "absolute",
        left: `${particle.left * 100}%`,
        opacity: particle.opacity,
        transform: [{ translateY }, { translateX }],
      }}
    >
      <Text style={{ fontSize: particle.size, color, lineHeight: particle.size + 2 }}>
        {glyph}
      </Text>
    </Animated.View>
  );
}

/**
 * OTA seasonal ambient overlay. Renders nothing when the effect is `NONE` (the
 * default), so there is zero cost or visual change unless VONIX OPS pushes an
 * effect. `pointerEvents="none"` everywhere — it can never intercept a tap.
 *
 * Colors adapt to dark/light mode via `useAppTheme`, so it looks correct on
 * Home, Ride, Food and Market in both themes.
 */
export function SeasonalThemeOverlay({ effect }: { effect: AmbientEffect }) {
  const { height } = useWindowDimensions();
  const { darkMode } = useAppTheme();

  const config = effect === "NONE" ? null : STYLE[effect];
  const particles = useMemo(
    () => (config ? buildParticles(config.count, config.minSize, config.maxSize) : []),
    [config],
  );

  if (!config || effect === "NONE") return null;

  const glyph = GLYPHS[effect];
  const color = darkMode ? config.dark : config.light;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.layer]}>
      {particles.map((particle, index) => (
        <Flake
          key={index}
          particle={particle}
          height={height}
          glyph={glyph}
          color={color}
        />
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
