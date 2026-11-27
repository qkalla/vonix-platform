import React from "react";
import { StyleSheet, View } from "react-native";
import { Animated as MapLibreAnimated } from "@maplibre/maplibre-react-native";
import { useTokens } from "@/components/ui/useTokens";
import { LETTER_PIN_HEIGHT, LETTER_PIN_WIDTH, LetterPin } from "@/components/map/LetterPin";
import type { Coordinate } from "@/type";

/**
 * MapLibre marker wrapping the minimal A/B pins. Anchored at the pin tip so the
 * coordinate stays exact while the body sits above it.
 */
export const RidePlacePin = React.memo(function RidePlacePin({
  coordinate,
  letter,
  kind,
  onPress,
}: {
  coordinate: Coordinate;
  letter: "A" | "B";
  kind: "origin" | "destination";
  onPress?: () => void;
}) {
  const tokens = useTokens();
  return (
    <MapLibreAnimated.Marker
      anchor="bottom"
      lngLat={[coordinate.lng, coordinate.lat]}
    >
      <View
        style={[
          styles.frame,
          {
            borderColor: kind === "origin" ? tokens.colors.blue : tokens.colors.ink,
          },
        ]}
      >
        <LetterPin letter={letter} kind={kind} onPress={onPress} />
      </View>
    </MapLibreAnimated.Marker>
  );
});

const styles = StyleSheet.create({
  frame: {
    width: LETTER_PIN_WIDTH + 4,
    height: LETTER_PIN_HEIGHT + 4,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
  },
});
