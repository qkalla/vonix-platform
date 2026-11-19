import { LinearGradient } from "expo-linear-gradient";
import React from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useAppTheme } from "@/services/theme";

const darkMetal = ["#191B1E", "#141414", "#17191C"] as const;
const lightMetal = ["#FFFFFF", "#F1F5F9", "#FFFFFF"] as const;

export function MetallicFrame({
  style,
  radius = 18,
}: {
  style?: ViewStyle;
  radius?: number;
}) {
  const { darkMode } = useAppTheme();

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <LinearGradient
        colors={darkMode ? darkMetal : lightMetal}
        end={{ x: 0.9, y: 1 }}
        start={{ x: 0.1, y: 0 }}
        style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      />
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.innerCadre,
          darkMode ? styles.darkInnerCadre : styles.lightInnerCadre,
          { borderRadius: Math.max(0, radius - 2) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  innerCadre: {
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  darkInnerCadre: {
    borderColor: "rgba(255,255,255,0.025)",
  },
  lightInnerCadre: {
    borderColor: "rgba(15,23,42,0.07)",
  },
});
