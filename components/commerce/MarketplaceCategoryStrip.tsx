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
}: {
  items: readonly MarketplaceCategoryItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const tokens = useTokens();

  return (
    <FlatList
      horizontal
      data={items}
      keyExtractor={(item) => item.id}
      showsHorizontalScrollIndicator={false}
      snapToInterval={84}
      decelerationRate="fast"
      contentContainerStyle={styles.rail}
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
            <Image
              accessible={false}
              source={item.artwork}
              resizeMode="contain"
              style={styles.artwork}
            />
            <Text
              numberOfLines={2}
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
            {selected ? (
              <View style={[styles.selectedUnderline, { backgroundColor: tokens.colors.ink }]} />
            ) : null}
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
    width: 76,
    height: 88,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 4,
    marginRight: 8,
  },
  artwork: {
    width: 44,
    height: 52,
  },
  label: {
    width: "100%",
    height: 32,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  selectedUnderline: {
    width: 32,
    height: 2,
    borderRadius: 1,
  },
});
