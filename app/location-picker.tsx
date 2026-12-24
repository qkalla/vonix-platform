import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import SearchBar, { type SearchTarget } from "@/components/SearchBar";
import { VonixMap } from "@/components/map/VonixMap";
import { CenterPin } from "@/components/map/CenterPin";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { useTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { useLanguage } from "@/services/language";
import { useUiText } from "@/components/ui/i18n";
import { reverseGeocode, reverseGeocodeClientFirst, cleanDescription } from "@/services/locationSearch";
import { getSavedPlaces, type SavedPlace } from "@/services/savedPlaces";
import {
  getRecentPlaces,
  type RecentPlace,
} from "@/services/recentPlaces";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import { selectionHaptic } from "@/services/haptics";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  selectDestination,
  selectOrigin,
  setDestination,
  setOrigin,
} from "@/store/vonixSlices";
import type { Coordinate, VonixPlace } from "@/type";

const YEREVAN_CENTER: Coordinate = { lat: 40.1792, lng: 44.4991 };

export default function LocationPickerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const styles = createStyles(tokens, darkMode);
  const { t, language } = useLanguage();
  const { tt } = useUiText();
  const dispatch = useDispatch<AppDispatch>();
  const { target: targetParam } = useLocalSearchParams<{ target?: string }>();
  const target: SearchTarget =
    targetParam === "origin" ? "origin" : "destination";
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const selectedPlace = target === "origin" ? origin : destination;
  const initialCoordinate =
    selectedPlace?.location ?? origin?.location ?? YEREVAN_CENTER;
  const [pin, setPin] = useState<{
    coordinate: Coordinate;
    place: VonixPlace;
  } | null>(() =>
    selectedPlace
      ? { coordinate: selectedPlace.location, place: selectedPlace }
      : null,
  );
  const [resolving, setResolving] = useState(!!selectedPlace && !selectedPlace.description);
  const [dragPin, setDragPin] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [recentPlaces, setRecentPlaces] = useState<RecentPlace[]>([]);
  const { getCurrentLocation, loading: locating } = useCurrentLocation();
  const searchInputRef = useRef<TextInput>(null);
  const { height: windowHeight } = useWindowDimensions();
  const sequence = useRef(0);
  const dragSequence = useRef(0);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragAbort = useRef<AbortController | null>(null);
  const cameraRef = useRef<CameraRef>(null);
  const [mapRetryNonce, setMapRetryNonce] = useState(0);
  const [mapLoadError, setMapLoadError] = useState<string | null>(null);

  const handleMapLoadError = useCallback((reason: string) => {
    setMapLoadError(reason);
  }, []);

  const retryMap = useCallback(() => {
    Keyboard.dismiss();
    setMapRetryNonce((n) => n + 1);
    setMapLoadError(null);
  }, []);

  const handleMapPoint = async (coordinate: Coordinate) => {
    const currentSequence = ++sequence.current;
    // Set the pin immediately so the map never shows an empty/unresolved state.
    setPin({
      coordinate,
      place: { location: coordinate, description: t("locationPicker.resolving") },
    });
    setResolving(true);
    let description: string;
    // 4s AbortController timeout so reverse geocode never spins forever.
    const controller = new AbortController();
    const geoTimer = setTimeout(() => controller.abort(), 4000);
    try {
      description = (await reverseGeocodeClientFirst(coordinate, language, controller.signal)).description;
    } catch (cause) {
      clearTimeout(geoTimer);
      console.warn("Could not resolve the selected delivery location.", cause);
      description = t("search.mapPoint");
    }
    clearTimeout(geoTimer);
    if (currentSequence !== sequence.current) return;
    setPin({
      coordinate,
      place: { location: coordinate, description: cleanDescription(description) },
    });
    setResolving(false);
  };

  const handleCenterChange = (coordinate: Coordinate) => {
    if (!dragPin) return;
    setDragging(true);
    const currentSequence = ++dragSequence.current;
    // Update the pin coordinate immediately so the label follows the pin.
    setPin({
      coordinate,
      place: { location: coordinate, description: t("locationPicker.resolving") },
    });
    if (dragTimer.current) clearTimeout(dragTimer.current);
    // 250ms debounce with an AbortController so a fast pan never fires a
    // stale reverse-geocode that resolves after the map has settled elsewhere.
    dragTimer.current = setTimeout(() => {
      dragTimer.current = null;
      if (dragAbort.current) dragAbort.current.abort();
      const controller = new AbortController();
      dragAbort.current = controller;
    // 4s timeout on reverse geocode so dragging never hangs.
    const geoTimer = setTimeout(() => controller.abort(), 4000);
    void reverseGeocodeClientFirst(coordinate, language, controller.signal)
        .then((address) => {
          if (currentSequence !== dragSequence.current || controller.signal.aborted) return;
          setPin({
            coordinate,
            place: { location: coordinate, description: cleanDescription(address.description) },
          });
          setResolving(false);
          setDragging(false);
          // Subtle haptic tick when the pin lands on the new center.
          void import("@/services/haptics").then(({ selectionHaptic }) => selectionHaptic()).catch(() => undefined);
        })
        .catch((cause: unknown) => {
          if (currentSequence !== dragSequence.current || controller.signal.aborted) return;
          console.warn("Could not resolve the dragged pin address.", cause);
          setPin({
            coordinate,
            place: {
              location: coordinate,
              description: t("search.mapPoint"),
            },
          });
          setResolving(false);
          setDragging(false);
        });
    }, 250);
  };

  const exitDragPin = () => {
    dragSequence.current += 1;
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = null;
    setDragPin(false);
  };

  const enterDragPin = () => {
    dragSequence.current += 1;
    setDragPin(true);
    const point = pin?.coordinate ?? selectedPlace?.location ?? origin?.location ?? YEREVAN_CENTER;
    if (!pin) {
      setPin({
        coordinate: point,
        place: { location: point, description: t("locationPicker.resolving") },
      });
      setResolving(true);
      void reverseGeocodeClientFirst(point, language)
        .then((address) => {
          setPin({
            coordinate: point,
            place: { location: point, description: cleanDescription(address.description) },
          });
          setResolving(false);
        })
        .catch(() => {
          setPin({
            coordinate: point,
            place: {
              location: point,
              description: cleanDescription(t("search.mapPoint")),
            },
          });
          setResolving(false);
        });
    }
    cameraRef.current?.easeTo({
      center: [point.lng, point.lat],
      zoom: 17,
      pitch: 0,
      duration: 600,
      easing: "ease",
    });
  };

  React.useEffect(() => {
    let active = true;
    void Promise.all([getSavedPlaces(), getRecentPlaces()])
      .then(([saved, recent]) => {
        if (!active) return;
        setSavedPlaces(saved);
        setRecentPlaces(recent);
      })
      .catch((cause: unknown) => {
        console.warn("Saved and recent places could not be loaded.", cause);
      });
    return () => {
      active = false;
    };
  }, []);

  // Resolve the initial pin's address when we have a coordinate but no
  // description yet (e.g. opening on a previously saved place without text).
  React.useEffect(() => {
    if (!pin || !resolving) return;
    let active = true;
    let currentSequence = ++sequence.current;
    void reverseGeocodeClientFirst(pin.coordinate, language)
        .then((address) => {
          if (!active || currentSequence !== sequence.current) return;
          setPin({
            coordinate: pin.coordinate,
            place: { location: pin.coordinate, description: cleanDescription(address.description) },
          });
          setResolving(false);
        })
        .catch(() => {
          if (!active || currentSequence !== sequence.current) return;
          setPin({
            coordinate: pin.coordinate,
            place: {
              location: pin.coordinate,
              description: cleanDescription(t("search.mapPoint")),
            },
          });
          setResolving(false);
        });
    return () => {
      active = false;
    };
  }, [pin, resolving, language]);

  const applyPlace = (place: VonixPlace) => {
    selectionHaptic();
    dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  const useMyLocation = async () => {
    const coordinate = await getCurrentLocation();
    if (!coordinate) return;
    let description = t("home.currentLocationLabel");
    try {
      description = (await reverseGeocodeClientFirst(coordinate, language)).description;
    } catch {
      // Keep the coordinate even if reverse geocoding is unavailable.
    }
    const place = {
      location: coordinate,
      description: cleanDescription(description),
    };
    sequence.current += 1;
    dragSequence.current += 1;
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = null;
    setDragPin(false);
    dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
    setPin({ coordinate, place });
    searchInputRef.current?.blur();
    cameraRef.current?.easeTo({
      center: [coordinate.lng, coordinate.lat],
      zoom: 17,
      duration: 600,
      easing: "ease",
    });
  };

  const confirmPin = () => {
    if (!pin) return;
    selectionHaptic();
    exitDragPin();
    dispatch(target === "origin" ? setOrigin(pin.place) : setDestination(pin.place));
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  };

  return (
    <View style={styles.screen}>
      <StatusBar style={darkMode ? "light" : "dark"} />
      <VonixMap
        cameraRef={cameraRef}
        darkMode={darkMode}
        initialCenter={initialCoordinate}
        initialZoom={16}
        initialPitch={0}
        mapRetryNonce={mapRetryNonce}
        onDidFailLoadingMap={handleMapLoadError}
        onPress={(coordinate) => {
          Keyboard.dismiss();
          if (!dragPin) void handleMapPoint(coordinate);
        }}
        onLongPress={(coordinate) => {
          Keyboard.dismiss();
          if (!dragPin) void handleMapPoint(coordinate);
        }}
        onRegionIsChanging={(event) => {
          Keyboard.dismiss();
          if (!event.nativeEvent.userInteraction) return;
          const [lng, lat] = event.nativeEvent.center;
          handleCenterChange({ lat, lng });
        }}
        onRegionDidChange={(event) => {
          const [lng, lat] = event.nativeEvent.center;
          handleCenterChange({ lat, lng });
        }}
        style={StyleSheet.absoluteFill}
      >
        {pin && !dragPin ? (
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={pin.coordinate}
            title={t("search.mapPoint")}
            description={pin.place.description}
            deadReckoning={false}
          />
        ) : null}
        {!pin && selectedPlace && !dragPin ? (
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={selectedPlace.location}
            title={t("search.mapPoint")}
            description={selectedPlace.description}
            deadReckoning={false}
          />
        ) : null}
      </VonixMap>
      {mapLoadError && (
        <View style={styles.mapErrorBanner}>
          <Text style={styles.mapErrorText}>{mapLoadError}</Text>
          <TouchableOpacity
            accessibilityLabel="Retry map"
            accessibilityRole="button"
            onPress={retryMap}
            style={styles.mapErrorRetry}
          >
            <Text style={styles.mapErrorRetryText}>Retry map</Text>
          </TouchableOpacity>
        </View>
      )}
      {dragPin ? (
        <CenterPin top={Math.round(windowHeight / 2)} lifted={dragging} />
      ) : null}

      <SafeAreaView edges={["top"]} pointerEvents="box-none" style={styles.safeArea}>
        <View style={styles.topPanel}>
          <TouchableOpacity
            accessibilityLabel={t("nav.returnMap")}
            accessibilityRole="button"
            onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={20} color={tokens.colors.text} />
          </TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{t("food.deliveryAddress")}</Text>
          </View>
        </View>
        <View style={styles.searchRow}>
          <View style={styles.searchCard}>
            <SearchBar
              target={target}
              autoFocus={false}
              inputRef={searchInputRef}
              onLocationSelected={() => {
                selectionHaptic();
                if (router.canGoBack()) router.back();
                else router.replace("/(tabs)");
              }}
              onChooseOnMap={enterDragPin}
              onUseCurrentLocation={() => void useMyLocation()}
            />
          </View>
        </View>
      </SafeAreaView>

      <View style={[styles.bottomPanel, { paddingBottom: insets.bottom + 14 }]}>
        {(savedPlaces.length > 0 || recentPlaces.length > 0) && !pin ? (
          <View style={styles.savedSection}>
            <Text style={styles.savedTitle}>{t("home.savedPlaces")}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.savedRow}
            >
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => searchInputRef.current?.focus()}
                style={styles.savedChip}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={16}
                  color={tokens.colors.ink}
                />
                <Text
                  numberOfLines={1}
                  style={[styles.savedChipText, { color: tokens.colors.ink }]}
                >
                  {t("account.addAddress")}
                </Text>
              </TouchableOpacity>
              {savedPlaces.map((entry) => (
                <TouchableOpacity
                  key={`saved-${entry.id}`}
                  accessibilityRole="button"
                  onPress={() => applyPlace(entry.place)}
                  style={styles.savedChip}
                >
                  <Ionicons
                    name="bookmark"
                    size={14}
                    color={tokens.colors.muted}
                  />
                  <View style={styles.savedChipCopy}>
                    <Text numberOfLines={1} style={styles.savedChipLabel}>
                      {entry.label}
                    </Text>
                    <Text numberOfLines={1} style={styles.savedChipAddress}>
                      {cleanDescription(entry.place.description)}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
              {recentPlaces.slice(0, 4).map((entry) => (
                <TouchableOpacity
                  key={`recent-${entry.id}`}
                  accessibilityRole="button"
                  onPress={() => applyPlace(entry.place)}
                  style={styles.savedChip}
                >
                  <Ionicons
                    name="time-outline"
                    size={14}
                    color={tokens.colors.muted}
                  />
                  <View style={styles.savedChipCopy}>
                    <Text numberOfLines={1} style={styles.savedChipLabel}>
                      {entry.label}
                    </Text>
                    <Text numberOfLines={1} style={styles.savedChipAddress}>
                      {cleanDescription(entry.place.description)}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}
        <View style={styles.pinHint}>
          {resolving ? (
            <ActivityIndicator size="small" color={tokens.colors.ink} />
          ) : (
            <Ionicons name="location-outline" size={19} color={tokens.colors.ink} />
          )}
          <Text numberOfLines={2} style={styles.pinText}>
            {resolving
              ? t("locationPicker.resolving")
              : dragPin && dragging
                ? tt("pinpoint.moveMap", "Move map to adjust pin")
                : dragPin && pin?.place.description
                  ? cleanDescription(pin.place.description)
                  : pin?.place.description
                    ? cleanDescription(pin.place.description ?? "")
                    : selectedPlace?.description
                      ? cleanDescription(selectedPlace.description)
                      : t("locationPicker.tapMap")}
          </Text>
          {pin ? (
            <TouchableOpacity
              accessibilityLabel={t("locationPicker.clearPin")}
              accessibilityRole="button"
              onPress={() => setPin(null)}
            >
              <Ionicons name="close-circle" size={20} color={tokens.colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.confirmRow}>
          {dragPin ? (
            <TouchableOpacity
              accessibilityLabel={t("pinpoint.cancel")}
              accessibilityRole="button"
              onPress={exitDragPin}
              style={styles.dragCancel}
            >
              <Ionicons name="close" size={18} color={tokens.colors.text} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            disabled={!pin}
            onPress={confirmPin}
            style={[
              styles.confirmButton,
              dragPin && styles.confirmButtonFlex,
              !pin && styles.disabled,
            ]}
          >
            <Text style={styles.confirmText}>{t("locationPicker.confirm")}</Text>
            <Ionicons name="arrow-forward" size={18} color={tokens.colors.onPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const createStyles = (tokens: ReturnType<typeof useTokens>, darkMode: boolean) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.colors.background },
  safeArea: { ...StyleSheet.absoluteFill, zIndex: 2 },
  topPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
    backgroundColor: tokens.colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  backButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  headerCopy: { flex: 1, gap: tokens.spacing.xxs },
  title: {
    color: tokens.colors.text,
    fontSize: tokens.typography.cardTitle.fontSize,
    fontWeight: "600",
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginHorizontal: tokens.spacing.md,
    marginTop: tokens.spacing.md,
  },
  searchCard: {
    flex: 1,
    padding: tokens.spacing.xs,
    borderRadius: tokens.radii.card,
    backgroundColor: darkMode ? "#27272A" : "#F4F5F6",
    ...tokens.shadows.floating,
  },
  locateButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  savedSection: { gap: tokens.spacing.xs },
  savedTitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  savedRow: { gap: tokens.spacing.xs, paddingRight: tokens.spacing.xxs },
  savedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    maxWidth: 210,
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.background,
  },
  savedChipCopy: { flexShrink: 1, gap: tokens.spacing.xxs },
  savedChipLabel: {
    color: tokens.colors.text,
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  savedChipAddress: {
    color: tokens.colors.muted,
    fontSize: 10,
    lineHeight: tokens.typography.captionSmall.lineHeight,
  },
  savedChipText: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "600" },
  mapErrorBanner: {
    position: "absolute",
    bottom: 120,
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
  mapErrorText: {
    flex: 1,
    fontSize: 12,
    color: "#B91C1C",
  },
  mapErrorRetry: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#111827",
  },
  mapErrorRetryText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "600",
  },
  bottomPanel: {
    position: "absolute",
    zIndex: 2,
    left: tokens.spacing.md,
    right: tokens.spacing.md,
    bottom: 0,
    gap: tokens.spacing.sm,
    paddingVertical: tokens.spacing.lg,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    ...tokens.shadows.floating,
  },
  pinHint: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
  },
  pinText: {
    flex: 1,
    color: tokens.colors.text,
    fontSize: tokens.typography.label.fontSize,
    lineHeight: tokens.typography.label.lineHeight,
  },
  confirmRow: { flexDirection: "row", gap: tokens.spacing.sm, alignItems: "center" },
  dragCancel: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.card,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  confirmButton: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    backgroundColor: tokens.colors.ink,
  },
  confirmButtonFlex: { flex: 1 },
  confirmText: {
    color: tokens.colors.onPrimary,
    fontSize: tokens.typography.label.fontSize,
    fontWeight: "600",
  },
  disabled: { opacity: 0.45 },
});
