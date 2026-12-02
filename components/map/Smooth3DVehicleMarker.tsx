import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { AppText as Text } from "@/components/ui";
import { Animated as MapLibreAnimated } from "@maplibre/maplibre-react-native";
import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { MapPin } from "@/components/MapPin";
import {
  ModelPreviewArtwork,
  type ModelArtworkKind,
} from "@/components/ModelPreviewArtwork";
import type {
  CargoVehicleClass,
  Coordinate,
  ServiceType,
  VehicleServiceTier,
} from "@/type";
import { useAppTheme } from "@/services/theme";
import {
  bearingBetween,
  distanceMetersBetween,
  headingRelativeToMap,
  shortestHeadingDelta,
} from "@/services/vehicleMotion";

// GPS fixes closer than this are treated as jitter: the vehicle keeps its
// previous heading instead of snapping to noise-derived bearings.
const MIN_HEADING_MOVE_METERS = 8;

export type SmoothMarkerCategory =
  | "car"
  | "moped"
  | "cargo"
  | "package"
  | "flag"
  | "stop"
  | "restaurant"
  | "home";

const categoryForService = (service: ServiceType): SmoothMarkerCategory =>
  service === "taxi" ? "car" : service;

export const Smooth3DVehicleMarker = React.memo(function Smooth3DVehicleMarker({
  coordinate,
  category,
  service,
  serviceTier,
  cargoVehicleClass = "small_van",
  heading,
  mapBearing = 0,
  title,
  description,
  etaLabel,
  interpolationMs = 2000,
  onPress,
}: {
  coordinate: Coordinate;
  category?: SmoothMarkerCategory;
  service?: ServiceType;
  serviceTier?: VehicleServiceTier | null;
  cargoVehicleClass?: CargoVehicleClass;
  heading?: number;
  mapBearing?: number;
  title?: string;
  description?: string;
  etaLabel?: string;
  interpolationMs?: number;
  deadReckoning?: boolean;
  onPress?: () => void;
}) {
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const markerCategory =
    category ?? (service ? categoryForService(service) : "car");
  const isVehicle =
    markerCategory === "car" ||
    markerCategory === "moped" ||
    markerCategory === "cargo";
  const vehicleBodyStyle =
    markerCategory === "moped"
      ? styles.mopedBody
      : markerCategory === "cargo"
        ? styles.cargoBody
        : serviceTier === "BUSINESS"
          ? [styles.vehicleBody, styles.tierBusinessBody]
          : serviceTier === "COMFORT"
            ? [styles.vehicleBody, styles.tierComfortBody]
            : styles.vehicleBody;
  const [animatedCoordinate] = useState(
    () =>
      new MapLibreAnimated.Point({
        type: "Point",
        coordinates: [coordinate.lng, coordinate.lat],
      }),
  );
  const initialHeading =
    heading === undefined ? 0 : headingRelativeToMap(heading, mapBearing);
  const [headingValue] = useState(() => new Animated.Value(initialHeading));
  const previousCoordinate = useRef(coordinate);
  const worldHeadingRef = useRef(heading ?? 0);

  useEffect(() => {
    const nextCoordinate = { lat: coordinate.lat, lng: coordinate.lng };
    animatedCoordinate
      .timing({
        toValue: {
          type: "Point",
          coordinates: [nextCoordinate.lng, nextCoordinate.lat],
        },
        duration: Math.max(16, interpolationMs),
        easing: Easing.linear,
      })
      .start();
  }, [
    animatedCoordinate,
    coordinate.lat,
    coordinate.lng,
    interpolationMs,
  ]);

  useEffect(() => {
    const nextCoordinate = { lat: coordinate.lat, lng: coordinate.lng };
    const movedMeters = distanceMetersBetween(
      previousCoordinate.current,
      nextCoordinate,
    );
    const moved = movedMeters >= MIN_HEADING_MOVE_METERS;
    const worldHeading = heading ??
      (moved
        ? bearingBetween(previousCoordinate.current, nextCoordinate)
        : worldHeadingRef.current);
    const nextHeading = headingRelativeToMap(worldHeading, mapBearing);
    headingValue.stopAnimation((currentHeading) => {
      const normalizedHeading =
        currentHeading + shortestHeadingDelta(currentHeading, nextHeading);
      Animated.timing(headingValue, {
        toValue: normalizedHeading,
        duration: Math.max(16, interpolationMs),
        easing: Easing.linear,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (!finished) return;
        headingValue.setValue(nextHeading);
      });
    });
    worldHeadingRef.current = worldHeading;
    previousCoordinate.current = nextCoordinate;
  }, [
    coordinate.lat,
    coordinate.lng,
    heading,
    headingValue,
    interpolationMs,
    mapBearing,
  ]);

  const headingOffset =
    markerCategory === "cargo" ? 0 : markerCategory === "moped" ? 90 : -90;
  const rotation = headingValue.interpolate({
    inputRange: [-360, 0, 360, 720],
    outputRange: [
      `${-360 + headingOffset}deg`,
      `${headingOffset}deg`,
      `${360 + headingOffset}deg`,
      `${720 + headingOffset}deg`,
    ],
    extrapolate: "extend",
  });
  const vehicleArtwork: ModelArtworkKind | null =
    markerCategory === "cargo"
      ? "cargo_map_truck"
      : markerCategory === "moped"
        ? "moped"
        : null;
  const cargoMarkerSize =
    cargoVehicleClass === "heavy_mover"
      ? 48
      : cargoVehicleClass === "medium_truck"
        ? 44
        : 40;

  return (
    <MapLibreAnimated.Marker
      lngLat={[animatedCoordinate.longitude, animatedCoordinate.latitude]}
      anchor={isVehicle ? "center" : "bottom"}
      accessibilityLabel={title}
      accessibilityHint={description}
      onPress={onPress}
    >
      {isVehicle ? (
        <View
          style={[
            styles.markerWrap,
            vehicleArtwork === "cargo_map_truck"
              ? { width: cargoMarkerSize + 4, height: cargoMarkerSize + 4 }
              : vehicleArtwork === "moped"
                ? styles.mopedMarkerWrap
                : null,
          ]}
        >
          {vehicleArtwork ? (
            <Animated.View
              style={[
                styles.vehicleArtwork,
                vehicleArtwork === "cargo_map_truck"
                  ? { width: cargoMarkerSize, height: cargoMarkerSize }
                  : styles.mopedArtwork,
                { transform: [{ rotate: rotation }] },
              ]}
            >
              <ModelPreviewArtwork
                model={vehicleArtwork}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          ) : (
            <Animated.View
              style={[
                styles.vehicleMarker,
                { transform: [{ rotate: rotation }] },
              ]}
            >
              <View style={vehicleBodyStyle}>
                <View style={styles.frontWindow} />
                <View style={styles.rearWindow} />
              </View>
              <View style={[styles.wheel, styles.leftFrontWheel]} />
              <View style={[styles.wheel, styles.rightFrontWheel]} />
              <View style={[styles.wheel, styles.leftRearWheel]} />
              <View style={[styles.wheel, styles.rightRearWheel]} />
              <View style={[styles.frontLight, styles.leftLight]} />
              <View style={[styles.frontLight, styles.rightLight]} />
            </Animated.View>
          )}
          {etaLabel ? (
            <View
              style={[
                styles.etaBadge,
                {
                  backgroundColor: darkMode ? "#121212" : tokens.colors.onPrimary,
                  borderColor: darkMode ? "#2A3242" : "#DBEAFE",
                },
              ]}
            >
              <Text
                style={[
                  styles.etaText,
                  { color: darkMode ? tokens.colors.onPrimary : tokens.colors.text },
                ]}
              >
                {etaLabel}
              </Text>
            </View>
          ) : null}
        </View>
      ) : (
        <MapPin
          kind={
            markerCategory === "package"
              ? "pickup"
              : markerCategory === "stop"
                ? "stop"
                : markerCategory === "restaurant"
                  ? "merchant"
                  : markerCategory === "home"
                    ? "home"
                    : "destination"
          }
          service={service}
        />
      )}
    </MapLibreAnimated.Marker>
  );
});

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  markerWrap: {
    width: 28,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  mopedMarkerWrap: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  vehicleArtwork: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  mopedArtwork: {
    width: 48,
    height: 48,
    shadowColor: tokens.colors.text,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 4,
    elevation: 4,
  },
  vehicleMarker: {
    width: 28,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  vehicleBody: {
    position: "absolute",
    width: 26,
    height: 13,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 0.8,
    borderColor: tokens.colors.bluePressed,
    backgroundColor: tokens.colors.blue,
    shadowColor: tokens.colors.text,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 2.5,
    elevation: 2,
  },
  tierComfortBody: {
    borderColor: "#475569",
    backgroundColor: "#334155",
  },
  tierBusinessBody: {
    borderColor: "#64748B",
    backgroundColor: tokens.colors.text,
  },
  executiveBody: {
    position: "absolute",
    width: 26,
    height: 13,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 0.8,
    borderColor: "#475569",
    backgroundColor: "#1E293B",
    shadowColor: tokens.colors.text,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.35,
    shadowRadius: 2.5,
    elevation: 2,
  },
  mopedBody: {
    position: "absolute",
    width: 23,
    height: 8,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 4,
    borderWidth: 1,
    borderColor: tokens.colors.bluePressed,
    backgroundColor: tokens.colors.blue,
  },
  cargoBody: {
    position: "absolute",
    width: 25,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 3,
    borderWidth: 1,
    borderColor: tokens.colors.text,
    backgroundColor: "#475569",
  },
  frontWindow: {
    position: "absolute",
    right: 4,
    width: 6,
    height: 8,
    borderRadius: 2,
    backgroundColor: "#334155",
    borderWidth: 0.5,
    borderColor: "#CBD5E1",
  },
  rearWindow: {
    position: "absolute",
    left: 4,
    width: 5,
    height: 7,
    borderRadius: 2,
    backgroundColor: "#475569",
    borderWidth: 0.5,
    borderColor: "#CBD5E1",
  },
  wheel: {
    position: "absolute",
    width: 5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: tokens.colors.text,
  },
  leftFrontWheel: { top: 1, right: 5 },
  rightFrontWheel: { bottom: 1, right: 5 },
  leftRearWheel: { top: 1, left: 5 },
  rightRearWheel: { bottom: 1, left: 5 },
  frontLight: {
    position: "absolute",
    right: 1,
    width: 2,
    height: 3,
    borderRadius: 1,
    backgroundColor: "#DBEAFE",
  },
  leftLight: { top: 3 },
  rightLight: { bottom: 3 },
  etaBadge: {
    position: "absolute",
    top: -12,
    left: "50%",
    minWidth: 35,
    paddingHorizontal: 4,
    paddingVertical: 2,
    alignItems: "center",
    borderRadius: 6,
    borderWidth: 1,
    transform: [{ translateX: -17 }],
  },
  etaText: {
    color: tokens.colors.text,
    fontSize: 9,
    fontWeight: "800",
  },
});
