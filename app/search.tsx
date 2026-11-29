import { useRouter } from "expo-router";
import { useDispatch } from "react-redux";
import { AppText as Text, useTokens } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Keyboard, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ScreenHeader } from "@/components/ScreenHeader";
import { TapScale } from "@/components/ui/VonixMotion";

import { selectionHaptic } from "@/services/haptics";
import { useLanguage } from "@/services/language";
import {
  getFrequentPlaces,
  getRecentSearches,
  getReorderableMerchants,
  recordSearch,
  reorderMerchantToCart,
  type HabitPlaceVisit,
  type HabitSearch,
  type ReorderableMerchant,
} from "@/services/habits";
import { setDestination } from "@/store/vonixSlices";
import { API_BASE_URL } from "@/config";
import {
  addSearchItemToBasket,
  fetchUnifiedSearch,
  type SearchItem,
  type SearchMerchant,
  type SearchSection,
  type UnifiedSearchResult,
} from "@/services/search";
import { useAppTheme } from "@/services/theme";

type Row =
  | { kind: "merchant"; key: string; merchant: SearchMerchant }
  | { kind: "section"; key: string; section: SearchSection }
  | { kind: "item"; key: string; item: SearchItem };

function merchantToRows(merchants: SearchMerchant[]): Row[] {
  return merchants.map((merchant) => ({
    kind: "merchant",
    key: `m-${merchant.id}`,
    merchant,
  }));
}

function sectionToRows(sections: SearchSection[]): Row[] {
  return sections.map((section) => ({
    kind: "section",
    key: `s-${section.id}`,
    section,
  }));
}

function itemToRows(items: SearchItem[]): Row[] {
  return items.map((item) => ({ kind: "item", key: `i-${item.id}`, item }));
}

