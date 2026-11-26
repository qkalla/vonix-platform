import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
  return (
    <View
      accessible
      accessibilityLabel={`${service} vehicle`}
      style={[styles.marker, darkMode && styles.darkMarker]}
    >
      <Ionicons name={vehicleIcons[service]} size={29} color={tokens.colors.onPrimary} />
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
});