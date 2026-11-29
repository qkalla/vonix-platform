import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Keyboard, StyleSheet, TextInput, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { useDispatch, useSelector } from "react-redux";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
import type { AppDispatch } from "@/store/store";
import {
  selectDestination,
  selectOrigin,
  selectRouteStops,
  setRouteStop,
  setDestination,
  setOrigin,
} from "@/store/vonixSlices";
import type { VonixPlace } from "@/type";
import { useLanguage } from "@/services/language";
import { useAppTheme } from "@/services/theme";
import { selectionHaptic } from "@/services/haptics";
import {
  cleanAddressText,
  cleanPlaceSearchResult,
  searchPlaces,
  type PlaceSearchResult,
} from "@/services/locationSearch";
import { getSavedPlaces } from "@/services/savedPlaces";
import {
  getRecentPlaces,
  rememberRecentPlace,
} from "@/services/recentPlaces";
import {
  getFrequentPlaces,
  recordPlaceVisit,
  type HabitPlaceVisit,
} from "@/services/habits";

export type SearchTarget = "origin" | "destination";

const EARTH_RADIUS_KM = 6371;

function distanceKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(from.lat)) *
      Math.cos(toRad(to.lat)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

function formatSuggestionDistance(km: number): string {
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export default function SearchBar({
  target = "origin",
  onFocusChange,
  onLocationSelected,
  onUseCurrentLocation,
  onChooseOnMap,
  stopIndex,
  placeholderOverride,
  forceDark = false,
  disabled = false,
  autoFocus = false,
  inputRef,
  style,
}: {
  target?: SearchTarget;
  onFocusChange?: (focused: boolean) => void;
  onLocationSelected?: (target: SearchTarget, place: VonixPlace) => void;
  onUseCurrentLocation?: () => void;
  onChooseOnMap?: () => void;
  stopIndex?: number;
  placeholderOverride?: string;
  forceDark?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  inputRef?: React.Ref<TextInput>;
  style?: StyleProp<ViewStyle>;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const isDark = forceDark || darkMode;
  const tokens = useTokens();
  const styles = createStyles(tokens);
  const origin = useSelector(selectOrigin);
  const destination = useSelector(selectDestination);
  const stops = useSelector(selectRouteStops);
  const selectedPlace =
    stopIndex === undefined
      ? target === "origin"
        ? origin
        : destination
      : stops[stopIndex] ?? null;
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [searchResult, setSearchResult] = useState<{
    query: string;
    suggestions: PlaceSearchResult[];
  }>({ query: "", suggestions: [] });
  const [searchingQuery, setSearchingQuery] = useState("");
  const [resolving, setResolving] = useState(false);
  const [searchFailure, setSearchFailure] = useState<{
    query: string;
    message: string;
  } | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const [recentPlaces, setRecentPlaces] = useState<
    Awaited<ReturnType<typeof getRecentPlaces>>
  >([]);
  const [savedPlaces, setSavedPlaces] = useState<
    Awaited<ReturnType<typeof getSavedPlaces>>
  >([]);
  const [frequentPlaces, setFrequentPlaces] = useState<HabitPlaceVisit[]>([]);
  const blurTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const normalizedQuery = query.trim();
  const suggestions =
    searchResult.query === normalizedQuery ? searchResult.suggestions : [];
  const localSuggestions: PlaceSearchResult[] = [
    ...frequentPlaces.map((entry) => ({
      id: `frequent-${entry.key}`,
      placeId: entry.key,
      label: entry.label,
      subtitle: `Frequent · ${entry.place.description}`,
      location: entry.place.location,
    })),
    ...recentPlaces.map((entry) => ({
      id: `recent-${entry.id}`,
      placeId: entry.id,
      label: entry.label,
      subtitle: entry.place.description,
      location: entry.place.location,
    })),
    ...savedPlaces.map((entry) => ({
      id: `saved-${entry.id}`,
      placeId: entry.id,
      label: entry.label,
      subtitle: entry.place.description,
      location: entry.place.location,
    })),
  ].filter(
    (entry, index, entries) =>
      entries.findIndex(
        (candidate) =>
          candidate.location.lat === entry.location.lat &&
          candidate.location.lng === entry.location.lng,
      ) === index,
  );
  const visibleSuggestions =
    normalizedQuery.length >= 2 ? suggestions : localSuggestions;
  const dedupedSuggestions = visibleSuggestions.filter(
    (entry, index, entries) =>
      entries.findIndex((candidate) => candidate.id === entry.id) === index,
  );
  const listData = dedupedSuggestions.map((entry, index) => ({
    ...entry,
    rowKey: `${entry.id}#${index}`,
  }));
  const searching =
    focused && searchingQuery === normalizedQuery && normalizedQuery.length >= 2;
  const searchError =
    searchFailure?.query === normalizedQuery ? searchFailure.message : null;
  const placeholder = placeholderOverride ??
    (target === "origin" ? t("search.pickup") : t("search.destination"));
  const palette = tokens.colors;

  useEffect(
    () => () => {
      if (blurTimeout.current) clearTimeout(blurTimeout.current);
    },
    [],
  );

  useEffect(() => {
    const searchTerm = query.trim();
    if (!focused || searchTerm.length < 2) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingQuery(searchTerm);
      setSearchFailure(null);
      void searchPlaces(searchTerm, controller.signal, language)
        .then((results) => {
          setSearchResult({
            query: searchTerm,
            suggestions: results.slice(0, 6),
          });
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.warn(
            "Address search is temporarily unavailable; use a cached result or select the location on the map.",
          );
          setSearchResult({
            query: searchTerm,
            suggestions: [],
          });
          setSearchFailure({
            query: searchTerm,
            message: t("search.unavailable"),
          });
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchingQuery("");
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, language, query, retryVersion, t]);

  useEffect(() => {
    let active = true;
    void Promise.all([getRecentPlaces(), getSavedPlaces(), getFrequentPlaces(4)])
      .then(([recent, saved, frequent]) => {
        if (!active) return;
        setRecentPlaces(recent);
        setSavedPlaces(saved);
        setFrequentPlaces(frequent);
      })
      .catch((cause: unknown) => {
        console.warn("Recent and saved search locations could not be loaded.", cause);
      });
    return () => {
      active = false;
    };
  }, []);

  const chooseLocation = async (result: PlaceSearchResult) => {
    if (resolving) return;
    const cleanResult = cleanPlaceSearchResult(result);
    if (blurTimeout.current) clearTimeout(blurTimeout.current);
    blurTimeout.current = null;
    setResolving(true);
    try {
      const place: VonixPlace = {
        location: cleanResult.location,
        description: [cleanResult.label, cleanResult.subtitle]
          .filter(Boolean)
          .filter((part, index, parts) => parts.indexOf(part) === index)
          .join(" · "),
      };
      try {
        setRecentPlaces(await rememberRecentPlace(cleanResult.label, place));
      } catch (cause) {
        console.warn("The selected search location could not be saved to history.", cause);
      }
      void recordPlaceVisit(cleanResult.label, place).catch(() => undefined);
      selectionHaptic();
      if (stopIndex !== undefined) {
        dispatch(setRouteStop({ index: stopIndex, place }));
      } else {
        dispatch(target === "origin" ? setOrigin(place) : setDestination(place));
      }
      const continueToDestination =
        stopIndex === undefined && target === "origin" && !destination;
      onLocationSelected?.(target, place);
      setQuery("");
      if (continueToDestination) {
        setFocused(true);
        onFocusChange?.(true);
      } else {
        setFocused(false);
        onFocusChange?.(false);
        Keyboard.dismiss();
      }
    } catch (cause) {
      console.error("Address selection failed.", cause);
      setSearchFailure({
        query: normalizedQuery,
        message: t("search.selectError"),
      });
    } finally {
      setResolving(false);
    }
  };

  return (
    <View style={[styles.container, focused && styles.focusedContainer, style]}>
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: tokens.colors.surface,
            borderColor: forceDark ? "transparent" : tokens.colors.border,
          },
        ]}
      >
        <Ionicons name="search-outline" size={19} color={tokens.colors.muted} />
        <TextInput
          accessibilityLabel={placeholder}
          autoFocus={autoFocus}
          autoCorrect={false}
          editable={!disabled}
          ref={inputRef}
          onBlur={() => {
            blurTimeout.current = setTimeout(() => {
              blurTimeout.current = null;
              setFocused(false);
              onFocusChange?.(false);
            }, 160);
          }}
          onChangeText={setQuery}
          onFocus={() => {
            if (blurTimeout.current) clearTimeout(blurTimeout.current);
            blurTimeout.current = null;
            setFocused(true);
            onFocusChange?.(true);
          }}
          placeholder={selectedPlace?.description ?? placeholder}
          placeholderTextColor={
            selectedPlace ? tokens.colors.text : tokens.colors.muted
          }
          returnKeyType="search"
          style={[styles.input, { color: tokens.colors.text }]}
          value={query}
        />
        {searching || resolving ? (
          <ActivityIndicator color={tokens.colors.blue} size="small" />
        ) : query.length > 0 ? (
          <TouchableOpacity
            accessibilityLabel={t("search.clear")}
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setQuery("")}
          >
            <Ionicons
              name="close-circle"
              size={19}
              color={tokens.colors.muted}
            />
          </TouchableOpacity>
        ) : null}
        {onChooseOnMap && !disabled ? (
          <TouchableOpacity
            accessibilityLabel={t("search.carte")}
            accessibilityRole="button"
            disabled={disabled}
            hitSlop={6}
            onPress={() => {
              selectionHaptic();
              onChooseOnMap();
            }}
            style={[
              styles.carteButton,
              { borderColor: tokens.colors.border },
            ]}
          >
            <Ionicons
              name="map-outline"
              size={13}
              color={tokens.colors.blue}
            />
            <Text style={[styles.carteText, { color: tokens.colors.blue }]}>
              {t("search.carte")}
            </Text>
          </TouchableOpacity>
        ) : null}
        {focused ? (
          <TouchableOpacity
            accessibilityLabel={t("search.close")}
            accessibilityRole="button"
            disabled={resolving}
            hitSlop={8}
            onPress={() => {
              if (blurTimeout.current) clearTimeout(blurTimeout.current);
              blurTimeout.current = null;
              setFocused(false);
              onFocusChange?.(false);
              Keyboard.dismiss();
            }}
            style={styles.closeButton}
          >
            <Ionicons name="close" size={20} color={tokens.colors.muted} />
          </TouchableOpacity>
        ) : null}
      </View>
{focused ? (
        <View
          style={[
            styles.suggestions,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.border },
          ]}
        >
          {onUseCurrentLocation && !disabled ? (
            <TouchableOpacity
              accessibilityLabel={t("booking.useCurrentLocation")}
              accessibilityRole="button"
              onPress={() => {
                selectionHaptic();
                onUseCurrentLocation();
              }}
              style={[styles.gpsRow, { borderBottomColor: tokens.colors.border }]}
            >
              <Ionicons
                name="navigate-circle-outline"
                size={20}
                color={tokens.colors.blue}
              />
              <Text style={[styles.gpsRowText, { color: tokens.colors.text }]}>
                {t("booking.useCurrentLocation")}
              </Text>
            </TouchableOpacity>
          ) : null}
          <FlatList
            data={listData}
            keyExtractor={(item) => item.rowKey}
            renderItem={({ item }) => {
              const cleanItem = cleanPlaceSearchResult(item);
              const suggestionDistanceKm =
                origin?.location &&
                Number.isFinite(cleanItem.location?.lat) &&
                Number.isFinite(cleanItem.location?.lng)
                  ? distanceKm(origin.location, cleanItem.location)
                  : null;
              return (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={resolving}
                  onPress={() => void chooseLocation(cleanItem)}
                  style={[styles.suggestion, { borderBottomColor: tokens.colors.border }]}
                >
                  <Ionicons
                    name={
                      item.id.startsWith("recent-")
                        ? "time-outline"
                        : item.id.startsWith("saved-")
                        ? "bookmark-outline"
                        : "location-outline"
                    }
                    size={19}
                    color={tokens.colors.blue}
                  />
                  <View style={styles.suggestionCopy}>
                    <Text
                      numberOfLines={1}
                      style={[styles.suggestionTitle, { color: tokens.colors.text }]}
                    >
                      {cleanAddressText(cleanItem.label)}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[styles.suggestionSubtitle, { color: tokens.colors.muted }]}
                    >
                      {cleanAddressText(cleanItem.subtitle)}
                    </Text>
                  </View>
                  {suggestionDistanceKm !== null ? (
                    <Text
                      style={[styles.suggestionDistance, { color: tokens.colors.muted }]}
                    >
                      {formatSuggestionDistance(suggestionDistanceKm)}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={[styles.empty, { color: tokens.colors.muted }]}>
                {normalizedQuery.length < 2
                  ? t("search.minLength")
                  : searching
                  ? t("search.searching")
                  : searchError ?? t("search.none")}
              </Text>
            }
            ListFooterComponent={
              searchError ? (
                <View style={styles.recoveryActions}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setRetryVersion((version) => version + 1)}
                    style={[
                      styles.recoveryButton,
                      { backgroundColor: isDark ? tokens.colors.border : tokens.colors.soft },
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={15} color={tokens.colors.blue} />
                    <Text style={[styles.recoveryText, { color: tokens.colors.text }]}>
                      {t("search.retry")}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null
            }
            style={styles.suggestionList}
            contentContainerStyle={styles.suggestionsContent}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
            showsVerticalScrollIndicator
          />
        </View>
      ) : null}
      {focused ? (
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => {
            if (blurTimeout.current) clearTimeout(blurTimeout.current);
            blurTimeout.current = null;
            setFocused(false);
            onFocusChange?.(false);
            onChooseOnMap?.();
            Keyboard.dismiss();
          }}
          style={[styles.mapChoice, { backgroundColor: tokens.colors.surface }]}
        >
          <View style={styles.mapChoiceIcon}>
            <Ionicons name="location" size={18} color={tokens.colors.blue} />
          </View>
          <Text style={[styles.mapChoiceText, { color: tokens.colors.text }]}>
            {t("search.setPinOnMap")}
          </Text>
          <Ionicons name="arrow-forward" size={16} color={tokens.colors.blue} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  container: { zIndex: 8, flexShrink: 0 },
  focusedContainer: { flex: 1, minHeight: 0 },
  inputRow: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.input,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.soft,
  },
  input: {
    flex: 1,
    minHeight: 54,
    paddingVertical: 0,
    textAlignVertical: "center",
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "500",
  },
  closeButton: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  carteButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.xs,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
  },
  carteText: {
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
  },
  suggestions: {
    flex: 1,
    minHeight: 0,
    marginTop: tokens.spacing.sm,
    overflow: "hidden",
    borderRadius: tokens.radii.card,
    ...tokens.shadows.floating,
    shadowOpacity: 0.06,
    elevation: 4,
  },
  suggestionList: { flex: 1 },
  suggestionsContent: { flexGrow: 1, paddingBottom: tokens.spacing.md },
  mapChoice: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.sm,
    marginTop: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    ...tokens.shadows.floating,
    shadowOpacity: 0.08,
    shadowRadius: 14,
    elevation: 4,
  },
  mapChoiceIcon: {
    width: tokens.sizes.touchTarget,
    height: tokens.sizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.blueSoft,
  },
  mapChoiceText: {
    flex: 1,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  gpsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    minHeight: tokens.sizes.touchTarget,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  gpsRowText: {
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "600",
  },
  suggestion: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: tokens.colors.border,
  },
  suggestionCopy: { flex: 1, gap: tokens.spacing.xs },
  suggestionTitle: {
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
    fontWeight: "600",
  },
  suggestionSubtitle: {
    color: tokens.colors.muted,
    fontSize: tokens.typography.caption.fontSize,
    fontWeight: "400",
  },
  suggestionDistance: {
    fontSize: tokens.typography.captionSmall.fontSize,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    marginLeft: 8,
  },
  empty: {
    padding: tokens.spacing.md,
    color: tokens.colors.muted,
  },
  recoveryActions: {
    flexDirection: "row",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    paddingBottom: tokens.spacing.sm,
  },
  recoveryButton: {
    minHeight: tokens.sizes.touchTarget,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.xs,
    borderRadius: tokens.radii.input,
    backgroundColor: tokens.colors.soft,
  },
  recoveryText: {
    color: tokens.colors.text,
    fontWeight: "700",
    fontSize: tokens.typography.captionSmall.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
  },
  error: {
    paddingHorizontal: tokens.spacing.md,
    paddingBottom: tokens.spacing.md,
    color: tokens.colors.danger,
    fontSize: tokens.typography.captionSmall.fontSize,
  },
});