export default function UnifiedSearchScreen() {
  const router = useRouter();
  const dispatch = useDispatch();
  const { t, language } = useLanguage();
  const { darkMode } = useAppTheme();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<UnifiedSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const [recentSearches, setRecentSearches] = useState<HabitSearch[]>([]);
  const [frequentPlaces, setFrequentPlaces] = useState<HabitPlaceVisit[]>([]);
  const [reorderMerchants, setReorderMerchants] = useState<ReorderableMerchant[]>([]);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const locationRef = useRef<{ lat: number; lng: number } | null>(null);
  const inputRef = useRef<TextInput>(null);

  const normalized = query.trim();

  useEffect(() => {
    let active = true;
    void Promise.all([
      getRecentSearches(8),
      getFrequentPlaces(4),
      getReorderableMerchants("restaurants", 4).then((food) =>
        getReorderableMerchants("magasins", 4).then((retail) =>
          [...food, ...retail].slice(0, 6),
        ),
      ),
    ])
      .then(([searches, places, merchants]) => {
        if (!active) return;
        setRecentSearches(searches);
        setFrequentPlaces(places);
        setReorderMerchants(merchants);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const openFrequentPlace = (place: HabitPlaceVisit) => {
    selectionHaptic();
    Keyboard.dismiss();
    dispatch(setDestination(place.place));
    router.push({ pathname: "/ride-selection", params: { target: "destination" } });
  };

  const reorderMerchant = async (merchant: ReorderableMerchant) => {
    if (reorderingId) return;
    selectionHaptic();
    Keyboard.dismiss();
    setReorderingId(merchant.merchantId);
    try {
      const ready = await reorderMerchantToCart(merchant, language);
      if (!ready) return;
      router.push({
        pathname: "/services/food",
        params: merchant.retailCategory
          ? { store: merchant.merchantId }
          : { merchantId: merchant.merchantId },
      });
    } finally {
      setReorderingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted || !active) return;
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (active) {
          locationRef.current = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
        }
      } catch {
        // Search still works without coordinates.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Typing starts a new query: drop the old result set and spinner immediately.
  const changeQuery = (next: string) => {
    setQuery(next);
    setResult(null);
    setSearching(false);
    setFailed(false);
  };

  useEffect(() => {
    if (normalized.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      setFailed(false);
      fetchUnifiedSearch(normalized, controller.signal, locationRef.current ?? undefined, language)
        .then((data) => {
          if (!controller.signal.aborted) {
            setResult(data);
            void recordSearch(normalized).catch(() => undefined);
          }
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.warn("Unified search is temporarily unavailable.", cause);
          setResult(null);
          setFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 280);
    return () => {
      clearTimeout(timer);
      controller.abort();
      // A newer query supersedes this request: never leave a spinner running
      // for a request that was cancelled before its debounce elapsed.
      setSearching(false);
    };
  }, [language, normalized]);

  const rows: Row[] = result
    ? [
        ...merchantToRows(result.merchants),
        ...sectionToRows(result.sections),
        ...itemToRows(result.items),
      ]
    : [];

  const showEmpty = !searching && !failed && normalized.length >= 2 && rows.length === 0;

  const addItemToCart = async (item: SearchItem) => {
    selectionHaptic();
    try {
      await addSearchItemToBasket(item);
      setAddedKeys((current) => new Set(current).add(item.id));
      setTimeout(() => {
        setAddedKeys((current) => {
          const next = new Set(current);
          next.delete(item.id);
          return next;
        });
      }, 1600);
    } catch (cause) {
      console.warn("Could not add search result to the draft basket.", cause);
    }
  };

  const openMerchantId = (merchantId: string) => {
    selectionHaptic();
    Keyboard.dismiss();
    router.push({
      pathname: "/services/food",
      params: { merchantId },
    });
  };

  const tokens = useTokens();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const palette = {
    bg: tokens.colors.background,
    surface: tokens.colors.surface,
    border: tokens.colors.border,
    text: tokens.colors.text,
    muted: tokens.colors.textMuted,
    accent: tokens.colors.primary,
    successSoft: tokens.colors.successSoft,
    success: tokens.colors.success,
  };

  const renderRow = ({ item }: { item: Row }) => {
    if (item.kind === "merchant") {
      const { merchant } = item;
      return (
        <TapScale
          accessibilityRole="button"
          accessibilityLabel={merchant.name}
          onPress={() => openMerchantId(merchant.id)}
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          {merchant.imageUrl ? (
            <Image source={{ uri: merchant.imageUrl }} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.thumbFallback]}>
              <Ionicons name="storefront-outline" size={22} color={palette.accent} />
            </View>
          )}
          <View style={styles.cardBody}>
            <Text numberOfLines={1} style={[styles.cardTitle, { color: palette.text }]}>
              {merchant.name}
            </Text>
            <Text numberOfLines={1} style={[styles.cardSubtitle, { color: palette.muted }]}>
              {[
                merchant.category.toLowerCase(),
                merchant.open ? null : "closed",
                merchant.distanceKm !== null
                  ? `${merchant.distanceKm.toFixed(1)} km`
                  : null,
                merchant.etaMinutes !== null ? `~${merchant.etaMinutes} min` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: merchant.open ? palette.successSoft : palette.border },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                { color: merchant.open ? palette.success : palette.muted },
              ]}
            >
              {merchant.open ? "Open" : "Closed"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={palette.muted} />
        </TapScale>
      );
    }

    if (item.kind === "section") {
      const { section } = item;
      const iconUri = section.iconUrl
        ? section.iconUrl.startsWith("http") || !API_BASE_URL
          ? section.iconUrl
          : `${API_BASE_URL.replace(/\/+$/, "")}${section.iconUrl}`
        : null;
      return (
        <TapScale
          accessibilityRole="button"
          accessibilityLabel={section.name}
          onPress={() => openMerchantId(section.merchantId)}
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
        >
          {iconUri ? (
            <Image source={{ uri: iconUri }} style={styles.thumb} />
          ) : (
            <View style={[styles.thumb, styles.thumbFallback]}>
              <Ionicons name="grid-outline" size={20} color={palette.accent} />
            </View>
          )}
          <View style={styles.cardBody}>
            <Text numberOfLines={1} style={[styles.cardTitle, { color: palette.text }]}>
              {section.name}
            </Text>
            <Text numberOfLines={1} style={[styles.cardSubtitle, { color: palette.muted }]}>
              {section.merchantName} · {section.category.toLowerCase()}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={palette.muted} />
        </TapScale>
      );
    }

    const { item: product } = item;
    const added = addedKeys.has(product.id);
    return (
      <View
        style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        {product.imageUrl ? (
          <Image source={{ uri: product.imageUrl }} style={styles.thumb} />
        ) : (
          <View style={[styles.thumb, styles.thumbFallback]}>
            <Ionicons name="fast-food-outline" size={20} color={palette.accent} />
          </View>
        )}
        <View style={styles.cardBody}>
          <Text numberOfLines={1} style={[styles.cardTitle, { color: palette.text }]}>
            {product.name}
          </Text>
          <Text numberOfLines={1} style={[styles.cardSubtitle, { color: palette.muted }]}>
            {product.merchantName}
            {product.sectionName ? ` · ${product.sectionName}` : ""}
          </Text>
          <Text style={[styles.price, { color: palette.text }]}>
            {product.priceAmd.toLocaleString()} ֏
          </Text>
        </View>
        <TapScale
          accessibilityRole="button"
          accessibilityLabel={added ? "Added" : "Add to cart"}
          onPress={() => void addItemToCart(product)}
          style={[styles.addButton, { backgroundColor: added ? palette.success : palette.accent }]}
        >
          <Ionicons
            name={added ? "checkmark" : "add"}
            size={18}
            color={tokens.colors.onPrimary}
          />
        </TapScale>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.bg }]} edges={["top"]}>
      <ScreenHeader title={t("home.searchLocations")} forceDark={darkMode} />
      <View style={styles.searchWrap}>
        <View
          style={[
            styles.inputRow,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Ionicons name="search" size={18} color={palette.muted} />
          <TextInput
            ref={inputRef}
            autoFocus
            autoCorrect={false}
            onChangeText={changeQuery}
            placeholder={t("food.searchPlaceholder")}
            placeholderTextColor={palette.muted}
            returnKeyType="search"
            style={[styles.input, { color: palette.text }]}
            value={query}
          />
          {searching ? (
            <ActivityIndicator color={palette.accent} size="small" />
          ) : normalized.length > 0 ? (
            <TapScale
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => {
                selectionHaptic();
                changeQuery("");
              }}
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={18} color={palette.muted} />
            </TapScale>
          ) : null}
        </View>
      </View>
      {normalized.length < 2 ? (
        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          {/* Trending Categories */}
          <Text style={{ fontSize: 13, fontWeight: "700", color: palette.text, marginTop: 12, marginBottom: 8 }}>
            Trending Categories
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            {[
              { label: "Burgers", icon: "fast-food-outline" },
              { label: "Pizza", icon: "pizza-outline" },
              { label: "Pharmacy", icon: "medkit-outline" },
              { label: "Groceries", icon: "basket-outline" },
              { label: "Beauty", icon: "sparkles-outline" },
              { label: "Flowers", icon: "flower-outline" },
            ].map((cat) => (
              <TapScale
                key={cat.label}
                onPress={() => {
                  selectionHaptic();
                  changeQuery(cat.label);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 16,
                  backgroundColor: palette.surface,
                  borderWidth: 1,
                  borderColor: palette.border,
                }}
              >
                <Ionicons name={cat.icon as any} size={14} color={palette.accent} />
                <Text style={{ fontSize: 13, fontWeight: "600", color: palette.text }}>
                  {cat.label}
                </Text>
              </TapScale>
            ))}
          </View>

          {/* Recent searches (real user history) */}
          <Text style={{ fontSize: 13, fontWeight: "700", color: palette.text, marginBottom: 8 }}>
            Recent searches
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
            {(recentSearches.length
              ? recentSearches.map((entry) => entry.query)
              : ["Karas Burger", "Matsoni", "Vitamin C", "Umbrella", "Lavash", "Churchkhela"]
            ).map((term) => (
              <TapScale
                key={term}
                onPress={() => {
                  selectionHaptic();
                  changeQuery(term);
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 12,
                  backgroundColor: palette.surface,
                  borderWidth: 1,
                  borderColor: palette.border,
                }}
              >
                <Ionicons name="time-outline" size={13} color={palette.muted} />
                <Text style={{ fontSize: 12, color: palette.muted }}>
                  {term}
                </Text>
              </TapScale>
            ))}
          </View>

          {/* Most-visited places */}
          {frequentPlaces.length > 0 ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: "700", color: palette.text, marginBottom: 8 }}>
                Frequent places
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                {frequentPlaces.map((entry) => (
                  <TapScale
                    key={entry.key}
                    onPress={() => openFrequentPlace(entry)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      borderRadius: 12,
                      backgroundColor: palette.surface,
                      borderWidth: 1,
                      borderColor: palette.border,
                    }}
                  >
                    <Ionicons name="location" size={13} color={palette.accent} />
                    <Text numberOfLines={1} style={{ fontSize: 12, color: palette.text, maxWidth: 160 }}>
                      {entry.label}
                    </Text>
                    {entry.visitCount > 1 ? (
                      <Text style={{ fontSize: 10, color: palette.muted }}>×{entry.visitCount}</Text>
                    ) : null}
                  </TapScale>
                ))}
              </View>
            </>
          ) : null}

          {/* Quick reorder */}
          {reorderMerchants.length > 0 ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: "700", color: palette.text, marginBottom: 8 }}>
                Order again
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {reorderMerchants.map((merchant) => {
                  const busy = reorderingId === merchant.merchantId;
                  return (
                    <TapScale
                      key={merchant.merchantId}
                      disabled={busy}
                      onPress={() => void reorderMerchant(merchant)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: 12,
                        backgroundColor: palette.surface,
                        borderWidth: 1,
                        borderColor: palette.border,
                        opacity: busy ? 0.6 : 1,
                      }}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color={palette.accent} />
                      ) : (
                        <Ionicons
                          name={merchant.retailCategory ? "bag-handle-outline" : "restaurant-outline"}
                          size={13}
                          color={palette.accent}
                        />
                      )}
                      <Text numberOfLines={1} style={{ fontSize: 12, color: palette.text, maxWidth: 140 }}>
                        {merchant.merchantName}
                      </Text>
                    </TapScale>
                  );
                })}
              </View>
            </>
          ) : null}
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            searching ? (
              <ActivityIndicator color={palette.accent} style={styles.loader} />
            ) : failed ? (
              <Text style={[styles.hint, { color: palette.muted }]}>
                {t("food.searchUnavailable")}
              </Text>
            ) : showEmpty ? (
              <Text style={[styles.hint, { color: palette.muted }]}>
                {t("food.noResults")}
              </Text>
            ) : null
          }
        />
      )}
    </SafeAreaView>
  );
}

