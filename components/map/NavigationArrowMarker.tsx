import { useTokens } from "@/components/ui/useTokens";
import { Animated as MapLibreAnimated } from "@maplibre/maplibre-react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import type { Coordinate } from "@/type";
import {
  headingRelativeToMap,
  shortestHeadingDelta,
} from "@/services/vehicleMotion";

export function NavigationArrowMarker({
  coordinate,
  heading,
  mapBearing = 0,
  interpolationMs = 5_000,
}: {
  coordinate: Coordinate;
  heading: number;
  mapBearing?: number;
  interpolationMs?: number;
}) {
  const tokens = useTokens();
  const [animatedCoordinate] = useState(
    () =>
      new MapLibreAnimated.Point({
        type: "Point",
        coordinates: [coordinate.lng, coordinate.lat],
      }),
  );
  const initialHeading = headingRelativeToMap(heading, mapBearing);
  const [rotation] = useState(() => new Animated.Value(initialHeading));
  const targetHeading = useRef(initialHeading);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        markerLayer: {
          zIndex: 1000,
          elevation: 1000,
        },
        marker: {
          width: 48,
          height: 52,
          alignItems: "center",
          justifyContent: "center",
        },
        arrow: {
          width: 42,
          height: 48,
          alignItems: "center",
          justifyContent: "center",
          shadowColor: tokens.colors.text,
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.3,
          shadowRadius: 3,
          elevation: 4,
        },
      }),
    [tokens.colors.text],
  );

  useEffect(() => {
    const nextHeading = headingRelativeToMap(heading, mapBearing);
    const normalizedHeading =
      targetHeading.current +
      shortestHeadingDelta(targetHeading.current, nextHeading);
    targetHeading.current = nextHeading;
    rotation.stopAnimation();
    Animated.timing(rotation, {
      toValue: normalizedHeading,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [heading, mapBearing, rotation]);

  useEffect(() => {
    animatedCoordinate.stopAnimation();
    animatedCoordinate
      .timing({
        toValue: {
          type: "Point",
          coordinates: [coordinate.lng, coordinate.lat],
        },
        duration: Math.max(16, interpolationMs),
        easing: Easing.linear,
      })
      .start();
  }, [animatedCoordinate, coordinate.lat, coordinate.lng, interpolationMs]);

  return (
    <MapLibreAnimated.Marker
      lngLat={[animatedCoordinate.longitude, animatedCoordinate.latitude]}
      anchor="center"
      accessibilityLabel="Driver direction"
      accessibilityHint="Live driver heading"
      style={styles.markerLayer}
    >
      <View style={styles.marker}>
        <Animated.View
          style={[
            styles.arrow,
            {
              transform: [
                {
                  rotate: rotation.interpolate({
                    inputRange: [-360, 0, 360, 720],
                    outputRange: ["-360deg", "0deg", "360deg", "720deg"],
                    extrapolate: "extend",
                  }),
                },
              ],
            },
          ]}
        >
          <Svg width={42} height={48} viewBox="0 0 42 48">
            <Path
              d="M21 2 38 43 21 34 4 43 21 2Z"
              fill={tokens.colors.blue}
              stroke={tokens.colors.onPrimary}
              strokeWidth={4}
              strokeLinejoin="round"
            />
            <Path
              d="M21 10 32 36 21 30 10 36 21 10Z"
              fill="#005AE0"
            />
          </Svg>
        </Animated.View>
      </View>
    </MapLibreAnimated.Marker>
  );
}