import React from "react";
import { StyleSheet, View } from "react-native";
import { Animated as MapLibreAnimated } from "@maplibre/maplibre-react-native";
import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import { LETTER_PIN_HEIGHT, LETTER_PIN_WIDTH, LetterPin } from "@/components/map/LetterPin";
import type { Coordinate } from "@/type";

/**
 * MapLibre marker wrapping the minimal A/B pins. Anchored at the pin tip so the
 * coordinate stays exact while the body sits above it. Optional ETA pill and
 * street label float above the pin for live-trip framing.
 */
export const RidePlacePin = React.memo(function RidePlacePin({
  coordinate,
  letter,
  kind,
  pillText,
  label,
  onPress,
  monochrome = false,
}: {
  coordinate: Coordinate;
  letter: "A" | "B";
  kind: "origin" | "destination";
  pillText?: string;
  label?: string;
  onPress?: () => void;
  /** Render both A/B pin rings in monochrome ink (delivery services) instead of
   * the blue origin ring reserved for approved Ride (taxi) visuals. */
  monochrome?: boolean;
}) {
  const tokens = useTokens();
  return (
    <MapLibreAnimated.Marker
      anchor="bottom"
      lngLat={[coordinate.lng, coordinate.lat]}
    >
      <View style={styles.frame}>
        {pillText || label ? (
          <View style={styles.pillStack}>
            {pillText ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor: tokens.colors.surface,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <Text
                  variant="captionSmall"
                  weight="semibold"
                  tabular
                  style={{ color: tokens.colors.text }}
                >
                  {pillText}
                </Text>
              </View>
            ) : null}
            {monochrome && label ? (
              <View
                style={[
                  styles.pill,
                  {
                    backgroundColor: tokens.colors.surface,
                    borderColor: tokens.colors.border,
                  },
                ]}
              >
                <Text
                  variant="captionSmall"
                  numberOfLines={1}
                  style={{ color: tokens.colors.textMuted }}
                >
                  {label}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View
          style={[
            styles.pinRing,
            {
              borderColor: monochrome ? tokens.colors.ink : kind === "origin" ? tokens.colors.blue : tokens.colors.ink,
            },
          ]}
        >
          <LetterPin letter={letter} kind={kind} onPress={onPress} />
        </View>
      </View>
    </MapLibreAnimated.Marker>
  );
});

const styles = StyleSheet.create({
  frame: {
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
  },
  pillStack: {
    alignItems: "center",
    gap: 4,
    marginBottom: 6,
  },
  pill: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  pinRing: {
    width: LETTER_PIN_WIDTH + 4,
    height: LETTER_PIN_HEIGHT + 4,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 2,
  },
});
