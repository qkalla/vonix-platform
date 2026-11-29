import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useTokens } from "@/components/ui/useTokens";

const artwork = {
  taxi: "car-sport-outline",
  moped: "bicycle-outline",
  cargo: "cube-outline",
  food: "restaurant-outline",
  airport: "airplane-outline",
} as const satisfies Record<string, React.ComponentProps<typeof Ionicons>["name"]>;

export type MobilityArtworkType = keyof typeof artwork;

export function MobilityArtwork({
  type,
  size,
  style,
}: {
  type: MobilityArtworkType;
  size: number;
  style?: ViewStyle;
}) {
  const tokens = useTokens();

  return (
    <View
      accessible={false}
      style={[{ width: size, height: size }, styles.image, style]}
    >
      <Ionicons
        name={artwork[type]}
        size={Math.round(size * 0.78)}
        color={type === "food" ? "#B42336" : tokens.colors.blue}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  image: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
