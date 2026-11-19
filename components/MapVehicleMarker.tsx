import React from "react";
import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, View } from "react-native";
import type { ServiceType } from "@/type";
import { useAppTheme } from "@/services/theme";

const vehicleIcons: Record<ServiceType, React.ComponentProps<typeof Ionicons>["name"]> = {
  taxi: "car-sport",
  moped: "bicycle",
  cargo: "cube",
};

export function MapVehicleMarker({ service }: { service: ServiceType }) {
  const { darkMode } = useAppTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${service} vehicle`}
      style={[styles.marker, darkMode && styles.darkMarker]}
    >
      <Ionicons name={vehicleIcons[service]} size={29} color="#FFFFFF" />
    </View>
  );
}

const styles = StyleSheet.create({
  marker: {
    width: 58,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#FFFFFF",
    backgroundColor: "#111827",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 5,
  },
  darkMarker: { borderColor: "#2A3242" },
});
