import React, { type ReactNode } from "react";
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Theme } from "@/constants/Theme";

export function GlassCard({
  children,
  style,
  contentStyle,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      <View style={[styles.content, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Theme.surfaces.glassBorder,
    borderRadius: Theme.radii.card,
    backgroundColor: Theme.surfaces.glass,
    ...Theme.card,
  },
  content: {
    zIndex: 1,
  },
});
