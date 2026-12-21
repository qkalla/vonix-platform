import {
  Camera,
  Map,
  type CameraRef,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import React, { useMemo, type ReactNode, type Ref } from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import { createVonixMapStyle } from "@/constants/mapStyle";
import { useLanguage } from "@/services/language";
import type { Coordinate } from "@/type";

/** Minimal fallback style used if the custom Carto style fails to build, so the
 * map still renders instead of aborting launch. */
const FALLBACK_MAP_STYLE: import("@maplibre/maplibre-react-native").StyleSpecification = {
  version: 8,
  name: "Vonix Fallback",
  sources: {},
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#F3F5F8" } },
  ],
};

export function VonixMap({
  children,
  darkMode,
  cameraRef,
  onPress,
  onLongPress,
  onRegionWillChange,
  onRegionIsChanging,
  onRegionDidChange,
  onDidFinishRenderingMapFully,
  style,
  initialCenter,
  initialZoom = 16.5,
  initialPitch = 0,
  pitchEnabled = false,
  rotateEnabled = false,
  cameraPadding,
  showPois = false,
}: {
  children?: ReactNode;
  darkMode: boolean;
  cameraRef?: Ref<CameraRef>;
  onPress?: (coordinate: Coordinate) => void;
  onLongPress?: (coordinate: Coordinate) => void;
  onRegionWillChange?: (event: NativeSyntheticEvent<ViewStateChangeEvent>) => void;
  onRegionIsChanging?: (event: NativeSyntheticEvent<ViewStateChangeEvent>) => void;
  onRegionDidChange?: (event: NativeSyntheticEvent<ViewStateChangeEvent>) => void;
  onDidFinishRenderingMapFully?: () => void;
  style?: ViewProps["style"];
  initialCenter?: Coordinate;
  initialZoom?: number;
  initialPitch?: number;
  pitchEnabled?: boolean;
  rotateEnabled?: boolean;
  cameraPadding?: { top?: number; bottom?: number; left?: number; right?: number };
  showPois?: boolean;
}) {
  const { language } = useLanguage();
  const mapStyle = useMemo(() => {
    try {
      return createVonixMapStyle(darkMode, language, showPois);
    } catch (cause) {
      console.error(
        "Could not build the custom map style; using the fallback style.",
        cause,
      );
      return FALLBACK_MAP_STYLE;
    }
  }, [darkMode, language]);

  return (
    <Map
      attribution
      attributionPosition={{ bottom: 24, left: 16 }}
      dragPan
      mapStyle={mapStyle}
      onPress={(event) => {
        const [lng, lat] = event.nativeEvent.lngLat;
        onPress?.({ lat, lng });
      }}
      onLongPress={(event) => {
        const [lng, lat] = event.nativeEvent.lngLat;
        onLongPress?.({ lat, lng });
      }}
      onRegionWillChange={onRegionWillChange}
      onRegionDidChange={onRegionDidChange}
      onRegionIsChanging={onRegionIsChanging}
      onDidFinishRenderingMapFully={onDidFinishRenderingMapFully}
      contentInset={cameraPadding ?? undefined}
      preferredFramesPerSecond={60}
      scaleBar={false}
      style={style}
      logo={false}
      touchPitch={pitchEnabled}
      touchRotate={rotateEnabled}
      touchZoom
    >
      <Camera
        ref={cameraRef}
        initialViewState={
          initialCenter
            ? {
                center: [initialCenter.lng, initialCenter.lat],
                zoom: initialZoom,
                pitch: initialPitch,
                bearing: 0,
              }
            : undefined
        }
        minZoom={5}
        maxZoom={20}
      />
      {children}
    </Map>
  );
}
