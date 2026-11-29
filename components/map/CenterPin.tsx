import React from "react";
import {
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";

export const CENTER_PIN_HEIGHT = 62;

/**
 * Prominent OLED-obsidian pin anchored to a screen-space Y coordinate.
 * The bottom tip of the pin marks the exact map coordinate, so parents should
 * position `top` at (targetY - CENTER_PIN_HEIGHT).
 */
export function CenterPin({
  top,
  accent,
  style,
}: {
  top: number;
  accent?: ColorValue;
  style?: StyleProp<ViewStyle>;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const pinAccent = accent ?? tokens.colors.blue;
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { top: top - CENTER_PIN_HEIGHT }, style]}
    >
      <View style={styles.badge}>
        <View style={[styles.badgeRing, { borderColor: pinAccent }]}>
        <View style={[styles.badgeDot, { backgroundColor: pinAccent }]} />
        </View>
      </View>
      <View style={styles.tip}>
        <View style={[styles.tipTriangle, { borderTopColor: pinAccent }]} />
      </View>
      <View style={styles.shadow} />
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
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
