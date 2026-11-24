import type { ImageSourcePropType } from "react-native";

export type VonixSection = "food" | "groceries" | "retail" | "rides" | "cargo" | "moped";

export const sectionArtwork: Record<VonixSection, ImageSourcePropType> = {
  food: require("@/assets/3d/Unknown-5-cutout.png"),
  groceries: require("@/assets/3d/vnxfood-cutout.png"),
  retail: require("@/assets/3d/vnxfood-cutout.png"),
  rides: require("@/assets/3d/carvnx-cutout.png"),
  cargo: require("@/assets/3d/cargocarton-cutout.png"),
  moped: require("@/assets/3d/Unknown-2-cutout.png"),
};
