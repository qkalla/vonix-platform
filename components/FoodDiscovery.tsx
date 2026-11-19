import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Theme } from "@/constants/Theme";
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
        <Ionicons name="search-outline" size={18} color={Theme.colors.muted} />
        <TextInput
          accessibilityLabel={t("food.searchTitle")}
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder={t("food.searchPlaceholder")}
          placeholderTextColor={Theme.colors.muted}
          returnKeyType="search"
          style={styles.input}
          value={query}
        />
        {loading ? (
          <ActivityIndicator color={Theme.colors.amber} size="small" />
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
                    color={Theme.colors.amber}
                  />
                </View>
                <View style={styles.copy}>
                  <Text numberOfLines={1} style={styles.name}>
                    {restaurant.name}
                  </Text>
                  <Text numberOfLines={2} style={styles.address}>
                    {restaurant.address}
                  </Text>
                </View>
                {restaurant.rating !== null ? (
                  <View style={styles.rating}>
                    <Ionicons name="star" size={12} color={Theme.colors.amber} />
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

const styles = StyleSheet.create({
  container: { gap: 12, flexShrink: 0 },
  intro: { gap: 4 },
  title: { color: Theme.colors.text, fontSize: 18, fontWeight: "800" },
  search: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingHorizontal: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
    ...Theme.card,
  },
  input: {
    flex: 1,
    minHeight: 52,
    padding: 0,
    color: Theme.colors.text,
    fontSize: 16,
  },
  message: { color: Theme.colors.muted, fontSize: 12, lineHeight: 17 },
  results: { gap: 8 },
  result: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 11,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Theme.colors.border,
    backgroundColor: Theme.colors.white,
  },
  restaurantIcon: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: Theme.colors.soft,
  },
  copy: { flex: 1, gap: 3 },
  name: { color: Theme.colors.text, fontSize: 13, fontWeight: "700" },
  address: { color: Theme.colors.muted, fontSize: 11, lineHeight: 15 },
  rating: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { color: Theme.colors.text, fontSize: 11, fontWeight: "700" },
  attribution: {
    marginTop: 6,
    color: Theme.colors.muted,
    fontSize: 9,
    textAlign: "right",
  },
});
