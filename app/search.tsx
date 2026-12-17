import {
  AppText as Text,
  Chip,
  EmptyState,
  ErrorState,
  SecondaryButton,
  SectionHeader,
  Skeleton,
  TextButton,
} from "@/components/ui";
import { TapScale } from "@/components/ui/VonixMotion";
import { CommerceOfflineBanner } from "@/components/commerce/Skeletons";
import { MonogramTile } from "@/components/commerce/StoreMedia";
import { useTokens } from "@/components/ui/useTokens";
import { API_BASE_URL } from "@/config";
import {
  getRecentSearches,
  recordSearch,
  type HabitSearch,
} from "@/services/habits";
import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import { formatAmd } from "@/services/orderTotals";
import {
  fetchUnifiedSearch,
  type SearchMerchant,
  type UnifiedSearchResult,
} from "@/services/search";
import { searchLivePlaces, type GeoPlace } from "@/services/geocoding";
import { useAppTheme } from "@/services/theme";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import type { AppDispatch } from "@/store/store";
import {
  Image,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { setDestination } from "@/store/vonixSlices";
import type { VonixPlace } from "@/type";

const POPULAR_QUERIES = [
  "Khachapuri",
  "Shawarma",
  "Burger",
  "Pizza",
  "Milk",
  "Ibuprofen",
  "Roses",
] as const;

export default function UnifiedSearchScreen() {
  const router = useRouter();
  const { t, language } = useLanguage();
  const { darkMode } = useAppTheme();
  const tokens = useTokens();
  const dispatch = useDispatch<AppDispatch>();

  const [query, setQuery] = useState("");
  const [result, setResult] = useState<UnifiedSearchResult | null>(null);
  const [places, setPlaces] = useState<GeoPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [recentSearches, setRecentSearches] = useState<HabitSearch[]>([]);
  const locationRef = useRef<{ lat: number; lng: number } | null>(null);
  const inputRef = useRef<TextInput>(null);

  const normalized = query.trim();

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 120);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void getRecentSearches(8)
      .then((searches) => {
        if (active) setRecentSearches(searches);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted || !active) return;
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (active) {
          locationRef.current = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
        }
      } catch {
        // Location optional for search
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const runSearch = useCallback(
    async (q: string, signal?: AbortSignal) => {
      setSearching(true);
      setFailed(false);
      try {
        const [res, livePlaces] = await Promise.all([
          fetchUnifiedSearch(q, signal),
          searchLivePlaces(q, signal, language),
        ]);
        if (!signal?.aborted) {
          setResult(res);
          setPlaces(livePlaces);
          void recordSearch(q);
        }
      } catch {
        if (signal?.aborted) return;
        setFailed(true);
      } finally {
        if (!signal?.aborted) setSearching(false);
      }
    },
    [language],
  );

  useEffect(() => {
    if (normalized.length < 2) {
      setResult(null);
      setPlaces([]);
      setFailed(false);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runSearch(normalized, controller.signal);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [normalized, runSearch]);

  const handleClearRecent = useCallback(() => {
    selectionHaptic();
    setRecentSearches([]);
  }, []);

  const resolvePhotoUrl = (raw?: string | null) => {
    if (!raw) return undefined;
    return raw.startsWith("/")
      ? `${API_BASE_URL.replace(/\/+$/, "")}${raw}`
      : raw;
  };

  const formatDistanceKm = (lat: number, lng: number): string | null => {
    const user = locationRef.current;
    if (!user) return null;
    const toRad = (degrees: number) => (degrees * Math.PI) / 180;
    const dLat = toRad(lat - user.lat);
    const dLng = toRad(lng - user.lng);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(user.lat)) *
        Math.cos(toRad(lat)) *
        Math.sin(dLng / 2) ** 2;
    const km = 2 * 6371 * Math.asin(Math.sqrt(a));
    return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  };

  const merchants = useMemo(() => result?.merchants ?? [], [result]);
  const items = useMemo(() => result?.items ?? [], [result]);

  return (
    <SafeAreaView
      edges={["top", "bottom"]}
      style={[styles.screen, { backgroundColor: tokens.colors.background }]}
    >
      <StatusBar style={darkMode ? "light" : "dark"} />

      {/* Autofocused search bar + Cancel */}
      <View
        style={[
          styles.headerRow,
          { borderBottomColor: tokens.colors.divider },
        ]}
      >
        <View
          style={[
            styles.inputWrap,
            {
              backgroundColor: tokens.colors.surfaceMuted,
              borderColor: tokens.colors.border,
            },
          ]}
        >
          <Ionicons
            name="search"
            size={18}
            color={tokens.colors.textMuted}
          />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Search stores, dishes, products"
            placeholderTextColor={tokens.colors.textSubtle}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.input, { color: tokens.colors.text }]}
          />
          {query.length > 0 ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setQuery("")}
            >
              <Ionicons
                name="close-circle"
                size={18}
                color={tokens.colors.textMuted}
              />
            </TouchableOpacity>
          ) : null}
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          onPress={() => {
            Keyboard.dismiss();
            router.back();
          }}
          style={styles.cancelBtn}
        >
          <Text
            variant="label"
            weight="semibold"
            style={{ color: tokens.colors.text }}
          >
            Cancel
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
        keyboardShouldPersistTaps="always"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <CommerceOfflineBanner />

        {normalized.length < 2 ? (
          <View style={{ gap: 22, marginTop: 8 }}>
            {recentSearches.length > 0 ? (
              <View>
                <SectionHeader
                  title="Recent searches"
                  action={
                    <TextButton
                      label="Clear"
                      onPress={() => void handleClearRecent()}
                    />
                  }
                />
                <View style={styles.chipsWrap}>
                  {recentSearches.map((s) => (
                    <Chip
                      key={s.query}
                      label={s.query}
                      onPress={() => setQuery(s.query)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <View>
              <SectionHeader title="Popular" />
              <View style={styles.chipsWrap}>
                {POPULAR_QUERIES.map((term) => (
                  <Chip
                    key={term}
                    label={term}
                    onPress={() => setQuery(term)}
                  />
                ))}
              </View>
            </View>
          </View>
        ) : searching && !result ? (
          <View style={{ gap: 12, marginTop: 12 }}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={styles.skeletonRow}>
                <Skeleton width={48} height={48} radius={12} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Skeleton width="55%" height={16} radius={6} />
                  <Skeleton width="35%" height={13} radius={6} />
                </View>
              </View>
            ))}
          </View>
        ) : failed ? (
          <View style={{ marginTop: 24 }}>
            <ErrorState
              title="Search unavailable"
              description="Could not complete your search right now."
              retryLabel={t("connectivity.retry")}
              onRetry={() => void runSearch(normalized)}
            />
          </View>
        ) : merchants.length === 0 && items.length === 0 && places.length === 0 ? (
          <View style={{ marginTop: 24 }}>
            <EmptyState
              icon="search-outline"
              title="No results found"
              description={`Nothing matched "${normalized}". Try another dish or store.`}
              action={
                <SecondaryButton
                  label="Clear search"
                  onPress={() => setQuery("")}
                />
              }
            />
          </View>
        ) : (
          <View style={{ gap: 22, marginTop: 8 }}>
            {merchants.length > 0 ? (
              <View>
                <SectionHeader title="Stores" />
                {merchants.map((m) => {
                  const photo = resolvePhotoUrl(m.imageUrl);
                  const eta =
                    typeof m.etaMinutes === "number" && m.etaMinutes > 0
                      ? ` · ${m.etaMinutes} min`
                      : "";
                  return (
                    <TapScale
                      key={m.id}
                      accessibilityRole="button"
                      accessibilityLabel={m.name}
                      onPress={() => {
                        selectionHaptic();
                        router.push(`/store/${m.id}`);
                      }}
                      style={[
                        styles.resultRow,
                        { borderBottomColor: tokens.colors.divider },
                      ]}
                    >
                      {photo ? (
                        <Image
                          source={{ uri: photo }}
                          resizeMode="cover"
                          style={styles.storeThumb}
                        />
                      ) : (
                        <MonogramTile name={m.name} size={48} radius={12} />
                      )}
                      <View style={{ flex: 1 }}>
                        <Text
                          variant="cardTitleCompact"
                          numberOfLines={1}
                          style={{ color: tokens.colors.text }}
                        >
                          {m.name}
                        </Text>
                        <Text
                          variant="caption"
                          numberOfLines={1}
                          style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                        >
                          {`${m.category}${eta}`}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={tokens.colors.textSubtle}
                      />
                    </TapScale>
                  );
                })}
              </View>
            ) : null}

            {items.length > 0 ? (
              <View>
                <SectionHeader title="Dishes & Products" />
                {items.map((item) => {
                  const photo = resolvePhotoUrl(item.imageUrl);
                  return (
                    <TapScale
                      key={`${item.merchantId}-${item.id}`}
                      accessibilityRole="button"
                      accessibilityLabel={item.name}
                      onPress={() => {
                        selectionHaptic();
                        router.push(
                          `/store/${item.merchantId}?item=${encodeURIComponent(item.id)}` as never,
                        );
                      }}
                      style={[
                        styles.resultRow,
                        { borderBottomColor: tokens.colors.divider },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          variant="cardTitleCompact"
                          numberOfLines={2}
                          style={{ color: tokens.colors.text }}
                        >
                          {item.name}
                        </Text>
                        <Text
                          variant="bodyCompact"
                          weight="bold"
                          tabular
                          style={{ color: tokens.colors.text, marginTop: 4 }}
                        >
                          {formatAmd(item.priceAmd)}
                        </Text>
                        <Text
                          variant="captionSmall"
                          numberOfLines={1}
                          style={{
                            color: tokens.colors.textMuted,
                            marginTop: 2,
                          }}
                        >
                          {item.merchantName}
                        </Text>
                      </View>
                      {photo ? (
                        <Image
                          source={{ uri: photo }}
                          resizeMode="cover"
                          style={styles.itemThumb}
                        />
                      ) : null}
                    </TapScale>
                  );
                })}
              </View>
            ) : null}

            {places.length > 0 ? (
              <View>
                <SectionHeader title="Places" />
                {places.map((place) => {
                  const distance = place.location
                    ? formatDistanceKm(place.location.lat, place.location.lng)
                    : null;
                  return (
                    <TapScale
                      key={place.id}
                      accessibilityRole="button"
                      accessibilityLabel={place.label}
                      onPress={() => {
                        selectionHaptic();
                        const vonixPlace: VonixPlace = {
                          location: place.location,
                          description: place.label,
                        };
                        dispatch(setDestination(vonixPlace));
                        router.push("/location-picker?target=destination");
                      }}
                      style={[
                        styles.resultRow,
                        { borderBottomColor: tokens.colors.divider },
                      ]}
                    >
                      <Ionicons
                        name="location-outline"
                        size={20}
                        color={tokens.colors.textMuted}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          variant="cardTitleCompact"
                          numberOfLines={1}
                          style={{ color: tokens.colors.text }}
                        >
                          {place.label}
                        </Text>
                        <Text
                          variant="captionSmall"
                          numberOfLines={1}
                          style={{ color: tokens.colors.textMuted, marginTop: 2 }}
                        >
                          {[
                            place.subtitle,
                            distance,
                          ]
                            .filter(Boolean)
                            .join(distance ? " · " : "")}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={tokens.colors.textSubtle}
                      />
                    </TapScale>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inputWrap: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  cancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  skeletonRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  storeThumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
  },
  itemThumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
  },
});
