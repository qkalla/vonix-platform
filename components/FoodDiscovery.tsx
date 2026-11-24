import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { Theme, type ThemePalette } from "@/constants/Theme";
import { useAppTheme } from "@/services/theme";
import {
  searchRestaurants,
  type RestaurantSearchResult,
} from "@/services/locationSearch";
import { useLanguage } from "@/services/language";
import { useSelector } from "react-redux";
import { selectOrigin } from "@/store/vonixSlices";

export function FoodDiscovery({
  onSelectRestaurant,
  initialQuery = "",
}: {
  onSelectRestaurant: (restaurant: RestaurantSearchResult) => void;
  initialQuery?: string;
}) {
  const { language, t } = useLanguage();
  const { darkMode } = useAppTheme();
  const themeColors = darkMode ? Theme.palette.dark : Theme.palette.light;
  const styles = createStyles(themeColors);
  const origin = useSelector(selectOrigin);
  const [query, setQuery] = useState(initialQuery);
  const [searchResult, setSearchResult] = useState<{
    query: string;
    restaurants: RestaurantSearchResult[];
  }>({ query: "", restaurants: [] });
  const [loadingQuery, setLoadingQuery] = useState("");
  const [searchFailure, setSearchFailure] = useState<{
    query: string;
    message: string;
  } | null>(null);
  const searchTerm = query.trim();
  const restaurants =
    searchResult.query === searchTerm ? searchResult.restaurants : [];
  const loading = searchTerm.length >= 2 && loadingQuery === searchTerm;
  const error =
    searchFailure?.query === searchTerm ? searchFailure.message : null;

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoadingQuery(term);
      setSearchFailure(null);
      void searchRestaurants(
        term,
        controller.signal,
        language,
        origin?.location,
      )
        .then((results) =>
          setSearchResult({ query: term, restaurants: results }),
        )
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          console.error("Restaurant search failed.", cause);
          setSearchResult({ query: term, restaurants: [] });
          setSearchFailure({
            query: term,
            message: t("food.searchUnavailable"),
          });
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingQuery("");
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [language, origin?.location, query, t]);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <View style={styles.intro}>
        <Text style={styles.title}>{t("food.searchTitle")}</Text>
      </View>
      <View style={styles.search}>
        <Ionicons name="search-outline" size={18} color={themeColors.muted} />
        <TextInput
          accessibilityLabel={t("food.searchTitle")}
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder={t("food.searchPlaceholder")}
          placeholderTextColor={themeColors.muted}
          returnKeyType="search"
          style={styles.input}
          value={query}
        />
        {loading ? (
          <ActivityIndicator color={themeColors.blue} size="small" />
        ) : null}
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.message}>
          {error}
        </Text>
      ) : query.trim().length < 2 ? (
        <Text style={styles.message}>
          {t("food.searchTip")}
        </Text>
      ) : restaurants.length ? (
        <View>
          <View style={styles.results}>
            {restaurants.map((restaurant) => (
              <TouchableOpacity
                key={restaurant.id}
                accessibilityRole="button"
                onPress={() => onSelectRestaurant(restaurant)}
                style={styles.result}
              >
                <View style={styles.restaurantIcon}>
                  <Ionicons
                    name="restaurant-outline"
                    size={20}
                    color={themeColors.blue}
                  />
                </View>
                <View style={styles.copy}>
                  <Text numberOfLines={1} style={styles.name}>
                    {restaurant.name}
                  </Text>
                  {restaurant.address?.trim() ? (
                    <Text numberOfLines={2} style={styles.address}>
                      {restaurant.address}
                    </Text>
                  ) : null}
                </View>
                {restaurant.rating !== null && Number.isFinite(restaurant.rating) ? (
                  <View style={styles.rating}>
                    <Ionicons name="star" size={12} color={themeColors.blue} />
                    <Text style={styles.ratingText}>
                      {restaurant.rating.toFixed(1)}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : loading ? null : (
        <Text style={styles.message}>{t("food.noResults")}</Text>
      )}
    </KeyboardAvoidingView>
  );
}

const createStyles = (themeColors: ThemePalette) => StyleSheet.create({
  container: { gap: Theme.spacing.md, flexShrink: 0 },
  intro: { gap: Theme.spacing.xxs },
  title: { color: themeColors.text, fontSize: Theme.typography.heading.fontSize, lineHeight: Theme.typography.heading.lineHeight, fontWeight: "700" },
  search: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    paddingHorizontal: Theme.spacing.md,
    borderRadius: Theme.radii.button,
    borderWidth: 1,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  input: {
    flex: 1,
    minHeight: 54,
    padding: 0,
    color: themeColors.text,
    fontSize: Theme.typography.body.fontSize,
  },
  message: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  results: { gap: Theme.spacing.sm },
  result: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: Theme.spacing.md,
    padding: Theme.spacing.md,
    borderRadius: Theme.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: themeColors.border,
    backgroundColor: themeColors.white,
  },
  restaurantIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Theme.radii.inner,
    backgroundColor: themeColors.white,
  },
  copy: { flex: 1, gap: Theme.spacing.xxs },
  name: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  address: { color: themeColors.muted, fontSize: Theme.typography.bodySmall.fontSize, lineHeight: Theme.typography.bodySmall.lineHeight },
  rating: { flexDirection: "row", alignItems: "center", gap: Theme.spacing.xxs },
  ratingText: { color: themeColors.text, fontSize: Theme.typography.bodySmall.fontSize, fontWeight: "600" },
  attribution: {
    marginTop: 6,
    color: themeColors.muted,
    fontSize: Theme.typography.metadata.fontSize,
    textAlign: "right",
  },
});
