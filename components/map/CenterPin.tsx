import React from "react";
import {
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Theme } from "@/constants/Theme";

export const CENTER_PIN_HEIGHT = 62;

/**
 * Prominent OLED-obsidian pin anchored to a screen-space Y coordinate.
 * The bottom tip of the pin marks the exact map coordinate, so parents should
 * position `top` at (targetY - CENTER_PIN_HEIGHT).
 */
export function CenterPin({
  top,
  accent = Theme.colors.amber,
  style,
}: {
  top: number;
  accent?: ColorValue;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { top: top - CENTER_PIN_HEIGHT }, style]}
    >
      <View style={styles.badge}>
        <View style={[styles.badgeRing, { borderColor: accent }]}>
          <View style={[styles.badgeDot, { backgroundColor: accent }]} />
        </View>
      </View>
      <View style={styles.tip}>
        <View style={[styles.tipTriangle, { borderTopColor: accent }]} />
      </View>
      <View style={styles.shadow} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  badge: {
    width: 46,
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 23,
    backgroundColor: "#0A0A0A",
    borderWidth: 2,
    borderColor: "#2A3242",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 10,
  },
  badgeRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeDot: { width: 10, height: 10, borderRadius: 5 },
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
