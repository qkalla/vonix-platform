import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import type { CameraRef } from "@maplibre/maplibre-react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import SearchBar, { type SearchTarget } from "@/components/SearchBar";
import { VonixMap } from "@/components/map/VonixMap";
import { CenterPin } from "@/components/map/CenterPin";
import { Smooth3DVehicleMarker } from "@/components/map/Smooth3DVehicleMarker";
import { Theme } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import { useLanguage } from "@/services/language";
import { reverseGeocode } from "@/services/locationSearch";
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

const YEREVAN: Coordinate = { lat: 40.1792, lng: 44.5151 };

export default function LocationPickerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { darkMode } = useAppTheme();
  const { t, language } = useLanguage();
  const dispatch = useDispatch<AppDispatch>();
  const { target: targetParam } = useLocalSearchParams<{ target?: string }>();
  const target: SearchTarget =
    targetParam === "origin" ? "origin" : "destination";
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const selectedPlace = target === "origin" ? origin : destination;
  const [pin, setPin] = useState<{
    coordinate: Coordinate;
    place: VonixPlace;
  } | null>(() =>
    selectedPlace
      ? { coordinate: selectedPlace.location, place: selectedPlace }
      : null,
  );
  const [resolving, setResolving] = useState(false);
  const [dragPin, setDragPin] = useState(false);
  const { height: windowHeight } = useWindowDimensions();
  const sequence = useRef(0);
  const dragSequence = useRef(0);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cameraRef = useRef<CameraRef>(null);

  const handleMapPoint = async (coordinate: Coordinate) => {
    const currentSequence = ++sequence.current;
    setResolving(true);
    let description: string;
    try {
      description = (await reverseGeocode(coordinate, language)).description;
    } catch (cause) {
      console.warn("Could not resolve the selected delivery location.", cause);
      description = t("search.pinnedLocation");
    }
    if (currentSequence !== sequence.current) return;
    setPin({ coordinate, place: { location: coordinate, description } });
    setResolving(false);
  };

  const handleCenterChange = (coordinate: Coordinate) => {
    if (!dragPin) return;
    const currentSequence = ++dragSequence.current;
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = setTimeout(() => {
      dragTimer.current = null;
      setResolving(true);
      void reverseGeocode(coordinate, language)
        .then((address) => {
          if (currentSequence !== dragSequence.current) return;
          setPin({
            coordinate,
            place: { location: coordinate, description: address.description },
          });
          setResolving(false);
        })
        .catch((cause: unknown) => {
          if (currentSequence !== dragSequence.current) return;
          console.warn("Could not resolve the dragged pin address.", cause);
          setPin({
            coordinate,
            place: {
              location: coordinate,
              description: t("search.pinnedLocation"),
            },
          });
          setResolving(false);
        });
    }, 300);
  };

  const exitDragPin = () => {
    dragSequence.current += 1;
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = null;
    setDragPin(false);
  };

  const enterDragPin = () => {
    dragSequence.current += 1;
    setPin(null);
    setResolving(false);
    setDragPin(true);
    const point =
      pin?.coordinate ?? selectedPlace?.location ?? origin?.location ?? YEREVAN;
    cameraRef.current?.easeTo({
      center: [point.lng, point.lat],
      zoom: 17,
      pitch: 0,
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
        initialCenter={selectedPlace?.location ?? origin?.location ?? YEREVAN}
        initialZoom={16}
        initialPitch={0}
        onPress={(coordinate) => {
          if (!dragPin) void handleMapPoint(coordinate);
        }}
        onLongPress={(coordinate) => {
          if (!dragPin) void handleMapPoint(coordinate);
        }}
        onRegionIsChanging={(event) => {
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
            title={t("search.pinnedLocation")}
            description={pin.place.description}
            deadReckoning={false}
          />
        ) : null}
        {!pin && selectedPlace && !dragPin ? (
          <Smooth3DVehicleMarker
            category="flag"
            coordinate={selectedPlace.location}
            title={t("search.pinnedLocation")}
            description={selectedPlace.description}
            deadReckoning={false}
          />
        ) : null}
      </VonixMap>
      {dragPin ? <CenterPin top={Math.round(windowHeight / 2)} /> : null}

      <SafeAreaView edges={["top"]} pointerEvents="box-none" style={styles.safeArea}>
        <View style={styles.topPanel}>
          <TouchableOpacity
            accessibilityLabel={t("nav.returnMap")}
            accessibilityRole="button"
            onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={20} color={Theme.colors.text} />
          </TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={styles.title}>{t("food.deliveryAddress")}</Text>
          </View>
        </View>
        <View style={styles.searchCard}>
          <SearchBar
            target={target}
            autoFocus={false}
            onLocationSelected={() => {
              selectionHaptic();
              if (router.canGoBack()) router.back();
              else router.replace("/(tabs)");
            }}
            onChooseOnMap={enterDragPin}
          />
        </View>
      </SafeAreaView>

      <View style={[styles.bottomPanel, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.pinHint}>
          {resolving ? (
            <ActivityIndicator size="small" color={Theme.colors.blue} />
          ) : (
            <Ionicons name="location-outline" size={19} color={Theme.colors.blue} />
          )}
          <Text numberOfLines={2} style={styles.pinText}>
            {resolving
              ? t("locationPicker.resolving")
              : pin?.place.description ??
                selectedPlace?.description ??
                t("locationPicker.tapMap")}
          </Text>
          {pin ? (
            <TouchableOpacity
              accessibilityLabel={t("locationPicker.clearPin")}
              accessibilityRole="button"
              onPress={() => setPin(null)}
            >
              <Ionicons name="close-circle" size={20} color={Theme.colors.muted} />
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
              <Ionicons name="close" size={18} color={Theme.colors.text} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            disabled={!pin || resolving}
            onPress={confirmPin}
            style={[
              styles.confirmButton,
              dragPin && styles.confirmButtonFlex,
              (!pin || resolving) && styles.disabled,
            ]}
          >
            <Text style={styles.confirmText}>{t("locationPicker.confirm")}</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Theme.colors.background },
  safeArea: { ...StyleSheet.absoluteFill, zIndex: 2 },
  topPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    paddingTop: 6,
  },
  backButton: {
    width: 43,
    height: 43,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
  },
  headerCopy: { flex: 1, gap: 3 },
  title: { color: Theme.colors.text, fontSize: 17, fontWeight: "900" },
  searchCard: {
    marginHorizontal: 14,
    marginTop: 12,
    padding: 8,
    borderRadius: 20,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    ...Theme.card,
  },
  bottomPanel: {
    position: "absolute",
    zIndex: 2,
    left: 12,
    right: 12,
    bottom: 0,
    gap: 10,
    padding: 14,
    borderRadius: 22,
    backgroundColor: Theme.colors.surface,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    ...Theme.card,
  },
  pinHint: { flexDirection: "row", alignItems: "center", gap: 10 },
  pinText: { flex: 1, color: Theme.colors.text, fontSize: 12, lineHeight: 17 },
  confirmRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  dragCancel: {
    width: 50,
    height: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.surface,
  },
  confirmButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    borderRadius: 16,
    backgroundColor: Theme.colors.blue,
  },
  confirmButtonFlex: { flex: 1 },
  confirmText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900" },
  disabled: { opacity: 0.45 },
});
