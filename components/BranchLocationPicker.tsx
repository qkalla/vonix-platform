import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { VonixMap } from "@/components/map/VonixMap";
import { CenterPin } from "@/components/map/CenterPin";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import { useAppTheme } from "@/services/theme";
import { useLanguage } from "@/services/language";
import { useCurrentLocation } from "@/hooks/useCurrentLocation";
import {
  reverseGeocode,
  searchPlaces,
  type PlaceSearchResult,
} from "@/services/locationSearch";
import { selectionHaptic } from "@/services/haptics";
import type { Coordinate } from "@/type";

const YEREVAN: Coordinate = { lat: 40.1792, lng: 44.4991 };
const SEARCH_DEBOUNCE_MS = 500;
const DRAG_GEOCODE_MS = 350;

export type PickedBranchLocation = {
  address: string;
  latitude: number;
  longitude: number;
};

/**
 * Interactive map + draggable center pin + Yerevan address autocomplete +
 * "Use my current location" GPS — returns a real geocoded branch address.
 */
export function BranchLocationPicker({
  visible,
  initialCoordinate,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  initialCoordinate?: Coordinate | null;
  onCancel: () => void;
  onConfirm: (location: PickedBranchLocation) => void;
}) {
  const tokens = useTokens();
  const { darkMode } = useAppTheme();
  const { language } = useLanguage();
  const styles = createStyles(tokens);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { getCurrentLocation, loading: locating } = useCurrentLocation();
  const cameraRef = useRef<CameraRef>(null);

  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [pin, setPin] = useState<{
    coordinate: Coordinate;
    address: string;
  } | null>(null);
  const [resolving, setResolving] = useState(false);
  const [dragging, setDragging] = useState(false);

  const searchSeq = useRef(0);
  const geocodeSeq = useRef(0);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    setQuery("");
    setSuggestions([]);
    setPin(null);
    setResolving(false);
    setDragging(false);
  }, []);

  useEffect(() => {
    if (!visible) reset();
  }, [visible, reset]);

  // Debounced autocomplete against the real Vonix places service.
  useEffect(() => {
    if (!visible) return undefined;
    const q = query.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSearching(false);
      return undefined;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void searchPlaces(q, controller.signal, language)
        .then((results) => {
          if (seq === searchSeq.current) setSuggestions(results.slice(0, 6));
        })
        .catch(() => {
          if (seq === searchSeq.current) setSuggestions([]);
        })
        .finally(() => {
          if (seq === searchSeq.current) setSearching(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, visible, language]);

  const applyCoordinate = useCallback(
    async (coordinate: Coordinate, addressHint?: string) => {
      const seq = ++geocodeSeq.current;
      setResolving(true);
      let address = addressHint?.trim() ?? "";
      if (!address) {
        try {
          address = (await reverseGeocode(coordinate, language)).description;
        } catch {
          address = `${coordinate.lat.toFixed(5)}, ${coordinate.lng.toFixed(5)}`;
        }
      }
      if (seq !== geocodeSeq.current) return;
      setPin({ coordinate, address });
      setResolving(false);
    },
    [language],
  );

  const handleRegionChange = useCallback(
    (coordinate: Coordinate) => {
      if (!dragging) return;
      const seq = ++geocodeSeq.current;
      if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
      geocodeTimer.current = setTimeout(() => {
        geocodeTimer.current = null;
        setResolving(true);
        void reverseGeocode(coordinate, language)
          .then((result) => {
            if (seq !== geocodeSeq.current) return;
            setPin({ coordinate, address: result.description });
            setResolving(false);
          })
          .catch(() => {
            if (seq !== geocodeSeq.current) return;
            setPin({
              coordinate,
              address: `${coordinate.lat.toFixed(5)}, ${coordinate.lng.toFixed(5)}`,
            });
            setResolving(false);
          });
      }, DRAG_GEOCODE_MS);
    },
    [dragging, language],
  );

  const selectSuggestion = (place: PlaceSearchResult) => {
    selectionHaptic();
    setQuery(place.title ?? place.label);
    setSuggestions([]);
    setDragging(false);
    const coordinate = { lat: place.location.lat, lng: place.location.lng };
    cameraRef.current?.easeTo({
      center: [coordinate.lng, coordinate.lat],
      zoom: 17,
      duration: 500,
      easing: "ease",
    });
    void applyCoordinate(coordinate, place.title ?? place.label);
  };

  const handleUseMyLocation = async () => {
    const coordinate = await getCurrentLocation();
    if (!coordinate) return;
    setDragging(false);
    cameraRef.current?.easeTo({
      center: [coordinate.lng, coordinate.lat],
      zoom: 17,
      duration: 600,
      easing: "ease",
    });
    void applyCoordinate(coordinate);
  };

  const enterDrag = () => {
    selectionHaptic();
    setSuggestions([]);
    setQuery("");
    setDragging(true);
    const point = pin?.coordinate ?? initialCoordinate ?? YEREVAN;
    cameraRef.current?.easeTo({
      center: [point.lng, point.lat],
      zoom: 17,
      duration: 500,
      easing: "ease",
    });
  };

  const confirm = () => {
    if (!pin) return;
    selectionHaptic();
    onConfirm({
      address: pin.address,
      latitude: pin.coordinate.lat,
      longitude: pin.coordinate.lng,
    });
  };

  const initial = initialCoordinate ?? pin?.coordinate ?? YEREVAN;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onCancel}>
      <View style={styles.screen}>
        <VonixMap
          cameraRef={cameraRef}
          darkMode={darkMode}
          initialCenter={initial}
          initialZoom={16}
          initialPitch={0}
          onRegionIsChanging={(event) => {
            if (!event.nativeEvent.userInteraction || !dragging) return;
            const [lng, lat] = event.nativeEvent.center;
            handleRegionChange({ lat, lng });
          }}
          style={StyleSheet.absoluteFill}
        />
        {dragging ? <CenterPin top={Math.round(windowHeight / 2)} /> : null}

        <SafeAreaView edges={[]} pointerEvents="box-none" style={styles.topArea}>
          <View style={[styles.topRow, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close map picker"
              onPress={onCancel}
              style={styles.iconButton}
            >
              <Ionicons name="close" size={22} color={tokens.colors.text} />
            </TouchableOpacity>
            <View style={styles.searchWrap}>
              <Ionicons name="search" size={17} color={tokens.colors.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search Yerevan address…"
                placeholderTextColor={tokens.colors.muted}
                style={styles.searchInput}
                autoCorrect={false}
              />
              {searching ? (
                <ActivityIndicator size="small" color={tokens.colors.blue} />
              ) : null}
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Use my current location"
              disabled={locating}
              onPress={() => void handleUseMyLocation()}
              style={styles.iconButton}
            >
              {locating ? (
                <ActivityIndicator size="small" color={tokens.colors.blue} />
              ) : (
                <Ionicons name="locate" size={20} color={tokens.colors.blue} />
              )}
            </TouchableOpacity>
          </View>
          {suggestions.length > 0 ? (
            <View style={styles.suggestionCard}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {suggestions.map((place) => (
                  <TouchableOpacity
                    key={place.id}
                    accessibilityRole="button"
                    onPress={() => selectSuggestion(place)}
                    style={styles.suggestionRow}
                  >
                    <Ionicons
                      name="location-outline"
                      size={16}
                      color={tokens.colors.blue}
                    />
                    <View style={styles.suggestionCopy}>
                      <Text numberOfLines={1} style={styles.suggestionTitle}>
                        {place.title ?? place.label}
                      </Text>
                      {place.subtitle ? (
                        <Text numberOfLines={1} style={styles.suggestionSubtitle}>
                          {place.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : null}
        </SafeAreaView>

        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.pinCard}>
            {resolving ? (
              <ActivityIndicator size="small" color={tokens.colors.blue} />
            ) : (
              <Ionicons name="location" size={18} color={tokens.colors.blue} />
            )}
            <Text numberOfLines={2} style={styles.pinAddress}>
              {resolving
                ? "Resolving address…"
                : pin?.address ?? "Tap the map or drag to drop a pin"}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={dragging ? () => setDragging(false) : enterDrag}
              style={styles.dragToggle}
            >
              <Text style={styles.dragToggleText}>
                {dragging ? "Done" : "Move pin"}
              </Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={!pin || resolving}
            onPress={confirm}
            style={[styles.confirm, (!pin || resolving) && styles.confirmDisabled]}
          >
            <Text style={styles.confirmText}>Use this location</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (tokens: DesignTokens) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: tokens.colors.background },
    topArea: { ...StyleSheet.absoluteFill, zIndex: 2 },
    topRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      paddingTop: tokens.spacing.sm,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    searchWrap: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      height: 44,
      paddingHorizontal: 12,
      borderRadius: 22,
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    searchInput: {
      flex: 1,
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
    },
    suggestionCard: {
      marginHorizontal: tokens.spacing.md,
      marginTop: tokens.spacing.sm,
      maxHeight: 260,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
      overflow: "hidden",
    },
    suggestionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.colors.border,
    },
    suggestionCopy: { flex: 1 },
    suggestionTitle: {
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "600",
    },
    suggestionSubtitle: {
      color: tokens.colors.muted,
      fontSize: tokens.typography.caption.fontSize,
      marginTop: 1,
    },
    bottom: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      paddingHorizontal: tokens.spacing.md,
      gap: tokens.spacing.sm,
    },
    pinCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: tokens.radii.card,
      backgroundColor: tokens.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.colors.border,
    },
    pinAddress: {
      flex: 1,
      color: tokens.colors.text,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "500",
    },
    dragToggle: { paddingHorizontal: 10, paddingVertical: 6 },
    dragToggleText: {
      color: tokens.colors.blue,
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "700",
    },
    confirm: {
      height: 50,
      borderRadius: tokens.radii.button,
      backgroundColor: tokens.colors.blue,
      alignItems: "center",
      justifyContent: "center",
    },
    confirmDisabled: { opacity: 0.45 },
    confirmText: {
      color: tokens.colors.onPrimary,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "700",
    },
  });
