import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import React from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "react-native";
import type { ServiceType } from "@/type";
import { useAppTheme } from "@/services/theme";

export function MapVehicleMarker({ service }: { service: ServiceType }) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <View
      accessible
      accessibilityLabel={`${service} vehicle`}
      style={[styles.marker, darkMode && styles.darkMarker]}
    >
      <Image
        accessible={false}
        resizeMode="contain"
        source={
          service === "moped"
            ? require("@/assets/3d/delivery_moped.png")
            : service === "cargo"
              ? require("@/assets/3d/cargo_transit.png")
              : require("@/assets/3d/ride_start.png")
        }
        style={styles.vehicleImage}
      />
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  marker: {
    width: 56,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.onPrimary,
    backgroundColor: tokens.colors.blue,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 5,
  },
  darkMarker: { borderColor: "#FFFFFF" },
  vehicleImage: {
    width: 44,
    height: 38,
  },
});