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

const YEREVAN: Coordinate = { lat: 40.1792, lng: 44.5151 };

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
  initialCenter = YEREVAN,
  initialZoom = 16.5,
  initialPitch = 0,
  pitchEnabled = false,
  rotateEnabled = false,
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
}) {
  const { language } = useLanguage();
  const mapStyle = useMemo(
    () => createVonixMapStyle(darkMode, language),
    [darkMode, language],
  );

  return (
    <Map
      attribution
      attributionPosition={{ bottom: 6, left: 8 }}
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
        initialViewState={{
          center: [initialCenter.lng, initialCenter.lat],
          zoom: initialZoom,
          pitch: initialPitch,
          bearing: 0,
        }}
        minZoom={12}
        maxZoom={20}
      />
      {children}
    </Map>
  );
}
