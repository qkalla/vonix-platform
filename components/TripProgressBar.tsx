import React, { useEffect } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  Easing,
} from "react-native-reanimated";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { ServiceType } from "@/type";

const VEHICLE_ART: Record<ServiceType, number> = {
  taxi: require("@/assets/3d/carvnx-cutout.png"),
  moped: require("@/assets/3d/delivery_moped.png"),
  cargo: require("@/assets/3d/cargo_transit.png"),
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Horizontal trip progress track with the vehicle render gliding along it.
 * `progress` must be a real 0..1 value derived from live telemetry — this
 * component only animates between updates, it never invents progress.
 */
export function TripProgressBar({
  progress,
  service,
  height = 56,
}: {
  progress: number;
  service: ServiceType;
  height?: number;
}) {
  const tokens = useTokens();
  const styles = createStyles(tokens, height);
  const ratio = useSharedValue(clamp01(progress));

  useEffect(() => {
    ratio.value = withTiming(clamp01(progress), {
      duration: 700,
      easing: Easing.out(Easing.cubic),
    });
  }, [progress, ratio]);

  const markerStyle = useAnimatedStyle(() => ({
    left: `${ratio.value * 100}%`,
  }));
  const fillStyle = useAnimatedStyle(() => ({
    width: `${ratio.value * 100}%`,
  }));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamp01(progress) * 100) }}
      style={styles.trackWrap}
    >
      <View style={styles.endpoint}>
        <View style={styles.endpointDot} />
      </View>
      <View style={styles.track}>
        <Animated.View style={[styles.fill, fillStyle]} />
      </View>
      <View style={styles.endpointEnd}>
        <View style={[styles.endpointDot, styles.endpointDotActive]} />
      </View>
      <Animated.View style={[styles.marker, markerStyle]}>
        <Image
          source={VEHICLE_ART[service]}
          style={styles.markerImage}
          resizeMode="contain"
        />
      </Animated.View>
    </View>
  );
}

const createStyles = (tokens: DesignTokens, height: number) =>
  StyleSheet.create({
    trackWrap: {
      height,
      justifyContent: "center",
    },
    track: {
      height: 6,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.border,
      overflow: "hidden",
    },
    fill: {
      height: "100%",
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.blue,
    },
    endpoint: {
      position: "absolute",
      top: 0,
      bottom: 0,
      left: 0,
      width: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    endpointEnd: {
      position: "absolute",
      top: 0,
      bottom: 0,
      right: 0,
      width: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    endpointDot: {
      width: 8,
      height: 8,
      borderRadius: tokens.radii.pill,
      backgroundColor: tokens.colors.muted,
    },
    endpointDotActive: {
      backgroundColor: tokens.colors.blue,
    },
    marker: {
      position: "absolute",
      top: "50%",
      marginTop: -18,
      marginLeft: -16,
      width: 32,
      height: 36,
      alignItems: "center",
      justifyContent: "flex-end",
    },
    markerImage: {
      width: 32,
      height: 34,
    },
  });
