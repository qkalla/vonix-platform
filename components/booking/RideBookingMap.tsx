import React, { useCallback } from "react";
import { StyleSheet, View } from "react-native";
import { useAppTheme } from "@/services/theme";
import { VonixMap } from "@/components/map/VonixMap";
import { CenterPin, CENTER_PIN_HEIGHT } from "@/components/map/CenterPin";
import { useTokens } from "@/components/ui/useTokens";

type RideBookingMapProps = {
  initialCenter: { lat: number; lng: number };
  lifted: boolean;
};

export function RideBookingMap({ initialCenter, lifted }: RideBookingMapProps) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();

  const centerY = useCallback(() => {
    // Center pin vertically, accounting for the bottom sheet
    return tokens.sizes.ctaHeight + CENTER_PIN_HEIGHT / 2;
  }, [tokens]);

  return (
    <View style={styles.container}>
      <VonixMap
        darkMode={darkMode}
        initialCenter={initialCenter}
        initialZoom={16}
        style={StyleSheet.absoluteFill}
      >
        <CenterPin top={centerY()} accent={tokens.colors.primary} lifted={lifted} />
      </VonixMap>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