function createStyles(tokens: ReturnType<typeof useTokens>) {
  return StyleSheet.create({
    safe: { flex: 1 },
    searchWrap: {
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xs,
    },
    inputRow: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.sm,
      paddingHorizontal: tokens.spacing.md,
      borderRadius: tokens.radii.input,
      borderWidth: 1,
    },
    input: {
      flex: 1,
      fontSize: tokens.typography.body.fontSize,
      fontWeight: "500",
      paddingVertical: tokens.spacing.sm,
    },
    list: {
      paddingHorizontal: tokens.spacing.screen,
      paddingBottom: tokens.spacing.xl,
      gap: tokens.spacing.sm,
    },
    card: {
      flexDirection: "row",
      alignItems: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.sm,
      borderRadius: tokens.radii.card,
      borderWidth: 1,
    },
    thumb: { width: 56, height: 56, borderRadius: tokens.radii.inner },
    thumbFallback: { alignItems: "center", justifyContent: "center" },
    cardBody: { flex: 1, gap: tokens.spacing.xxs },
    cardTitle: { fontSize: tokens.typography.body.fontSize, fontWeight: "600" },
    cardSubtitle: { fontSize: tokens.typography.captionSmall.fontSize, fontWeight: "400" },
    price: {
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "700",
      marginTop: tokens.spacing.xxs,
      fontVariant: ["tabular-nums"],
    },
    statusPill: {
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: tokens.spacing.xs,
      borderRadius: tokens.radii.pill,
    },
    statusText: {
      fontSize: tokens.typography.captionSmall.fontSize,
      fontWeight: "600",
    },
    addButton: {
      width: tokens.sizes.touchTarget,
      height: tokens.sizes.touchTarget,
      borderRadius: tokens.radii.pill,
      alignItems: "center",
      justifyContent: "center",
    },
    hintWrap: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: tokens.spacing.md,
      padding: tokens.spacing.xl,
    },
    hint: {
      fontSize: tokens.typography.caption.fontSize,
      fontWeight: "500",
      textAlign: "center",
    },
    loader: { marginTop: tokens.spacing.lg },
  });
}
