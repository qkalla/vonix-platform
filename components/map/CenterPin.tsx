import React, { useEffect } from "react";
import {
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";

export const CENTER_PIN_HEIGHT = 62;

/**
 * Yandex Go / Yandex Eats style fixed center-screen pin anchored to a
 * screen-space Y coordinate. The bottom tip of the pin marks the exact map
 * coordinate, so parents position `top` at (targetY - CENTER_PIN_HEIGHT).
 *
 * While the user drags the map the pin lifts (`translateY:-6`, `scale:1.04`,
 * spring damping 18 / stiffness 280) and the ground shadow dot shrinks; on
 * region settle it springs back to `translateY:0`, `scale:1`, landing on the
 * ground dot without the "drifting marker" lag.
 */
export function CenterPin({
  top,
  accent,
  lifted = false,
  style,
}: {
  top: number;
  accent?: ColorValue;
  /** True while the user is panning the map. */
  lifted?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const pinAccent = accent ?? tokens.colors.ink;
  const lift = useSharedValue(0);
  const radar = useSharedValue(0);

  useEffect(() => {
    lift.value = withSpring(lifted ? 1 : 0, {
      damping: 18,
      stiffness: 280,
    });
  }, [lift, lifted]);

  useEffect(() => {
    radar.value = withRepeat(
      withTiming(1, { duration: 1400, easing: Easing.linear }),
      -1,
      true,
    );
  }, []);

  const pinStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -6 * lift.value },
      { scale: 1 + 0.04 * lift.value },
    ],
  }));

  const radarStyle = useAnimatedStyle(() => ({
    opacity: 1 - radar.value,
    transform: [{ scale: 1 + 1.3 * radar.value }],
    borderColor: pinAccent,
  }));

  const shadowStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - 0.4 * lift.value }],
    opacity: 1 - 0.45 * lift.value,
  }));

  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { top: top - CENTER_PIN_HEIGHT }, style]}
    >
      <Animated.View style={[styles.radarRing, radarStyle]} />
      <Animated.View style={pinStyle}>
        <View style={styles.badge}>
          <View style={[styles.badgeRing, { borderColor: pinAccent }]}>
            <View style={[styles.badgeDot, { backgroundColor: pinAccent }]} />
          </View>
        </View>
        <View style={styles.tip}>
          <View style={[styles.tipTriangle, { borderTopColor: pinAccent }]} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.shadow, shadowStyle]} />
    </View>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    wrap: {
      position: "absolute",
      left: 0,
      right: 0,
      alignItems: "center",
    },
    badge: {
      width: 48,
      height: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.background,
      borderWidth: 2,
      borderColor: tokens.colors.border,
      shadowColor: "#000000",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.2,
      shadowRadius: 10,
      elevation: 10,
      zIndex: 2,
    },
    radarRing: {
      position: "absolute",
      width: 56,
      height: 56,
      borderRadius: 28,
      borderWidth: 2,
      alignSelf: "center",
      top: -4,
    },
    badgeRing: {
      width: 36,
      height: 36,
      borderRadius: tokens.radii.pill,
      borderWidth: 2,
      alignItems: "center",
      justifyContent: "center",
    },
    badgeDot: { width: 10, height: 10, borderRadius: tokens.radii.pill },
    tip: { marginTop: -3, alignItems: "center" },
    tipTriangle: {
      width: 0,
      height: 0,
      borderLeftWidth: 7,
      borderRightWidth: 7,
      borderTopWidth: 10,
      borderLeftColor: "transparent",
      borderRightColor: "transparent",
    },
    shadow: {
      width: 26,
      height: 6,
      marginTop: 2,
      borderRadius: 3,
      backgroundColor: "rgba(0,0,0,0.4)",
    },
  });
