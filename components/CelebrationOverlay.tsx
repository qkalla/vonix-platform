import React, { useEffect, useMemo } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getActiveCelebration,
  onAppConfigChange,
  type ActiveCelebration,
} from "@/services/promotions";
import { useAppTheme } from "@/services/theme";
import { Theme } from "@/constants/Theme";

const MAX_PARTICLES = 9;

const PARTICLE_GLYPHS: Record<string, string> = {
  snow: "❄",
  petals: "✿",
  sparkles: "✦",
  confetti: "●",
  water: "💧",
};

type ParticleProps = {
  index: number;
  glyph: string;
  duration: number;
  delay: number;
  drift: number;
  size: number;
  color: string;
};

function Particle({ index, glyph, duration, delay, drift, size, color }: ParticleProps) {
  const { width, height } = useWindowDimensions();
  const progress = useSharedValue(-1);

  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration, easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(progress);
  }, [duration, progress]);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    const y = -40 + p * (height + 80);
    const x =
      (index * 97) % Math.max(width, 1) +
      Math.sin(p * Math.PI * 2 + index) * drift;
    const rotate = p * 360 * (index % 2 === 0 ? 1 : -1);
    const opacity = p < 0.05 ? p / 0.05 : p > 0.9 ? (1 - p) / 0.1 : 1;
    return {
      transform: [
        { translateX: x },
        { translateY: y },
        { rotate: `${rotate}deg` },
      ],
      opacity,
    };
  });

  return (
    <Animated.Text style={[styles.particle, { fontSize: size, color }, style]}>
      {glyph}
    </Animated.Text>
  );
}

/**
 * GPU-cheap celebration layer: a localized greeting banner plus ≤9 falling
 * particles driven by Reanimated shared values. Renders nothing when no
 * celebration is active. Particle animation pauses automatically when the
 * app is backgrounded (Reanimated timers stop with the JS runtime).
 */
export function CelebrationOverlay() {
  const { darkMode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [celebration, setCelebration] = React.useState<ActiveCelebration | null>(
    getActiveCelebration(),
  );

  useEffect(
    () =>
      onAppConfigChange(() => setCelebration(getActiveCelebration())),
    [],
  );

  const particles = useMemo(() => {
    if (!celebration?.particleStyle) return [];
    const glyph = PARTICLE_GLYPHS[celebration.particleStyle] ?? "✦";
    const accent = celebration.accentColor ?? (darkMode ? "#FFFFFF" : "#111827");
    return Array.from({ length: MAX_PARTICLES }, (_, i) => ({
      index: i,
      glyph,
      duration: 7000 + ((i * 137) % 5000),
      delay: (i * 733) % 6000,
      drift: 18 + (i % 4) * 9,
      size: 14 + (i % 3) * 5,
      color: i % 3 === 0 ? accent : darkMode ? "#cbd5e1" : "#64748b",
    }));
  }, [celebration, darkMode]);

  if (!celebration) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {particles.map((p) => (
        <Particle key={p.index} {...p} />
      ))}
      {celebration.greeting ? (
        <View
          style={[
            styles.banner,
            { top: insets.top + 8, borderColor: celebration.accentColor ?? Theme.colors.blue },
          ]}
        >
          <Text style={styles.bannerText}>{celebration.greeting}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  particle: {
    position: "absolute",
    top: 0,
    left: 0,
  },
  banner: {
    position: "absolute",
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 2,
    backgroundColor: "rgba(20,24,32,0.82)",
  },
  bannerText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
});
