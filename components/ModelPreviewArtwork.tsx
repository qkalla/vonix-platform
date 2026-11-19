import React from "react";
import {
  Image,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

export type ModelArtworkKind =
  | "start"
  | "comfort"
  | "comfort_plus"
  | "multi_place"
  | "business"
  | "electro"
  | "moped"
  | "cargo"
  | "cargo_medium"
  | "cargo_xl"
  | "cargo_map_truck"
  | "food"
  | "pizza";

const previews = {
  start: {
    source: require("../assets/3d/ride_start.png"),
    label: "Compact hatchback 3D render",
  },
  comfort: {
    source: require("../assets/3d/ride_fusion.png"),
    label: "Premium sedan 3D render",
  },
  comfort_plus: {
    source: require("../assets/3d/ride_comfort.png"),
    label: "Premium sedan 3D render",
  },
  multi_place: {
    source: require("../assets/3d/ride_multiplace.png"),
    label: "8 seater minivan 3D render",
  },
  business: {
    source: require("../assets/3d/ride_business.png"),
    label: "Executive sedan 3D render",
  },
  electro: {
    source: require("../assets/3d/ride_electric.png"),
    label: "Modern electric vehicle 3D render",
  },
  moped: {
    source: require("../assets/3d/delivery_moped.png"),
    label: "Vonix Moped Express scooter 3D render",
  },
  cargo: {
    source: require("../assets/3d/cargo_transit.png"),
    label: "Ford Transit Connect cargo van 3D render",
  },
  cargo_medium: {
    source: require("../assets/3d/cargo_medium_truck.png"),
    label: "Medium box truck 3D render",
  },
  cargo_xl: {
    source: require("../assets/3d/cargo_xl_van_cutout.png"),
    label: "XL heavy cargo van",
  },
  cargo_map_truck: {
    source: require("../assets/map/cargo-truck-top-down.png"),
    label: "Top-down cargo truck map marker",
  },
  food: {
    source: require("../assets/3d/food_ramen.png"),
    label: "Japanese ramen 3D render",
  },
  pizza: {
    source: require("../assets/3d/food_pizza.png"),
    label: "Pizza 3D render",
  },
} satisfies Record<
  ModelArtworkKind,
  { source: number; label: string }
>;

export function ModelPreviewArtwork({
  model,
  style,
  imageScale = 1,
}: {
  model: ModelArtworkKind;
  style: StyleProp<ViewStyle>;
  imageScale?: number;
}) {
  const preview = previews[model];

  return (
    <View
      accessible
      accessibilityLabel={preview.label}
      style={[styles.viewport, style]}
    >
      <Image
        accessible={false}
        source={preview.source}
        resizeMode="contain"
        fadeDuration={0}
        style={[
          styles.image,
          imageScale !== 1 && { transform: [{ scale: imageScale }] },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    position: "relative",
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  image: {
    width: "100%",
    height: "100%",
  },
});
