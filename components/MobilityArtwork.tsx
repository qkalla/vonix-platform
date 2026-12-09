import React from "react";
import { Image, StyleSheet, View, type ViewStyle } from "react-native";

export type MobilityArtworkType = "taxi" | "moped" | "cargo" | "food" | "airport";

export function MobilityArtwork({
  type,
  size,
  style,
}: {
  type: MobilityArtworkType;
  size: number;
  style?: ViewStyle;
}) {
  return (
    <View
      accessible={false}
      style={[{ width: size, height: size }, styles.image, style]}
    >
      <Image
        accessible={false}
        resizeMode="contain"
        source={
          type === "taxi"
            ? require("@/assets/3d/ride_start.png")
            : type === "moped"
              ? require("@/assets/3d/delivery_moped.png")
              : type === "cargo"
                ? require("@/assets/3d/cargo_transit.png")
                : type === "airport"
                  ? require("@/assets/3d/ride_electric.png")
                  : require("@/assets/3d/food_ramen.png")
        }
        style={{ width: size, height: size }}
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
