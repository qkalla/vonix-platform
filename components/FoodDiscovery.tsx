import { AppText as Text } from "@/components/ui";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { useTokens, type DesignTokens } from "@/components/ui/useTokens";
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
  const tokens = useTokens();
  const styles = createStyles(tokens);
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
    }, 500);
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
        <Ionicons name="search-outline" size={18} color={tokens.colors.muted} />
        <TextInput
          accessibilityLabel={t("food.searchTitle")}
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder={t("food.searchPlaceholder")}
          placeholderTextColor={tokens.colors.muted}
          returnKeyType="search"
          style={styles.input}
          value={query}
        />
        {loading ? (
          <ActivityIndicator color={tokens.colors.blue} size="small" />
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
                    color={tokens.colors.blue}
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
                {restaurant.rating !== null &&
                Number.isFinite(restaurant.rating) &&
                restaurant.rating > 0 ? (
                  <View style={styles.rating}>
                    <Ionicons name="star" size={12} color={tokens.colors.blue} />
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

const createStyles = (tokens: DesignTokens) => StyleSheet.create({
  container: { gap: tokens.spacing.md, flexShrink: 0 },
  intro: { gap: tokens.spacing.xxs },
  title: { color: tokens.colors.text, fontSize: tokens.typography.screenTitle.fontSize, lineHeight: tokens.typography.screenTitle.lineHeight, fontWeight: "700" },
  search: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.button,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  input: {
    flex: 1,
    minHeight: 54,
    padding: 0,
    color: tokens.colors.text,
    fontSize: tokens.typography.body.fontSize,
  },
  message: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  results: { gap: tokens.spacing.sm },
  result: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing.md,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  restaurantIcon: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: tokens.radii.inner,
    backgroundColor: tokens.colors.white,
  },
  copy: { flex: 1, gap: tokens.spacing.xxs },
  name: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  address: { color: tokens.colors.muted, fontSize: tokens.typography.caption.fontSize, lineHeight: tokens.typography.caption.lineHeight },
  rating: { flexDirection: "row", alignItems: "center", gap: tokens.spacing.xxs },
  ratingText: { color: tokens.colors.text, fontSize: tokens.typography.caption.fontSize, fontWeight: "600" },
  attribution: {
    marginTop: 6,
    color: tokens.colors.muted,
    fontSize: tokens.typography.captionSmall.fontSize,
    textAlign: "right",
  },
});
