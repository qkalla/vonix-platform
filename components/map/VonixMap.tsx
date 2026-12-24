import {
  Camera,
  Map,
  type CameraRef,
  type ViewStateChangeEvent,
} from "@maplibre/maplibre-react-native";
import React, {
  useCallback,
  useMemo,
  type ReactNode,
  type Ref,
  useState,
  useRef,
} from "react";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { createVonixMapStyle } from "@/constants/mapStyle";
import { AppText as Text } from "@/components/ui";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { useTokens } from "@/components/ui/useTokens";
import type { Coordinate } from "@/type";

const YEREVAN: { lat: number; lng: number } = { lat: 40.18, lng: 44.51 };

export function isValidLngLat(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

const DEFAULT_CENTER: Coordinate = { lat: 40.1792, lng: 44.4991 };

// Dark theme tile variant — CARTO dark matter basemap.
// Falls back to the same streets tileset if the dark endpoint is unreachable;
// MapLibre will render the background color until tiles arrive.
const CARTO_DARK_TILESET_VERSION = "20261026-01";
const cartoDarkTilesUrl = `https://tiles.basemaps.cartocdn.com/v/${CARTO_DARK_TILESET_VERSION}/vectortiles/carto.dark/v2/{z}/{x}/{y}.mvt?key=${process.env.EXPO_PUBLIC_CARTO_API_KEY?.trim() || "eyJhbGciOiJIUzI1NiJ9.eyJhIjoiYWNfZzI5b3g5dDAiLCJqdGk6IjVmOWMxODYwNWYwNWM0YzRmM2JkNzA4NjdjY2M4ZjM4In0.2qRDEng1soyQa9ydB0fJFLmDZIWaDyYUFjOwEM-xPbk"}`;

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
  onDidFailLoadingMap,
  style,
  initialCenter,
  initialZoom = 16.5,
  initialPitch = 0,
  pitchEnabled = false,
  rotateEnabled = false,
  cameraPadding,
  showPois = false,
  mapRetryNonce = 0,
  loadingMessage = "Loading map…",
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
  onDidFailLoadingMap?: (reason: string) => void;
  style?: ViewProps["style"];
  initialCenter?: Coordinate;
  initialZoom?: number;
  initialPitch?: number;
  pitchEnabled?: boolean;
  rotateEnabled?: boolean;
  cameraPadding?: { top?: number; bottom?: number; left?: number; right?: number };
  showPois?: boolean;
  mapRetryNonce?: number;
  loadingMessage?: string;
}) {
  const { language } = useLanguage();
  const { darkMode: appDarkMode } = useAppTheme();
  const tokens = useTokens();

  const resolvedDarkMode = darkMode ?? appDarkMode;
  const bgColor = resolvedDarkMode ? "#0F172A" : "#EEF2F6";

  const validCenter = useMemo<Coordinate>(() => {
    const c = initialCenter ?? DEFAULT_CENTER;
    return isValidLngLat(c.lat, c.lng) ? c : DEFAULT_CENTER;
  }, [initialCenter]);

  const mapStyle = useMemo(() => {
    try {
      return createVonixMapStyle(resolvedDarkMode, language, showPois);
    } catch (cause) {
      console.error(
        "Could not build custom map style; using minimal fallback.",
        cause,
      );
      return {
        version: 8 as const,
        name: "Vonix Fallback",
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": bgColor },
          },
        ],
      };
    }
  }, [resolvedDarkMode, language, showPois, bgColor]);

  const [styleLoaded, setStyleLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(mapRetryNonce);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cameraStateRef = useRef<{ lng: number; lat: number; zoom: number } | null>(
    null,
  );

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const markStyleLoaded = useCallback(() => {
    clearWatchdog();
    setStyleLoaded(true);
    setLoadError(null);
  }, [clearWatchdog]);

  const handleStyleFail = useCallback(
    (_event: NativeSyntheticEvent<null>) => {
      clearWatchdog();
      const reason = "Map style failed to load.";
      console.error("Map style load failure:", reason);
      setLoadError(reason);
      setStyleLoaded(true);
      onDidFailLoadingMap?.(reason);
    },
    [clearWatchdog, onDidFailLoadingMap],
  );

  // Start watchdog once per mount; never reset on re-render or region change.
  // Cleared on any style-load success/failure.
  React.useEffect(() => {
    watchdogRef.current = setTimeout(() => {
      if (!styleLoaded && !loadError) {
        const reason = "Map style did not finish loading within 2.5 seconds.";
        console.warn(reason);
        setLoadError(reason);
        setStyleLoaded(true);
        onDidFailLoadingMap?.(reason);
      }
    }, 2500);
    return clearWatchdog;
  }, [clearWatchdog, onDidFailLoadingMap]);

  // Also clear loading veil on first successful region change (tiles are
  // rendering), in case MapLibre never fires the style-load events.
  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const { center, zoom } = event.nativeEvent;
      if (center && zoom != null) {
        cameraStateRef.current = { lng: center[0], lat: center[1], zoom };
        if (!styleLoaded && !loadError) {
          setStyleLoaded(true);
        }
      }
      onRegionDidChange?.(event);
    },
    [onRegionDidChange, styleLoaded, loadError],
  );

  const cameraCenter = useMemo<{ lng: number; lat: number }>(() => {
    if (cameraStateRef.current) return cameraStateRef.current;
    return validCenter
      ? { lng: validCenter.lng, lat: validCenter.lat }
      : DEFAULT_CENTER;
  }, [cameraStateRef.current, validCenter]);

  const cameraZoom = useMemo(
    () => cameraStateRef.current?.zoom ?? initialZoom,
    [cameraStateRef.current?.zoom, initialZoom],
  );

  const handleRetry = useCallback(() => {
    setRetryNonce((n) => n + 1);
    setLoadError(null);
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: bgColor }]}>
      <Map
        key={`${resolvedDarkMode ? "dark" : "light"}-${retryNonce}`}
        attribution
        attributionPosition={{ bottom: 24, left: 16 }}
        dragPan
        mapStyle={mapStyle as unknown as string}
        onPress={(event) => {
          const [lng, lat] = event.nativeEvent.lngLat;
          onPress?.({ lat, lng });
        }}
        onLongPress={(event) => {
          const [lng, lat] = event.nativeEvent.lngLat;
          onLongPress?.({ lat, lng });
        }}
        onRegionWillChange={onRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
        onRegionIsChanging={onRegionIsChanging}
        onDidFinishLoadingStyle={markStyleLoaded}
        onDidFinishLoadingMap={markStyleLoaded}
        onDidFinishRenderingMapFully={() => {
          markStyleLoaded();
          onDidFinishRenderingMapFully?.();
        }}
        onDidFailLoadingMap={handleStyleFail}
        contentInset={cameraPadding ?? undefined}
        preferredFramesPerSecond={60}
        scaleBar={false}
        style={[StyleSheet.absoluteFill, style]}
        logo={false}
        touchPitch={pitchEnabled}
        touchRotate={rotateEnabled}
        touchZoom
      >
        <Camera
          ref={cameraRef}
          initialViewState={
            cameraCenter
              ? {
                  center: [cameraCenter.lng, cameraCenter.lat],
                  zoom: cameraZoom,
                  pitch: initialPitch,
                  bearing: 0,
                }
              : undefined
          }
          minZoom={5}
          maxZoom={20}
        />
        {children}
        {!styleLoaded && !loadError ? (
          <View
            pointerEvents="none"
            style={[
              styles.loadingOverlay,
              { backgroundColor: "rgba(255, 255, 255, 0.5)" },
            ]}
          >
            <ActivityIndicator size="small" color="#6B7280" />
            <Text variant="captionSmall" style={styles.loadingText}>
              {loadingMessage}
            </Text>
          </View>
        ) : null}
        {loadError && (
          <View style={styles.errorBanner}>
            <Text variant="captionSmall" style={styles.errorText}>
              {loadError}
            </Text>
            <TouchableOpacity
              accessibilityLabel="Retry map"
              accessibilityRole="button"
              onPress={handleRetry}
              style={styles.errorRetry}
            >
              <Text style={styles.errorRetryText}>Retry map</Text>
            </TouchableOpacity>
          </View>
        )}
      </Map>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 5,
  },
  loadingText: {
    marginTop: 8,
    fontSize: 12,
    color: "#6B7280",
  },
  errorBanner: {
    position: "absolute",
    bottom: 60,
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: "rgba(255, 255, 255, 0.9)",
    borderWidth: 1,
    borderColor: "#FCA5A5",
    zIndex: 20,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: "#B91C1C",
  },
  errorRetry: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#111827",
    marginLeft: 8,
  },
  errorRetryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
});
