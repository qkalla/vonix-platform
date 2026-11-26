import { useTokens } from "@/components/ui/useTokens";
import React from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useAppTheme } from "@/services/theme";


export function MetallicFrame({
  style,
  radius = 18,
}: {
  style?: ViewStyle;
  radius?: number;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: darkMode ? "#191B1E" : tokens.colors.onPrimary, borderRadius: radius },
        ]}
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
