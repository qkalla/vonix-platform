import { Ionicons } from "@expo/vector-icons";
import { AppText as Text } from "@/components/ui";
import { useTokens } from "@/components/ui/useTokens";
import React from "react";
import {
  FlatList,
  Image,
  StyleSheet,
  TouchableOpacity,
  type ImageSourcePropType,
  View,
} from "react-native";

export type MarketplaceCategoryItem = {
  id: string;
  label: string;
  artwork: ImageSourcePropType;
};

export function MarketplaceCategoryStrip({
  items,
  selectedId,
  onSelect,
  onFiltersPress,
  filtersLabel,
}: {
  items: readonly MarketplaceCategoryItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** When set, a leading 48×48 Filters tile opens the caller's filter sheet. */
  onFiltersPress?: () => void;
  filtersLabel?: string;
}) {
  const tokens = useTokens();

  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(item) => item.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={80}
      decelerationRate="fast"
      contentContainerStyle={styles.rail}
      ListHeaderComponent={
        onFiltersPress ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={filtersLabel}
            activeOpacity={0.8}
            onPress={onFiltersPress}
            style={styles.item}
          >
            <View
              style={[
                styles.filtersTile,
                {
                  backgroundColor: tokens.darkMode
                    ? tokens.colors.soft
                    : tokens.colors.surfaceMuted,
                },
              ]}
            >
              <Ionicons
                name="options-outline"
                size={22}
                color={tokens.colors.text}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[styles.label, { color: tokens.colors.text }]}
            >
              {filtersLabel}
            </Text>
          </TouchableOpacity>
        ) : null
      }
      renderItem={({ item }) => {
        const selected = selectedId === item.id;
        return (
          <TouchableOpacity
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            activeOpacity={0.8}
            onPress={() => onSelect(item.id)}
            style={[
              styles.item,
              {
                borderColor: "transparent",
              },
            ]}
          >
            <View
              style={[
                styles.visualWrap,
                {
                  backgroundColor: selected
                    ? tokens.colors.surfaceMuted
                    : "transparent",
                },
              ]}
            >
              <Image
                accessible={false}
                source={item.artwork}
                resizeMode="contain"
                style={styles.artwork}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: selected ? tokens.colors.text : tokens.colors.textMuted,
                  fontWeight: selected ? "700" : "500",
                },
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  rail: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  item: {
    width: 72,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 6,
    marginRight: 8,
  },
  filtersTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  visualWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  artwork: {
    width: 46,
    height: 46,
  },
  label: {
    width: "100%",
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    textAlign: "center",
  },
});
